//! Shared MCP and skill catalog with scoped installations. All mutations run under CONFIG_LOCK.
mod deployment;
pub(crate) mod discovery;
pub(crate) mod marketplace;
mod mcp;
pub(crate) mod projects;
mod skills;
mod store;

pub(crate) use deployment::{apply, preview, restore_preview, ControlDeploymentState};
pub(crate) use store::{
    delete, edit_mcp, import_existing, import_skill, inspect, save_mcp, set_targets,
};

use crate::{commands::statusline::Cli, config_deployment::Result};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::{collections::BTreeMap, path::PathBuf};
use tauri::{AppHandle, Manager};

const CLIS: [Cli; 3] = [Cli::Agy, Cli::Claude, Cli::Codex];
// None records a directory, including empty directories in imported skills.
type Files = BTreeMap<String, Option<Vec<u8>>>;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Locations {
    data: PathBuf,
    targets: Vec<Target>,
    #[serde(default)]
    project: Option<ControlProject>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
struct Target {
    cli: Cli,
    mcp: PathBuf,
    skills: PathBuf,
}

impl Locations {
    pub(crate) fn resolve(app: &AppHandle) -> Result<Self> {
        if !cfg!(windows) {
            return Err("Control center currently supports Windows only".into());
        }
        let home = app.path().home_dir().map_err(|e| e.to_string())?;
        let root = |key: &str, default: PathBuf| -> Result<PathBuf> {
            let path = std::env::var_os(key)
                .filter(|v| !v.is_empty())
                .map_or(default, PathBuf::from);
            if !path.is_absolute() {
                return Err(format!("{key} must be an absolute path"));
            }
            Ok(path)
        };
        let claude = root("CLAUDE_CONFIG_DIR", home.join(".claude"))?;
        let claude_mcp = if std::env::var_os("CLAUDE_CONFIG_DIR").is_some_and(|s| !s.is_empty()) {
            claude.join(".claude.json")
        } else {
            home.join(".claude.json")
        };
        Ok(Self {
            project: None,
            data: app
                .path()
                .app_local_data_dir()
                .map_err(|e| e.to_string())?
                .join("control-center"),
            targets: vec![
                Target {
                    cli: Cli::Agy,
                    mcp: home.join(".gemini/config/mcp_config.json"),
                    skills: home.join(".gemini/config/skills"),
                },
                Target {
                    cli: Cli::Claude,
                    mcp: claude_mcp,
                    skills: claude.join("skills"),
                },
                Target {
                    cli: Cli::Codex,
                    mcp: root("CODEX_HOME", home.join(".codex"))?.join("config.toml"),
                    skills: home.join(".agents/skills"),
                },
            ],
        })
    }

    fn target(&self, cli: Cli) -> &Target {
        self.targets
            .iter()
            .find(|t| t.cli == cli)
            .expect("three targets resolved")
    }

    fn state_dir(&self) -> PathBuf {
        self.project.as_ref().map_or_else(
            || self.data.clone(),
            |p| self.data.join("projects").join(&p.id),
        )
    }

    fn validate_targets(&self, kind: ResourceKind, targets: &[Cli]) -> Result<()> {
        store::validate_targets(targets)?;
        if self.project.is_some()
            && kind == ResourceKind::Skill
            && targets.contains(&Cli::Agy) != targets.contains(&Cli::Codex)
        {
            return Err(
                "Project skills share one directory in agy and Codex; select both or neither"
                    .into(),
            );
        }
        Ok(())
    }

    fn validate_layout(&self) -> Result<()> {
        let paths = std::iter::once(&self.data)
            .chain(self.targets.iter().flat_map(|t| {
                let shared = self.project.is_some()
                    && t.cli == Cli::Codex
                    && t.skills == self.target(Cli::Agy).skills;
                std::iter::once(&t.mcp).chain((!shared).then_some(&t.skills))
            }))
            .map(|p| PathBuf::from(p.to_string_lossy().to_lowercase()))
            .collect::<Vec<_>>();
        for (index, path) in paths.iter().enumerate() {
            if paths[..index]
                .iter()
                .any(|other| path.starts_with(other) || other.starts_with(path))
            {
                return Err(
                    "Client configuration paths overlap; use separate configuration roots".into(),
                );
            }
        }
        Ok(())
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum ResourceKind {
    Mcp,
    Skill,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum McpTransport {
    Stdio,
    Http,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct McpConfig {
    pub transport: McpTransport,
    pub command: String,
    pub args: Vec<String>,
    pub url: String,
    pub oauth: bool,
}

#[derive(Clone, PartialEq, Serialize, Deserialize)]
struct McpData {
    config: McpConfig,
    env: BTreeMap<String, String>,
    headers: BTreeMap<String, String>,
    native: BTreeMap<String, serde_json::Value>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
enum Payload {
    Mcp { data: McpData },
    Skill { source: PathBuf, files: Files },
}

#[derive(Clone, Serialize, Deserialize)]
struct Resource {
    id: String,
    name: String,
    revision: u32,
    targets: Vec<Cli>,
    #[serde(default)]
    project_targets: BTreeMap<String, Vec<Cli>>,
    payload: Payload,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    origin: Option<marketplace::ResourceOrigin>,
}

impl Resource {
    fn targets_for(&self, loc: &Locations) -> &[Cli] {
        loc.project
            .as_ref()
            .map_or(self.targets.as_slice(), |project| {
                self.project_targets
                    .get(&project.id)
                    .map_or(&[], Vec::as_slice)
            })
    }

    fn set_targets_for(&mut self, loc: &Locations, targets: Vec<Cli>) {
        if let Some(project) = &loc.project {
            if targets.is_empty() {
                self.project_targets.remove(&project.id);
            } else {
                self.project_targets.insert(project.id.clone(), targets);
            }
        } else {
            self.targets = targets;
        }
    }
    fn kind(&self) -> ResourceKind {
        match self.payload {
            Payload::Mcp { .. } => ResourceKind::Mcp,
            Payload::Skill { .. } => ResourceKind::Skill,
        }
    }
}

#[derive(Clone, Serialize, Deserialize)]
struct Catalog {
    version: u32,
    next_id: u32,
    resources: Vec<Resource>,
    #[serde(default)]
    projects: Vec<ControlProject>,
    #[serde(default = "first_project_id")]
    next_project_id: u32,
}

fn first_project_id() -> u32 {
    1
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ControlProject {
    pub id: String,
    pub name: String,
    pub path: PathBuf,
}

#[derive(Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ControlScopes {
    pub projects: Vec<ControlProject>,
    pub recovery_scopes: Vec<Option<String>>,
}

#[derive(Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SaveMcp {
    pub id: Option<String>,
    pub revision: Option<u32>,
    pub name: String,
    pub targets: Vec<Cli>,
    pub config: McpConfig,
    // None keeps the saved values; an empty object explicitly clears them.
    pub env: Option<BTreeMap<String, String>>,
    pub headers: Option<BTreeMap<String, String>>,
}

#[derive(Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct McpEditor {
    pub config: McpConfig,
    pub env_names: Vec<String>,
    pub header_names: Vec<String>,
}

#[derive(Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ResourceSummary {
    pub id: String,
    pub name: String,
    pub kind: ResourceKind,
    pub revision: u32,
    pub targets: Vec<Cli>,
    pub source: Option<String>,
    pub origin: Option<marketplace::ResourceOrigin>,
    pub files: u32,
    pub oauth: bool,
    pub statuses: Vec<ResourceTargetStatus>,
}

#[derive(Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ResourceTargetStatus {
    pub cli: Cli,
    pub state: String,
}

#[derive(Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ExistingResource {
    pub cli: Cli,
    pub name: String,
    pub kind: ResourceKind,
    pub path: String,
    pub managed: bool,
    pub problem: Option<String>,
}

#[derive(Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TargetStatus {
    pub cli: Cli,
    pub mcp_path: String,
    pub skills_path: String,
    pub error: Option<String>,
}

#[derive(Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ControlStatus {
    pub resources: Vec<ResourceSummary>,
    pub existing: Vec<ExistingResource>,
    pub targets: Vec<TargetStatus>,
    pub can_restore: bool,
    pub recovery_pending: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ControlChange {
    pub cli: Cli,
    pub name: String,
    pub kind: ResourceKind,
    pub path: String,
    pub action: String,
    pub files: u32,
}

#[derive(Debug, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ControlPlan {
    pub id: u32,
    pub project: Option<ControlProject>,
    pub changes: Vec<ControlChange>,
    pub restoring: bool,
    pub plaintext_credentials: bool,
}

#[cfg(all(test, windows))]
mod tests;
