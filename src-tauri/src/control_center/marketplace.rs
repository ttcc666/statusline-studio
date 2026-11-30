//! Public catalogs only discover resources. The existing deployment flow owns client writes.
use super::*;
use crate::config_deployment::atomic_write;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};

#[cfg(windows)]
mod github;
#[cfg(windows)]
mod network;
#[cfg(windows)]
mod registry;
#[cfg(all(test, windows))]
mod tests;
pub(crate) mod updates;

#[derive(Clone, Debug, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ResourceOrigin {
    pub id: String,
    pub discovery_id: String,
    pub url: String,
    pub version: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct GithubSource {
    pub repository: String,
    pub reference: String,
    pub path: String,
}

#[derive(Serialize, Deserialize)]
struct Sources {
    version: u32,
    repositories: Vec<GithubSource>,
}

#[derive(Clone, Debug, Serialize, Deserialize, Type)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum MarketReference {
    Registry { name: String, version: String },
    Github { source: GithubSource },
    SkillsSh { repository: String, skill: String },
}

#[derive(Clone, Debug, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct MarketEntry {
    pub id: String,
    pub name: String,
    pub description: String,
    pub url: String,
    pub version: String,
    pub installs: Option<u32>,
    pub reference: Option<MarketReference>,
    pub problem: Option<String>,
}

#[derive(Clone, Deserialize, Type)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum MarketSearch {
    Registry {
        query: String,
        cursor: Option<String>,
    },
    SkillsSh {
        query: String,
    },
    Github {
        source: GithubSource,
        query: String,
    },
}

#[derive(Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct MarketPage {
    pub entries: Vec<MarketEntry>,
    pub next_cursor: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct MarketField {
    pub key: String,
    pub label: String,
    pub description: String,
    pub required: bool,
    pub secret: bool,
    pub default_value: String,
    pub choices: Vec<String>,
}

#[derive(Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct MarketChoice {
    pub id: String,
    pub label: String,
    pub config: Option<McpConfig>,
    pub fields: Vec<MarketField>,
    pub problem: Option<String>,
}

#[derive(Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SkillPreview {
    pub content: String,
    pub files: Vec<String>,
    pub bytes: u32,
}

#[derive(Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct MarketDetail {
    pub entry: MarketEntry,
    pub choices: Vec<MarketChoice>,
    pub candidates: Vec<MarketEntry>,
    pub skill: Option<SkillPreview>,
}

#[derive(Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct MarketInstall {
    pub reference: MarketReference,
    pub discovery_id: String,
    pub name: String,
    pub targets: Vec<Cli>,
    pub choice: String,
    pub values: BTreeMap<String, String>,
    pub oauth: bool,
    pub download_id: String,
}

#[derive(Default)]
pub struct MarketDownloads(Mutex<BTreeMap<String, Arc<AtomicBool>>>);

pub(crate) struct DownloadGuard<'a> {
    state: &'a MarketDownloads,
    id: String,
    pub cancelled: Arc<AtomicBool>,
}

impl MarketDownloads {
    pub(crate) fn begin(&self, id: &str) -> Result<DownloadGuard<'_>> {
        skills::valid_name(id)?;
        let mut active = self.0.lock().map_err(|e| e.to_string())?;
        if active.len() >= 3 || active.contains_key(id) {
            return Err("A download is already running; wait for it to finish".into());
        }
        let cancelled = Arc::new(AtomicBool::new(false));
        active.insert(id.into(), cancelled.clone());
        Ok(DownloadGuard {
            state: self,
            id: id.into(),
            cancelled,
        })
    }

    pub(crate) fn cancel(&self, id: &str) -> Result<()> {
        let active = self.0.lock().map_err(|e| e.to_string())?;
        if let Some(flag) = active.get(id) {
            flag.store(true, Ordering::SeqCst);
        }
        Ok(())
    }
}

impl Drop for DownloadGuard<'_> {
    fn drop(&mut self) {
        match self.state.0.lock() {
            Ok(mut active) => {
                active.remove(&self.id);
            }
            Err(error) => log::error!("Could not release marketplace download: {error}"),
        }
    }
}

pub(crate) fn sources(loc: &Locations) -> Result<Vec<GithubSource>> {
    let saved = store::read::<Sources>(&loc.data.join("market-sources.bin"))?;
    match saved {
        Some(value) if value.version == 1 => Ok(value.repositories),
        Some(_) => Err("Unsupported market source version".into()),
        None => Ok(["vercel-labs/agent-skills", "anthropics/skills"]
            .map(|repository| GithubSource {
                repository: repository.into(),
                reference: "HEAD".into(),
                path: "skills".into(),
            })
            .into()),
    }
}

pub(crate) fn save_source(loc: &Locations, source: GithubSource, remove: bool) -> Result<()> {
    validate_source(&source)?;
    let mut repositories = sources(loc)?;
    if remove {
        repositories.retain(|item| item != &source);
    } else if !repositories.contains(&source) {
        if repositories.len() >= 32 {
            return Err("At most 32 GitHub sources can be saved".into());
        }
        repositories.push(source);
    }
    skills::safe_path(&loc.data)?;
    atomic_write(
        &loc.data.join("market-sources.bin"),
        &store::encode(&Sources {
            version: 1,
            repositories,
        })?,
    )
}

fn validate_source(source: &GithubSource) -> Result<()> {
    let parts: Vec<_> = source.repository.split('/').collect();
    if parts.len() != 2
        || parts.iter().any(|p| {
            p.is_empty()
                || p.len() > 100
                || *p == "."
                || *p == ".."
                || !p
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b"-_.".contains(&c))
        })
    {
        return Err("Use a public GitHub repository in owner/repo format".into());
    }
    if source.reference.is_empty()
        || source.reference.len() > 200
        || source.reference.chars().any(char::is_control)
    {
        return Err("A branch, tag or commit is required (HEAD uses the default branch)".into());
    }
    if !source.path.is_empty() {
        github_path(&source.path)?;
    }
    Ok(())
}

fn github_path(path: &str) -> Result<()> {
    if path.len() > 1024 || path.split('/').count() > 32 {
        return Err("Skill path is too long or deeply nested".into());
    }
    for part in path.split('/') {
        // File names allow spaces and Unicode, but never Windows aliases or separators.
        let stem = part
            .split('.')
            .next()
            .unwrap_or_default()
            .to_ascii_uppercase();
        if part.is_empty()
            || part == "."
            || part == ".."
            || part.ends_with(['.', ' '])
            || part
                .chars()
                .any(|c| c.is_control() || "\\:<>\"|?*".contains(c))
            || matches!(
                stem.as_str(),
                "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
            )
            || ["COM¹", "COM²", "COM³", "LPT¹", "LPT²", "LPT³"].contains(&stem.as_str())
            || (stem.len() == 4
                && (stem.starts_with("COM") || stem.starts_with("LPT"))
                && matches!(stem.as_bytes()[3], b'1'..=b'9'))
        {
            return Err("Unsafe Windows skill path".into());
        }
    }
    Ok(())
}

pub(crate) struct PreparedInstall {
    origin: ResourceOrigin,
    payload: Payload,
    staging: Option<tempfile::TempDir>,
}

pub(crate) fn install(
    loc: &Locations,
    request: MarketInstall,
    prepared: PreparedInstall,
    cancelled: &AtomicBool,
) -> Result<String> {
    loc.validate_targets(
        match &prepared.payload {
            Payload::Mcp { .. } => ResourceKind::Mcp,
            Payload::Skill { .. } => ResourceKind::Skill,
        },
        &request.targets,
    )?;
    match &prepared.payload {
        Payload::Mcp { .. } => mcp::validate_name(&request.name, &request.targets),
        Payload::Skill { .. } => skills::valid_name(&request.name),
    }?;
    if request.name.eq_ignore_ascii_case("statusline_studio") {
        return Err("statusline_studio is managed by the statusline workspace".into());
    }
    if cancelled.load(Ordering::SeqCst) {
        return Err("Download cancelled".into());
    }
    let mut catalog = store::load(loc)?;
    if catalog.resources.iter().any(|r| {
        r.origin
            .as_ref()
            .is_some_and(|o| o.id == prepared.origin.id)
    }) {
        return Err("This resource is already in the library".into());
    }
    let id = store::add(
        &mut catalog,
        request.name.clone(),
        vec![],
        prepared.payload.clone(),
    )?;
    let index = catalog.resources.len() - 1;
    catalog.resources[index].set_targets_for(loc, request.targets);
    publish(loc, &mut catalog, index, prepared, cancelled)?;
    Ok(id)
}

fn publish(
    loc: &Locations,
    catalog: &mut Catalog,
    index: usize,
    mut prepared: PreparedInstall,
    cancelled: &AtomicBool,
) -> Result<()> {
    let resource = &mut catalog.resources[index];
    let mut cache = None;
    if let Some(staging) = prepared.staging.take() {
        let downloads = loc.data.join("downloads");
        skills::safe_path(&downloads)?;
        std::fs::create_dir_all(&downloads).map_err(|e| e.to_string())?;
        let directory = tempfile::Builder::new()
            .prefix(&format!("{}-", resource.id))
            .tempdir_in(downloads)
            .map_err(|e| e.to_string())?;
        let destination = directory.path().join(&resource.name);
        let Payload::Skill { source, files } = &mut prepared.payload else {
            unreachable!("only skills have staging")
        };
        // Snapshot is authoritative. The persistent source directory supports existing local reimport.
        skills::replace(&destination, Some(files))?;
        *source = destination;
        cache = Some(directory);
        drop(staging);
    }
    resource.payload = prepared.payload;
    resource.origin = Some(prepared.origin);
    // Cancellation and catalog write share the same lock at the command boundary.
    if cancelled.load(Ordering::SeqCst) {
        return Err("Download cancelled".into());
    }
    store::persist(loc, catalog)?;
    if let Some(cache) = cache {
        let _ = cache.keep();
    }
    Ok(())
}

#[cfg(windows)]
pub(crate) use network::{detail, prepare, search};

#[cfg(not(windows))]
pub(crate) async fn search(_: MarketSearch) -> Result<MarketPage> {
    Err("Marketplace currently supports Windows only".into())
}
#[cfg(not(windows))]
pub(crate) async fn detail(_: MarketReference) -> Result<MarketDetail> {
    Err("Marketplace currently supports Windows only".into())
}
#[cfg(not(windows))]
pub(crate) async fn prepare(_: &MarketInstall, _: Arc<AtomicBool>) -> Result<PreparedInstall> {
    Err("Marketplace currently supports Windows only".into())
}
