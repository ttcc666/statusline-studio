use super::{deployment::read_state, Locations};
use crate::{
    commands::statusline::Cli,
    config_deployment::{atomic_write, read_file, Result},
    protected_storage,
};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::path::Path;

#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum ProviderAuth {
    Bearer,
    ApiKey,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CodexConnection {
    pub supports_websockets: bool,
    pub websocket_connect_timeout_ms: Option<u32>,
    pub stream_idle_timeout_ms: Option<u32>,
    pub request_max_retries: Option<u32>,
    pub stream_max_retries: Option<u32>,
}

#[derive(Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ProviderConfig {
    pub name: String,
    pub base_url: String,
    pub model: String,
    pub auth: ProviderAuth,
    pub opus_model: String,
    pub sonnet_model: String,
    pub haiku_model: String,
    #[serde(default)]
    pub codex_connection: Option<CodexConnection>,
}

#[derive(Deserialize, Type)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum KeyChange {
    Keep,
    Clear,
    Replace { value: String },
}

#[derive(Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SaveProvider {
    pub cli: Cli,
    pub id: Option<String>,
    pub revision: Option<u32>,
    pub config: ProviderConfig,
    pub key: KeyChange,
}

#[derive(Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ProviderSummary {
    pub id: String,
    pub revision: u32,
    pub config: ProviderConfig,
    pub has_key: bool,
}

#[derive(Clone, Serialize, Deserialize)]
pub(super) struct StoredProvider {
    pub id: String,
    pub revision: u32,
    pub config: ProviderConfig,
    pub key: Option<String>,
}

impl StoredProvider {
    pub fn summary(&self) -> ProviderSummary {
        ProviderSummary {
            id: self.id.clone(),
            revision: self.revision,
            config: self.config.clone(),
            has_key: self.key.is_some(),
        }
    }
}

#[derive(Serialize, Deserialize)]
pub(super) struct Catalog {
    pub version: u32,
    pub next_id: u32,
    pub revision: u32,
    pub providers: Vec<StoredProvider>,
}

pub(super) fn read_protected<T: serde::de::DeserializeOwned>(path: &Path) -> Result<Option<T>> {
    read_file(path)?
        .map(|bytes| {
            let plain = protected_storage::unprotect(&bytes)?;
            serde_json::from_slice(&plain)
                .map_err(|_| format!("Invalid protected data: {}", path.display()))
        })
        .transpose()
}

pub(super) fn protected_json(value: &impl Serialize) -> Result<Vec<u8>> {
    protected_storage::protect(
        &serde_json::to_vec(value).map_err(|_| "Cannot serialize provider data")?,
    )
}

pub(super) fn load(loc: &Locations) -> Result<Catalog> {
    let catalog = read_protected::<Catalog>(&loc.data.join("providers.bin"))?.unwrap_or(Catalog {
        version: 1,
        next_id: 1,
        revision: 0,
        providers: vec![],
    });
    if catalog.version != 1 {
        return Err("Unsupported provider catalog version".into());
    }
    Ok(catalog)
}

fn persist(loc: &Locations, catalog: &mut Catalog) -> Result<()> {
    catalog.revision = catalog
        .revision
        .checked_add(1)
        .ok_or("Provider revision limit reached")?;
    atomic_write(&loc.data.join("providers.bin"), &protected_json(catalog)?)
}

fn validate(config: &ProviderConfig, cli: Cli) -> Result<()> {
    for (field, value, limit) in [
        ("name", &config.name, 120),
        ("model", &config.model, 256),
        ("Opus model", &config.opus_model, 256),
        ("Sonnet model", &config.sonnet_model, 256),
        ("Haiku model", &config.haiku_model, 256),
    ] {
        if value.len() > limit || value.chars().any(char::is_control) || value.trim() != value {
            return Err(format!("Invalid {field}: remove surrounding whitespace/control characters and check length"));
        }
    }
    if config.name.is_empty() {
        return Err("Provider name is required".into());
    }
    validate_base_url(&config.base_url, cli)?;
    if cli == Cli::Codex && config.model.is_empty() {
        return Err("Codex requires a model ID".into());
    }
    if let Some(connection) = &config.codex_connection {
        if cli != Cli::Codex {
            return Err("Custom connection settings are only supported by Codex".into());
        }
        if connection
            .request_max_retries
            .is_some_and(|value| value > 100)
            || connection
                .stream_max_retries
                .is_some_and(|value| value > 100)
        {
            return Err("Codex retry counts must be between 0 and 100".into());
        }
    }
    if cli != Cli::Claude
        && (config.auth != ProviderAuth::Bearer
            || !config.opus_model.is_empty()
            || !config.sonnet_model.is_empty()
            || !config.haiku_model.is_empty())
    {
        return Err(
            "Claude authentication and model mappings are not supported by this CLI".into(),
        );
    }
    Ok(())
}

pub(super) fn validate_base_url(base_url: &str, cli: Cli) -> Result<()> {
    if base_url.len() > 2048
        || base_url.chars().any(char::is_control)
        || base_url.trim() != base_url
    {
        return Err(
            "Invalid base URL: remove surrounding whitespace/control characters and check length"
                .into(),
        );
    }
    if base_url.is_empty() {
        if cli != Cli::Agy {
            return Err("Base URL is required".into());
        }
    } else {
        let url = tauri::Url::parse(base_url).map_err(|_| "Invalid base URL")?;
        if !matches!(url.scheme(), "http" | "https")
            || url.host_str().is_none()
            || !url.username().is_empty()
            || url.password().is_some()
            || url.query().is_some()
            || url.fragment().is_some()
        {
            return Err("Base URL must be HTTP(S), without credentials, query or fragment".into());
        }
    }
    Ok(())
}

pub(super) fn resolve_key(change: KeyChange, saved: Option<&str>) -> Result<Option<String>> {
    match change {
        KeyChange::Keep => Ok(saved.map(str::to_owned)),
        KeyChange::Clear => Ok(None),
        KeyChange::Replace { value } => {
            if value.is_empty()
                || value.len() > 8192
                || value.trim() != value
                || value.chars().any(char::is_control)
            {
                return Err(
                    "API key must be a nonempty single line without surrounding whitespace".into(),
                );
            }
            Ok(Some(value))
        }
    }
}

pub(crate) fn save(loc: &Locations, request: SaveProvider) -> Result<ProviderSummary> {
    validate(&request.config, loc.cli)?;
    let mut catalog = load(loc)?;
    let position = request
        .id
        .as_ref()
        .map(|id| {
            catalog
                .providers
                .iter()
                .position(|p| &p.id == id)
                .ok_or("Provider no longer exists")
        })
        .transpose()?;
    let original = position.map(|i| &catalog.providers[i]);
    if original.map(|p| p.revision) != request.revision {
        return Err("Provider changed; reload before saving".into());
    }
    let key = resolve_key(request.key, original.and_then(|p| p.key.as_deref()))?;
    let id = original
        .map(|p| p.id.clone())
        .unwrap_or_else(|| format!("studio_{}", catalog.next_id));
    let provider = StoredProvider {
        id,
        revision: original.map_or(Ok(1), |p| {
            p.revision
                .checked_add(1)
                .ok_or("Provider revision limit reached")
        })?,
        config: request.config,
        key,
    };
    let summary = provider.summary();
    if let Some(i) = position {
        catalog.providers[i] = provider;
    } else {
        catalog.next_id = catalog
            .next_id
            .checked_add(1)
            .ok_or("Provider ID limit reached")?;
        catalog.providers.push(provider);
    }
    persist(loc, &mut catalog)?;
    Ok(summary)
}

pub(crate) fn duplicate(loc: &Locations, id: &str, name: String) -> Result<ProviderSummary> {
    let catalog = load(loc)?;
    let original = catalog
        .providers
        .iter()
        .find(|p| p.id == id)
        .ok_or("Provider no longer exists")?;
    let mut config = original.config.clone();
    config.name = name;
    save(
        loc,
        SaveProvider {
            cli: loc.cli,
            id: None,
            revision: None,
            config,
            key: original
                .key
                .clone()
                .map_or(KeyChange::Clear, |value| KeyChange::Replace { value }),
        },
    )
}

pub(crate) fn delete(loc: &Locations, id: &str, revision: u32) -> Result<()> {
    if read_state(loc)?
        .active
        .as_ref()
        .is_some_and(|active| active.id == id)
    {
        return Err("Switch away from the active provider before deleting it".into());
    }
    let mut catalog = load(loc)?;
    let index = catalog
        .providers
        .iter()
        .position(|p| p.id == id)
        .ok_or("Provider no longer exists")?;
    if catalog.providers[index].revision != revision {
        return Err("Provider changed; reload before deleting".into());
    }
    catalog.providers.remove(index);
    persist(loc, &mut catalog)
}
