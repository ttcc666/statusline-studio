use super::{
    adapters, shell,
    store::{self, protected_json, read_protected, StoredProvider},
    Locations, ProviderSummary,
};
use crate::{
    commands::statusline::Cli,
    config_deployment::{
        atomic_write, check_snapshot, commit_files, read_file, FileChange, Result,
    },
    protected_storage,
};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::{
    path::PathBuf,
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};

#[derive(Clone, Serialize, Deserialize)]
pub(super) struct ActiveProvider {
    pub id: String,
    pub revision: u32,
}

#[derive(Default, Serialize, Deserialize)]
pub(super) struct State {
    pub active: Option<ActiveProvider>,
    pub last_backup: Option<String>,
    pub baseline: Option<Vec<u8>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub codex_connection_baseline: Option<Vec<u8>>,
    pub files: Vec<FileChange>,
}

#[derive(Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ProviderStatus {
    pub providers: Vec<ProviderSummary>,
    pub active_id: Option<String>,
    pub pending_changes: bool,
    pub drifted: bool,
    pub can_restore: bool,
    pub config_path: String,
}

#[derive(Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SwitchProvider {
    pub cli: Cli,
    pub id: Option<String>,
}

#[derive(Clone, Serialize, Type)]
pub struct ProviderChange {
    pub path: String,
    pub fields: Vec<String>,
}

#[derive(Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum ProviderWarning {
    RemovedResponsesWebsockets,
    RemovedResponsesWebsocketsV2,
}

#[derive(Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ProviderPlan {
    pub id: u32,
    pub changes: Vec<ProviderChange>,
    pub restoring: bool,
    pub warnings: Vec<ProviderWarning>,
}

#[derive(Serialize, Deserialize)]
struct Backup {
    config: PathBuf,
    files: Vec<FileChange>,
}

struct Prepared {
    id: u32,
    config: PathBuf,
    catalog: Option<Vec<u8>>,
    files: Vec<FileChange>,
    backup: PathBuf,
    restoring: bool,
}

#[derive(Default)]
pub struct ProviderDeploymentState(Mutex<(u32, Option<Prepared>)>);

pub(super) fn read_state(loc: &Locations) -> Result<State> {
    let mut state: State = read_protected(&loc.data.join("state.bin"))?.unwrap_or_default();
    if loc.cli == Cli::Agy {
        let count = state.files.len();
        state
            .files
            .retain(|f| f.path == loc.config || f.path == loc.home.join(".agy_env"));
        if state.files.len() != count {
            // Older releases also owned profiles/runtime. Do not restore those backups.
            state.last_backup = None;
        }
    }
    Ok(state)
}

pub(crate) fn inspect(loc: &Locations) -> Result<ProviderStatus> {
    let catalog = store::load(loc)?;
    let state = read_state(loc)?;
    let pending_changes = state.active.as_ref().is_some_and(|a| {
        catalog
            .providers
            .iter()
            .find(|p| p.id == a.id)
            .is_none_or(|p| p.revision != a.revision)
    });
    Ok(ProviderStatus {
        providers: catalog
            .providers
            .iter()
            .map(StoredProvider::summary)
            .collect(),
        active_id: state.active.map(|a| a.id),
        pending_changes,
        drifted: check_snapshot(&state.files, true).is_err(),
        can_restore: state.last_backup.is_some(),
        config_path: loc.config.display().to_string(),
    })
}

fn file(
    files: &mut Vec<FileChange>,
    changes: &mut Vec<ProviderChange>,
    path: PathBuf,
    before: Option<Vec<u8>>,
    after: Vec<u8>,
    fields: Vec<String>,
) {
    if before.as_deref() != Some(&after) {
        changes.push(ProviderChange {
            path: path.display().to_string(),
            fields,
        });
    }
    files.push(FileChange {
        path,
        before,
        after,
    });
}

fn configure(
    loc: &Locations,
    provider: Option<&StoredProvider>,
    before: Option<Vec<u8>>,
    baseline: Option<&[u8]>,
    connection_baseline: Option<&[u8]>,
) -> Result<(Vec<FileChange>, Vec<ProviderChange>)> {
    let mut files = vec![];
    let mut changes = vec![];
    let key = provider
        .map(|p| p.key.as_deref().ok_or("Save an API key before switching"))
        .transpose()?;
    let after = adapters::configuration(
        loc,
        before.as_deref(),
        baseline,
        provider,
        connection_baseline,
    )?;
    let fields = adapters::changed_keys(loc.cli, before.as_deref(), &after)?;
    // Keep the exact input used to render the output as the transaction's snapshot.
    file(
        &mut files,
        &mut changes,
        loc.config.clone(),
        before,
        after,
        fields,
    );
    match loc.cli {
        Cli::Agy => {
            let path = loc.home.join(".agy_env");
            let before = read_file(&path)?;
            if key.is_some() || before.is_some() {
                let bytes = shell::env_file(
                    before.as_deref().unwrap_or_default(),
                    key,
                    provider.map_or("", |p| p.config.base_url.as_str()),
                )?;
                file(
                    &mut files,
                    &mut changes,
                    path,
                    before,
                    bytes,
                    vec!["GEMINI_API_KEY (redacted) / GOOGLE_GEMINI_BASE_URL".into()],
                );
            }
        }
        Cli::Codex => {
            if let Some(provider) = provider {
                let helper = loc.data.join("statusline-studio-credential.ps1");
                let credential = loc.data.join(format!("key-{}.bin", provider.id));
                file(
                    &mut files,
                    &mut changes,
                    helper.clone(),
                    read_file(&helper)?,
                    include_bytes!("credential.ps1").to_vec(),
                    vec!["credential helper".into()],
                );
                file(
                    &mut files,
                    &mut changes,
                    credential.clone(),
                    read_file(&credential)?,
                    protected_storage::protect(key.expect("provider key validated").as_bytes())?,
                    vec!["API key (encrypted, redacted)".into()],
                );
            }
        }
        Cli::Claude => {}
    }
    Ok((files, changes))
}

pub(crate) fn preview(
    loc: &Locations,
    request: SwitchProvider,
    pending: &ProviderDeploymentState,
) -> Result<ProviderPlan> {
    if loc.cli == Cli::Codex && request.id.is_some() {
        shell::check_codex()?;
    }
    prepare(loc, request, pending)
}

fn prepare(
    loc: &Locations,
    request: SwitchProvider,
    pending: &ProviderDeploymentState,
) -> Result<ProviderPlan> {
    let mut slot = pending.0.lock().map_err(|e| e.to_string())?;
    slot.1 = None;
    let catalog_bytes = read_file(&loc.data.join("providers.bin"))?;
    let catalog = store::load(loc)?;
    let provider = request
        .id
        .as_ref()
        .map(|id| {
            catalog
                .providers
                .iter()
                .find(|p| &p.id == id)
                .ok_or("Provider no longer exists")
        })
        .transpose()?;
    let mut state = read_state(loc)?;
    let before = read_file(&loc.config)?;
    if read_file(&loc.data.join("state.bin"))?.is_none() {
        state.baseline = before.clone();
    }
    let warnings = adapters::warnings(loc.cli, before.as_deref())?;
    let custom_connection =
        loc.cli == Cli::Codex && provider.is_some_and(|p| p.config.codex_connection.is_some());
    if custom_connection && state.codex_connection_baseline.is_none() {
        // Capture the defaults at the first override, not at the first provider switch.
        state.codex_connection_baseline = Some(before.clone().unwrap_or_default());
    }
    let (mut files, changes) = configure(
        loc,
        provider,
        before,
        state.baseline.as_deref(),
        state.codex_connection_baseline.as_deref(),
    )?;
    if !custom_connection {
        state.codex_connection_baseline = None;
    }
    slot.0 = slot.0.checked_add(1).ok_or("Preview ID limit reached")?;
    let id = slot.0;
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_nanos();
    let name = format!("backup-{timestamp}-{id}.bin");
    let backup = loc.data.join(&name);
    state.active = provider.map(|p| ActiveProvider {
        id: p.id.clone(),
        revision: p.revision,
    });
    state.last_backup = Some(name);
    state.files = files.clone();
    files.push(FileChange {
        path: loc.data.join("state.bin"),
        before: read_file(&loc.data.join("state.bin"))?,
        after: protected_json(&state)?,
    });
    slot.1 = Some(Prepared {
        id,
        config: loc.config.clone(),
        catalog: catalog_bytes,
        files,
        backup,
        restoring: false,
    });
    Ok(ProviderPlan {
        id,
        changes,
        restoring: false,
        warnings,
    })
}

pub(crate) fn restore_preview(
    loc: &Locations,
    pending: &ProviderDeploymentState,
) -> Result<ProviderPlan> {
    let mut slot = pending.0.lock().map_err(|e| e.to_string())?;
    slot.1 = None;
    let state = read_state(loc)?;
    let name = state.last_backup.ok_or("No provider backup is available")?;
    if !name.starts_with("backup-")
        || name
            .chars()
            .any(|c| !c.is_ascii_alphanumeric() && c != '-' && c != '.')
    {
        return Err("Invalid backup identifier".into());
    }
    let backup_path = loc.data.join(name);
    let backup: Backup = read_protected(&backup_path)?.ok_or("Provider backup is missing")?;
    if backup.config != loc.config {
        return Err("Backup targets a different CLI directory".into());
    }
    check_snapshot(&backup.files, true)?;
    if let Some(previous) = backup
        .files
        .iter()
        .find(|f| f.path == loc.data.join("state.bin"))
        .and_then(|f| f.before.as_ref())
    {
        let previous: State = serde_json::from_slice(&protected_storage::unprotect(previous)?)
            .map_err(|_| "Invalid saved provider state")?;
        let catalog = store::load(loc)?;
        if previous
            .active
            .is_some_and(|a| !catalog.providers.iter().any(|p| p.id == a.id))
        {
            return Err(
                "The previous provider was deleted; select a saved provider instead".into(),
            );
        }
    }
    slot.0 = slot.0.checked_add(1).ok_or("Preview ID limit reached")?;
    let id = slot.0;
    let changes = backup
        .files
        .iter()
        .filter(|f| f.path != loc.data.join("state.bin") && f.before.as_deref() != Some(&f.after))
        .map(|f| ProviderChange {
            path: f.path.display().to_string(),
            fields: vec!["restore snapshot (credentials redacted)".into()],
        })
        .collect();
    slot.1 = Some(Prepared {
        id,
        config: loc.config.clone(),
        catalog: read_file(&loc.data.join("providers.bin"))?,
        files: backup.files,
        backup: backup_path,
        restoring: true,
    });
    Ok(ProviderPlan {
        id,
        changes,
        restoring: true,
        warnings: vec![],
    })
}

pub(crate) fn apply(loc: &Locations, id: u32, pending: &ProviderDeploymentState) -> Result<()> {
    let prepared = pending
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .1
        .take()
        .filter(|p| p.id == id)
        .ok_or("Preview expired; review changes again")?;
    if prepared.config != loc.config
        || read_file(&loc.data.join("providers.bin"))? != prepared.catalog
    {
        return Err("Provider or config directory changed; review changes again".into());
    }
    check_snapshot(&prepared.files, prepared.restoring)?;
    if !prepared.restoring {
        atomic_write(
            &prepared.backup,
            &protected_json(&Backup {
                config: prepared.config,
                files: prepared.files.clone(),
            })?,
        )?;
    }
    let files: Vec<_> = if prepared.restoring {
        prepared.files.iter().rev().collect()
    } else {
        prepared.files.iter().collect()
    };
    commit_files(&files, !prepared.restoring, &prepared.backup, || Ok(()))
}

#[cfg(all(test, windows))]
mod tests;
