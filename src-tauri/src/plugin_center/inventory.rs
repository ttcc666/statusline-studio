use super::*;
use serde_json::Value;

pub(super) fn json(text: &str) -> Result<Value> {
    // Claude marketplace operations document a JSON result as the last stdout line.
    let text = text.trim_start_matches('\u{feff}').trim();
    serde_json::from_str(text)
        .or_else(|_| serde_json::from_str(text.lines().last().unwrap_or("")))
        .map_err(|_| "CLI returned invalid JSON; check the client version".into())
}

pub(super) fn plugins(cli: Cli, text: &str) -> Result<Vec<NativePlugin>> {
    let value = json(text)?;
    if value
        .get("errors")
        .and_then(Value::as_array)
        .is_some_and(|errors| !errors.is_empty())
    {
        return Err(format!(
            "Native plugin inventory reported errors: {}",
            value["errors"]
        ));
    }
    let groups = if cli == Cli::Agy {
        vec![(
            value.as_array().ok_or("Expected an agy plugin array")?,
            true,
        )]
    } else {
        vec![
            (
                value
                    .get("installed")
                    .and_then(Value::as_array)
                    .ok_or("Plugin JSON is missing installed[]")?,
                true,
            ),
            (
                value
                    .get("available")
                    .and_then(Value::as_array)
                    .ok_or("Plugin JSON is missing available[]")?,
                false,
            ),
        ]
    };
    let mut plugins = Vec::new();
    for (rows, installed) in groups {
        for row in rows {
            let raw_id = if cli == Cli::Agy {
                row.get("name")
            } else {
                row.get("pluginId").or_else(|| row.get("id"))
            };
            let id = raw_id
                .and_then(Value::as_str)
                .filter(|id| !id.is_empty())
                .ok_or("Plugin item has no identifier")?
                .to_owned();
            let name =
                string(row, "name").unwrap_or_else(|| id.split('@').next().unwrap_or(&id).into());
            let marketplace = string(row, "marketplaceName").or_else(|| {
                id.split_once('@')
                    .map(|(_, marketplace)| marketplace.into())
            });
            let mut components = Vec::new();
            for key in [
                "skills",
                "agents",
                "hooks",
                "commands",
                "rules",
                "scripts",
                "mcpServers",
                "lspServers",
                "components",
            ] {
                if let Some(items) = row.get(key) {
                    match items {
                        Value::Array(items) => {
                            for item in items {
                                components.push(format!("{key}: {}", display(item)));
                            }
                        }
                        Value::Object(items) => {
                            for name in items.keys() {
                                components.push(format!("{key}: {name}"));
                            }
                        }
                        Value::Bool(true) => components.push(key.into()),
                        _ => {}
                    }
                }
            }
            plugins.push(NativePlugin {
                id,
                name,
                marketplace,
                version: string(row, "version"),
                source: row.get("source").map(display),
                scope: if cli == Cli::Agy {
                    Some("user".into())
                } else {
                    string(row, "scope")
                },
                installed,
                enabled: row
                    .get("enabled")
                    .map(|value| value.as_bool().ok_or("Plugin enabled must be boolean"))
                    .transpose()?,
                components,
                metadata: serde_json::to_string_pretty(row).map_err(|e| e.to_string())?,
            });
        }
    }
    // Some clients also include installed plugins in available[]. Preserve scope identities.
    let installed_ids: std::collections::HashSet<String> = plugins
        .iter()
        .filter(|p| p.installed)
        .map(|p| p.id.clone())
        .collect();
    plugins.retain(|p| p.installed || !installed_ids.contains(&p.id));
    Ok(plugins)
}

pub(super) fn marketplaces(text: &str) -> Result<Vec<NativeMarketplace>> {
    let value = json(text)?;
    let rows = value
        .as_array()
        .or_else(|| value.get("marketplaces").and_then(Value::as_array))
        .ok_or("Expected marketplace JSON array or marketplaces[]")?;
    rows.iter()
        .map(|row| {
            Ok(NativeMarketplace {
                name: string(row, "name").ok_or("Marketplace has no name")?,
                source: row
                    .get("marketplaceSource")
                    .and_then(|source| source.get("source"))
                    .or_else(|| row.get("repo"))
                    .or_else(|| row.get("url"))
                    .or_else(|| row.get("path"))
                    .or_else(|| row.get("root"))
                    .or_else(|| row.get("source"))
                    .map(display)
                    .ok_or("Marketplace has no source")?,
                metadata: serde_json::to_string_pretty(row).map_err(|e| e.to_string())?,
            })
        })
        .collect()
}

pub(super) fn approval(text: &str) -> Result<Option<(String, String)>> {
    let value = json(text)?;
    let Some(command) = value.get("shownCommand") else {
        return Ok(None);
    };
    if command.is_null() {
        return Ok(None);
    }
    let hash = command
        .get("sha256")
        .and_then(Value::as_str)
        .ok_or("Claude command approval has no hash")?;
    let text = command
        .get("command")
        .ok_or("Claude command approval has no command")?;
    if hash.len() != 64 || !hash.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err("Invalid Claude command approval hash".into());
    }
    Ok(Some((display(text), hash.into())))
}

fn string(value: &Value, key: &str) -> Option<String> {
    value.get(key).and_then(Value::as_str).map(str::to_owned)
}

fn display(value: &Value) -> String {
    match value {
        Value::String(text) => text.clone(),
        _ => value.to_string(),
    }
}
