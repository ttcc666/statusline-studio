//! Native plugin management. Does not write the MCP/Skills catalog or client caches.
mod inventory;
mod runner;

use crate::commands::statusline::Cli;
use serde::{Deserialize, Serialize};
use specta::Type;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};

type Result<T> = std::result::Result<T, String>;

#[derive(Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PluginInventory {
    pub cli: Cli,
    pub version: String,
    pub plugins: Vec<NativePlugin>,
    pub marketplaces: Vec<NativeMarketplace>,
    pub marketplaces_error: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct NativePlugin {
    pub id: String,
    pub name: String,
    pub version: Option<String>,
    pub marketplace: Option<String>,
    pub source: Option<String>,
    pub scope: Option<String>,
    pub installed: bool,
    pub enabled: Option<bool>,
    pub components: Vec<String>,
    pub metadata: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct NativeMarketplace {
    pub name: String,
    pub source: String,
    pub metadata: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum PluginAction {
    Install,
    Enable,
    Disable,
    Uninstall,
    Update,
    AddMarketplace,
    RemoveMarketplace,
    RefreshMarketplace,
}

#[derive(Clone, Deserialize, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PluginRequest {
    pub cli: Cli,
    pub action: PluginAction,
    pub target: String,
}

#[derive(Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PluginPlan {
    pub id: u32,
    pub request: PluginRequest,
    pub args: Vec<String>,
    pub approval_command: Option<String>,
}

#[derive(Serialize, Type)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum PluginOutcome {
    Completed,
    ApprovalRequired { plan: PluginPlan },
}

struct Prepared {
    plan: PluginPlan,
    program: runner::Program,
}

#[derive(Default)]
struct Inner {
    next_id: u32,
    plan: Option<Prepared>,
    active: Option<(String, Arc<AtomicBool>)>,
}

#[derive(Default)]
pub struct PluginManager(Mutex<Inner>);

struct Operation<'a> {
    manager: &'a PluginManager,
    cancelled: Arc<AtomicBool>,
}

impl Drop for Operation<'_> {
    fn drop(&mut self) {
        match self.manager.0.lock() {
            Ok(mut inner) => inner.active = None,
            Err(error) => log::error!("Cannot release plugin operation: {error}"),
        }
    }
}

impl PluginManager {
    fn begin(&self, operation_id: &str) -> Result<Operation<'_>> {
        validate_operation_id(operation_id)?;
        let mut inner = self.0.lock().map_err(|error| error.to_string())?;
        if inner.active.is_some() {
            return Err("Another plugin operation is running".into());
        }
        let cancelled = Arc::new(AtomicBool::new(false));
        inner.active = Some((operation_id.to_owned(), cancelled.clone()));
        Ok(Operation {
            manager: self,
            cancelled,
        })
    }

    pub(crate) fn cancel(&self, operation_id: &str) -> Result<()> {
        let inner = self.0.lock().map_err(|error| error.to_string())?;
        let (id, cancelled) = inner
            .active
            .as_ref()
            .ok_or("Plugin operation is no longer running")?;
        if id != operation_id {
            return Err("Plugin operation ID does not match".into());
        }
        cancelled.store(true, Ordering::SeqCst);
        Ok(())
    }

    pub(crate) fn inspect(&self, cli: Cli, operation_id: &str) -> Result<PluginInventory> {
        let operation = self.begin(operation_id)?;
        let program = runner::resolve(cli, &operation.cancelled)?;
        let version = program.text(&["--version".into()], &operation.cancelled)?;
        if version.is_empty() || version.len() > 256 {
            return Err("Unexpected CLI version output".into());
        }
        let args = match cli {
            Cli::Agy => vec!["plugin", "list", "--json"],
            Cli::Claude | Cli::Codex => vec!["plugin", "list", "--available", "--json"],
        };
        let output = program.text(
            &args.into_iter().map(str::to_owned).collect::<Vec<_>>(),
            &operation.cancelled,
        )?;
        let plugins = inventory::plugins(cli, &output)?;
        let (marketplaces, marketplaces_error) = if cli == Cli::Agy {
            (Vec::new(), None)
        } else {
            let args = ["plugin", "marketplace", "list", "--json"].map(str::to_owned);
            match program
                .text(&args, &operation.cancelled)
                .and_then(|text| inventory::marketplaces(&text))
            {
                Ok(entries) => (entries, None),
                Err(error) => (Vec::new(), Some(error)),
            }
        };
        if operation.cancelled.load(Ordering::SeqCst) {
            return Err("Plugin inventory cancelled".into());
        }
        Ok(PluginInventory {
            cli,
            version,
            plugins,
            marketplaces,
            marketplaces_error,
        })
    }

    pub(crate) fn preview(&self, request: PluginRequest) -> Result<PluginPlan> {
        let args = action_args(&request)?;
        let operation = self.begin("preview")?;
        let program = runner::resolve(request.cli, &operation.cancelled)?;
        self.prepare(request, args, None, program)
    }

    fn prepare(
        &self,
        request: PluginRequest,
        args: Vec<String>,
        approval_command: Option<String>,
        program: runner::Program,
    ) -> Result<PluginPlan> {
        let mut inner = self.0.lock().map_err(|error| error.to_string())?;
        inner.next_id = inner
            .next_id
            .checked_add(1)
            .ok_or("Plugin plan ID exhausted")?;
        let plan = PluginPlan {
            id: inner.next_id,
            request,
            args,
            approval_command,
        };
        inner.plan = Some(Prepared {
            plan: plan.clone(),
            program,
        });
        Ok(plan)
    }

    pub(crate) fn apply(&self, id: u32, operation_id: &str) -> Result<PluginOutcome> {
        let operation = self.begin(operation_id)?;
        let prepared = {
            let mut inner = self.0.lock().map_err(|error| error.to_string())?;
            if inner.plan.as_ref().map(|p| p.plan.id) != Some(id) {
                return Err("Plugin plan expired; review the action again".into());
            }
            inner.plan.take().expect("checked plugin plan")
        };
        let output = prepared
            .program
            .run(&prepared.plan.args, &operation.cancelled)?;
        let request = &prepared.plan.request;
        if request.cli == Cli::Claude
            && matches!(request.action, PluginAction::Install | PluginAction::Update)
        {
            let approval = match inventory::approval(&output.stdout) {
                Ok(approval) => approval,
                Err(error) => {
                    output.success()?;
                    return Err(error);
                }
            };
            if let Some((command, hash)) = approval {
                let mut args = action_args(request)?;
                args.extend(["--accept-command".into(), hash]);
                let plan = self.prepare(request.clone(), args, Some(command), prepared.program)?;
                return Ok(PluginOutcome::ApprovalRequired { plan });
            }
        }
        output.success()?;
        Ok(PluginOutcome::Completed)
    }
}

fn validate_operation_id(id: &str) -> Result<()> {
    if id.is_empty() || id.len() > 64 || !id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
    {
        return Err("Invalid plugin operation ID".into());
    }
    Ok(())
}

fn action_args(request: &PluginRequest) -> Result<Vec<String>> {
    use PluginAction::*;
    let target = request.target.trim();
    if target.is_empty()
        || target.len() > 2048
        || target.starts_with('-')
        || target.chars().any(char::is_control)
    {
        return Err("Enter a valid plugin identifier or marketplace source".into());
    }
    if (matches!(request.action, AddMarketplace)
        || (request.cli == Cli::Agy && request.action == Install))
        && target.contains("://")
    {
        let url = tauri::Url::parse(target).map_err(|_| "Invalid source URL")?;
        if !matches!(url.scheme(), "https" | "ssh")
            || !url.username().is_empty() && url.scheme() != "ssh"
            || url.password().is_some()
            || url.query().is_some()
            || url.fragment().is_some()
        {
            return Err("Use an HTTPS/SSH source without credentials, query or fragment".into());
        }
    }
    let mut args: Vec<String> = vec!["plugin".into()];
    match (request.cli, request.action) {
        (Cli::Agy, Install | Enable | Disable | Uninstall) => {
            args.extend([
                match request.action {
                    Install => "install",
                    Enable => "enable",
                    Disable => "disable",
                    _ => "uninstall",
                }
                .into(),
                target.into(),
            ]);
        }
        (Cli::Agy, _) => {
            return Err("Manage agy marketplaces and updates in its native plugin manager".into())
        }
        (Cli::Claude, Install | Enable | Disable | Uninstall | Update) => {
            args.extend([
                match request.action {
                    Install => "install",
                    Enable => "enable",
                    Disable => "disable",
                    Uninstall => "uninstall",
                    _ => "update",
                }
                .into(),
                target.into(),
                "--scope".into(),
                "user".into(),
                "--json".into(),
            ]);
        }
        (Cli::Claude, AddMarketplace | RemoveMarketplace | RefreshMarketplace) => {
            args.extend([
                "marketplace".into(),
                match request.action {
                    AddMarketplace => "add",
                    RemoveMarketplace => "remove",
                    _ => "update",
                }
                .into(),
                target.into(),
            ]);
            if request.action != RefreshMarketplace {
                args.extend(["--scope".into(), "user".into()]);
            }
            args.push("--json".into());
        }
        (Cli::Codex, Install | Uninstall) => {
            args.extend([
                if request.action == Install {
                    "add"
                } else {
                    "remove"
                }
                .into(),
                target.into(),
                "--json".into(),
            ]);
        }
        (Cli::Codex, AddMarketplace | RemoveMarketplace | RefreshMarketplace) => {
            args.extend([
                "marketplace".into(),
                match request.action {
                    AddMarketplace => "add",
                    RemoveMarketplace => "remove",
                    _ => "upgrade",
                }
                .into(),
                target.into(),
                "--json".into(),
            ]);
        }
        (Cli::Codex, _) => return Err("Use Codex /plugins for enable, disable and update".into()),
    }
    Ok(args)
}

#[cfg(test)]
mod tests;
