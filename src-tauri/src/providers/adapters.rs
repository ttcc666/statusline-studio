use super::{
    store::{ProviderAuth, StoredProvider},
    Locations,
};
use crate::{commands::statusline::Cli, config_deployment::Result};
use serde_json::{json, Map, Value};
use toml_edit::{value, Array, DocumentMut, Item, Table, TableLike};

const CLAUDE_ENV: &[&str] = &[
    "ANTHROPIC_BASE_URL",
    "ANTHROPIC_AUTH_TOKEN",
    "ANTHROPIC_API_KEY",
    "ANTHROPIC_MODEL",
    "ANTHROPIC_DEFAULT_MODEL",
    "ANTHROPIC_DEFAULT_OPUS_MODEL",
    "ANTHROPIC_DEFAULT_SONNET_MODEL",
    "ANTHROPIC_DEFAULT_HAIKU_MODEL",
    "CLAUDE_CODE_USE_BEDROCK",
    "CLAUDE_CODE_USE_VERTEX",
    "CLAUDE_CODE_USE_FOUNDRY",
];

const CODEX_CONNECTION_FIELDS: &[&str] = &[
    "supports_websockets",
    "websocket_connect_timeout_ms",
    "stream_idle_timeout_ms",
    "request_max_retries",
    "stream_max_retries",
];

fn settings(bytes: Option<&[u8]>) -> Result<Map<String, Value>> {
    match bytes {
        None => Ok(Map::new()),
        Some(bytes) => serde_json::from_slice(bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes))
            .map_err(|_| "Invalid CLI settings JSON; repair it before applying".into()),
    }
}

fn toml(bytes: Option<&[u8]>) -> Result<DocumentMut> {
    let bytes = bytes.unwrap_or_default();
    std::str::from_utf8(bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes))
        .map_err(|_| "Invalid TOML encoding")?
        .parse()
        .map_err(|_| "Invalid CLI TOML; repair it before applying".into())
}

fn restore_key(target: &mut Map<String, Value>, original: &Map<String, Value>, key: &str) {
    if let Some(value) = original.get(key) {
        target.insert(key.into(), value.clone());
    } else {
        target.remove(key);
    }
}

fn table<'a>(parent: &'a mut dyn TableLike, key: &str) -> Result<&'a mut dyn TableLike> {
    parent
        .entry(key)
        .or_insert_with(|| Item::Table(Table::new()))
        .as_table_like_mut()
        .ok_or_else(|| format!("Expected TOML table: {key}"))
}

pub(super) fn configuration(
    loc: &Locations,
    current: Option<&[u8]>,
    baseline: Option<&[u8]>,
    provider: Option<&StoredProvider>,
    connection_baseline: Option<&[u8]>,
) -> Result<Vec<u8>> {
    if loc.cli == Cli::Codex {
        let mut doc = toml(current)?;
        if let Some(baseline) = connection_baseline {
            let original = toml(Some(baseline))?;
            let original = original
                .get("model_providers")
                .and_then(|p| p.get("custom"));
            let providers = table(doc.as_table_mut(), "model_providers")?;
            let entry = table(providers, "custom")?;
            for key in CODEX_CONNECTION_FIELDS {
                if let Some(value) = original.and_then(|p| p.get(key)) {
                    entry.insert(key, value.clone());
                } else {
                    entry.remove(key);
                }
            }
        }
        if let Some(provider) = provider {
            // Sessions retain this ID; saved provider profiles only change its connection.
            doc["model_provider"] = value("custom");
            doc["model"] = value(&provider.config.model);
            let providers = table(doc.as_table_mut(), "model_providers")?;
            let credential_helper = loc.data.join("statusline-studio-credential.ps1");
            let entry = table(providers, "custom")?;
            entry.insert("name", value(&provider.config.name));
            entry.insert("base_url", value(&provider.config.base_url));
            entry.insert("wire_api", value("responses"));
            if let Some(connection) = &provider.config.codex_connection {
                entry.insert("supports_websockets", value(connection.supports_websockets));
                for (key, setting) in [
                    (
                        "websocket_connect_timeout_ms",
                        connection.websocket_connect_timeout_ms,
                    ),
                    ("stream_idle_timeout_ms", connection.stream_idle_timeout_ms),
                    ("request_max_retries", connection.request_max_retries),
                    ("stream_max_retries", connection.stream_max_retries),
                ] {
                    if let Some(setting) = setting {
                        entry.insert(key, value(i64::from(setting)));
                    } else {
                        entry.remove(key);
                    }
                }
            }
            // These alternate credentials conflict with the selected profile's auth helper.
            for key in [
                "env_key",
                "requires_openai_auth",
                "experimental_bearer_token",
            ] {
                entry.remove(key);
            }
            let auth = table(entry, "auth")?;
            auth.insert(
                "command",
                value(super::shell::powershell().to_string_lossy().as_ref()),
            );
            let mut args = Array::new();
            for arg in [
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
            ] {
                args.push(arg);
            }
            args.push(credential_helper.to_string_lossy().as_ref());
            args.push("-CredentialFile");
            args.push(
                loc.data
                    .join(format!("key-{}.bin", provider.id))
                    .to_string_lossy()
                    .as_ref(),
            );
            auth.insert("args", value(args));
            auth.entry("timeout_ms").or_insert(value(5000));
            auth.entry("refresh_interval_ms").or_insert(value(300000));
        } else {
            let original = toml(baseline)?;
            doc["model_provider"] = value("openai");
            if let Some(model) = original.get("model") {
                doc["model"] = model.clone();
            } else {
                doc.remove("model");
            }
        }
        return Ok(doc.to_string().into_bytes());
    }
    let mut doc = settings(current)?;
    let original = settings(baseline)?;
    if loc.cli == Cli::Agy {
        if let Some(current) = current {
            let enabled = doc.get("modelProvider");
            if (provider.is_some() && enabled == Some(&json!("gemini")))
                || (provider.is_none() && enabled.is_none())
            {
                return Ok(current.to_vec());
            }
        }
        if provider.is_some() {
            doc.insert("modelProvider".into(), json!("gemini"));
        } else {
            doc.remove("modelProvider");
        }
    } else {
        if let Some(provider) = provider {
            doc.remove("apiKeyHelper");
            if provider.config.model.is_empty() {
                doc.remove("model");
            } else {
                doc.insert("model".into(), json!(provider.config.model));
            }
        } else {
            restore_key(&mut doc, &original, "model");
            // Account mode must not restore a prior custom key/helper accidentally.
            doc.remove("apiKeyHelper");
        }
        let env = doc
            .entry("env")
            .or_insert_with(|| json!({}))
            .as_object_mut()
            .ok_or("Expected settings.env to be an object")?;
        for key in CLAUDE_ENV {
            env.remove(*key);
        }
        if let Some(provider) = provider {
            env.insert("ANTHROPIC_BASE_URL".into(), json!(provider.config.base_url));
            let key = if provider.config.auth == ProviderAuth::Bearer {
                "ANTHROPIC_AUTH_TOKEN"
            } else {
                "ANTHROPIC_API_KEY"
            };
            env.insert(
                key.into(),
                json!(provider
                    .key
                    .as_ref()
                    .ok_or("API key is required before switching")?),
            );
            for (key, model) in [
                ("ANTHROPIC_DEFAULT_OPUS_MODEL", &provider.config.opus_model),
                (
                    "ANTHROPIC_DEFAULT_SONNET_MODEL",
                    &provider.config.sonnet_model,
                ),
                (
                    "ANTHROPIC_DEFAULT_HAIKU_MODEL",
                    &provider.config.haiku_model,
                ),
            ] {
                if !model.is_empty() {
                    env.insert(key.into(), json!(model));
                }
            }
        }
    }
    let mut bytes = serde_json::to_vec_pretty(&doc).map_err(|_| "Cannot serialize CLI settings")?;
    bytes.push(b'\n');
    if current.is_some_and(|bytes| bytes.starts_with(b"\xef\xbb\xbf")) {
        bytes.splice(0..0, b"\xef\xbb\xbf".iter().copied());
    }
    Ok(bytes)
}

/// Enumerate changed leaf names only: values can contain pre-existing credentials.
pub(super) fn changed_keys(cli: Cli, before: Option<&[u8]>, after: &[u8]) -> Result<Vec<String>> {
    if cli == Cli::Codex {
        let a = toml(before)?;
        let b = toml(Some(after))?;
        let mut changes = vec![];
        for key in ["model_provider", "model"] {
            if a.get(key).map(Item::to_string) != b.get(key).map(Item::to_string) {
                changes.push(key.into());
            }
        }
        let a = a.get("model_providers").and_then(|p| p.get("custom"));
        let b = b.get("model_providers").and_then(|p| p.get("custom"));
        for key in [
            "name",
            "base_url",
            "wire_api",
            "auth",
            "env_key",
            "requires_openai_auth",
            "experimental_bearer_token",
        ]
        .into_iter()
        .chain(CODEX_CONNECTION_FIELDS.iter().copied())
        {
            if a.and_then(|p| p.get(key)).map(Item::to_string)
                != b.and_then(|p| p.get(key)).map(Item::to_string)
            {
                changes.push(format!("model_providers.custom.{key}"));
            }
        }
        return Ok(changes);
    }
    let a = settings(before)?;
    let b = settings(Some(after))?;
    let keys: std::collections::BTreeSet<String> = a.keys().chain(b.keys()).cloned().collect();
    let mut changes = vec![];
    for key in keys {
        if a.get(&key) == b.get(&key) {
            continue;
        }
        if key == "env" {
            let empty = Map::new();
            let a = a.get("env").and_then(Value::as_object).unwrap_or(&empty);
            let b = b.get("env").and_then(Value::as_object).unwrap_or(&empty);
            for field in a
                .keys()
                .chain(b.keys())
                .collect::<std::collections::BTreeSet<_>>()
            {
                if a.get(field) != b.get(field) {
                    changes.push(format!("env.{field}"));
                }
            }
        } else {
            changes.push(key);
        }
    }
    Ok(changes)
}

pub(super) fn warnings(
    cli: Cli,
    current: Option<&[u8]>,
) -> Result<Vec<super::deployment::ProviderWarning>> {
    use super::deployment::ProviderWarning;
    let mut warnings = vec![];
    if cli == Cli::Codex {
        let doc = toml(current)?;
        if let Some(features) = doc.get("features") {
            for (key, warning) in [
                (
                    "responses_websockets",
                    ProviderWarning::RemovedResponsesWebsockets,
                ),
                (
                    "responses_websockets_v2",
                    ProviderWarning::RemovedResponsesWebsocketsV2,
                ),
            ] {
                if features.get(key).is_some() {
                    warnings.push(warning);
                }
            }
        }
    }
    Ok(warnings)
}
