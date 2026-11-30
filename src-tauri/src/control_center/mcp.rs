use super::*;
use serde_json::{Map, Value};
use toml_edit::{DocumentMut, Item, Table};

pub(super) enum Document {
    Json(Map<String, Value>),
    Toml(DocumentMut),
}

impl Document {
    pub(super) fn parse(cli: Cli, bytes: Option<&[u8]>) -> Result<Self> {
        let exists = bytes.is_some();
        let bytes = bytes.unwrap_or_default();
        let bytes = bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes);
        if cli == Cli::Codex {
            let doc: DocumentMut = std::str::from_utf8(bytes)
                .map_err(|_| "MCP TOML must be UTF-8")?
                .parse()
                .map_err(|_| "Invalid MCP TOML; repair the config first")?;
            if doc.get("mcp_servers").is_some_and(|s| !s.is_table_like()) {
                return Err("mcp_servers must be a table".into());
            }
            Ok(Self::Toml(doc))
        } else {
            let doc: Map<String, Value> = if !exists {
                Map::new()
            } else {
                serde_json::from_slice(bytes)
                    .map_err(|_| "Invalid MCP JSON; repair the config first")?
            };
            if doc.get("mcpServers").is_some_and(|s| !s.is_object()) {
                return Err("mcpServers must be an object".into());
            }
            Ok(Self::Json(doc))
        }
    }

    pub(super) fn entries(&self) -> Result<BTreeMap<String, Value>> {
        match self {
            Self::Json(doc) => Ok(doc
                .get("mcpServers")
                .and_then(Value::as_object)
                .map(|m| m.iter().map(|(k, v)| (k.clone(), v.clone())).collect())
                .unwrap_or_default()),
            Self::Toml(doc) => doc
                .get("mcp_servers")
                .and_then(Item::as_table_like)
                .map(|t| {
                    t.iter()
                        .map(|(k, v)| Ok((k.to_string(), item_json(v)?)))
                        .collect()
                })
                .unwrap_or_else(|| Ok(BTreeMap::new())),
        }
    }

    pub(super) fn set(&mut self, name: &str, entry: Option<&Value>) -> Result<()> {
        match self {
            Self::Json(doc) => {
                let map = doc
                    .entry("mcpServers")
                    .or_insert_with(|| Value::Object(Map::new()))
                    .as_object_mut()
                    .expect("validated MCP map");
                match entry {
                    Some(v) => {
                        map.insert(name.into(), v.clone());
                    }
                    None => {
                        map.remove(name);
                    }
                }
            }
            Self::Toml(doc) => {
                let table = doc
                    .entry("mcp_servers")
                    .or_insert_with(|| Item::Table(Table::new()))
                    .as_table_like_mut()
                    .expect("validated MCP table");
                match entry {
                    Some(v) => {
                        table.insert(name, json_item(v)?);
                    }
                    None => {
                        table.remove(name);
                    }
                }
            }
        }
        Ok(())
    }

    pub(super) fn bytes(&self) -> Result<Vec<u8>> {
        match self {
            Self::Json(doc) => serde_json::to_vec_pretty(doc).map_err(|e| e.to_string()),
            Self::Toml(doc) => Ok(doc.to_string().into_bytes()),
        }
    }
}

fn item_json(item: &Item) -> Result<Value> {
    if let Some(t) = item.as_table_like() {
        return Ok(Value::Object(
            t.iter()
                .map(|(k, v)| Ok((k.into(), item_json(v)?)))
                .collect::<Result<_>>()?,
        ));
    }
    if let Some(v) = item.as_value() {
        return value_json(v);
    }
    if let Some(tables) = item.as_array_of_tables() {
        return Ok(Value::Array(
            tables
                .iter()
                .map(|t| item_json(&Item::Table(t.clone())))
                .collect::<Result<_>>()?,
        ));
    }
    Err("Unsupported MCP TOML value".into())
}

fn value_json(value: &toml_edit::Value) -> Result<Value> {
    use toml_edit::Value as V;
    Ok(match value {
        V::String(v) => Value::String(v.value().clone()),
        V::Integer(v) => Value::from(*v.value()),
        V::Float(v) => serde_json::Number::from_f64(*v.value())
            .map(Value::Number)
            .ok_or("Non-finite MCP number")?,
        V::Boolean(v) => Value::Bool(*v.value()),
        V::Array(a) => Value::Array(a.iter().map(value_json).collect::<Result<_>>()?),
        V::InlineTable(t) => Value::Object(
            t.iter()
                .map(|(k, v)| Ok((k.into(), value_json(v)?)))
                .collect::<Result<_>>()?,
        ),
        V::Datetime(_) => return Err("MCP datetime fields are not supported".into()),
    })
}

fn json_item(v: &Value) -> Result<Item> {
    if let Value::Object(map) = v {
        let mut table = Table::new();
        for (k, v) in map {
            table.insert(k, json_item(v)?);
        }
        return Ok(Item::Table(table));
    }
    Ok(Item::Value(json_value(v)?))
}

fn json_value(v: &Value) -> Result<toml_edit::Value> {
    Ok(match v {
        Value::String(s) => s.as_str().into(),
        Value::Bool(b) => (*b).into(),
        Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                i.into()
            } else {
                n.as_f64().ok_or("Invalid MCP number")?.into()
            }
        }
        Value::Array(a) => {
            let mut result = toml_edit::Array::new();
            for v in a {
                result.push(json_value(v)?);
            }
            result.into()
        }
        Value::Object(o) => {
            let mut t = toml_edit::InlineTable::new();
            for (k, v) in o {
                t.insert(k, json_value(v)?);
            }
            t.into()
        }
        Value::Null => return Err("MCP null cannot be represented in TOML".into()),
    })
}

pub(super) fn validate_name(name: &str, targets: &[Cli]) -> Result<()> {
    skills::valid_name(name)?;
    if targets.contains(&Cli::Claude) {
        if name.contains('.') {
            return Err(
                "Claude MCP names can only contain letters, numbers, hyphens and underscores"
                    .into(),
            );
        }
        if matches!(name, "workspace" | "computer-use" | "claude-in-chrome") {
            return Err("Claude MCP names workspace, computer-use and claude-in-chrome are reserved; choose another name".into());
        }
    }
    Ok(())
}

pub(super) fn validate(data: &McpData) -> Result<()> {
    let config = &data.config;
    match config.transport {
        McpTransport::Stdio => {
            if config.command.trim().is_empty()
                || config.command.len() > 4096
                || config.command.contains(['\0', '\r', '\n'])
            {
                return Err("Enter a valid MCP executable".into());
            }
            if !config.url.is_empty() || !data.headers.is_empty() || config.oauth {
                return Err("Stdio MCP cannot have HTTP settings".into());
            }
        }
        McpTransport::Http => {
            let url = tauri::Url::parse(&config.url)
                .map_err(|_| "Enter an absolute HTTP or HTTPS MCP URL")?;
            if !matches!(url.scheme(), "http" | "https")
                || url.host_str().is_none()
                || !url.username().is_empty()
                || url.password().is_some()
                || url.fragment().is_some()
            {
                return Err(
                    "MCP URL must use HTTP(S), without embedded credentials or fragment".into(),
                );
            }
            if !config.command.is_empty() || !config.args.is_empty() || !data.env.is_empty() {
                return Err("HTTP MCP cannot have process settings".into());
            }
        }
    }
    if config.args.len() > 128
        || config
            .args
            .iter()
            .any(|a| a.contains('\0') || a.len() > 8192)
    {
        return Err("Invalid MCP argument list".into());
    }
    for (values, header) in [(&data.env, false), (&data.headers, true)] {
        if values.len() > 128 {
            return Err("Too many MCP environment variables or headers".into());
        }
        for (k, v) in values {
            if k.is_empty()
                || k.len() > 256
                || !k
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'_' || (header && b == b'-'))
                || v.len() > 16384
                || v.contains('\0')
                || (header && v.contains(['\r', '\n']))
            {
                return Err("Invalid MCP environment variable or header".into());
            }
        }
    }
    Ok(())
}

pub(super) fn native(data: &McpData, cli: Cli) -> Result<Value> {
    const COMMON: &[&str] = &[
        "command",
        "args",
        "env",
        "url",
        "serverUrl",
        "headers",
        "http_headers",
        "type",
    ];
    if !data.native.contains_key(cli.key()) {
        if data.native.contains_key(Cli::Claude.key()) {
            let variable =
                regex::Regex::new(r"\$\{[^}]+\}").expect("Claude MCP environment variable regex");
            if std::iter::once(data.config.command.as_str())
                .chain(data.config.args.iter().map(String::as_str))
                .chain(std::iter::once(data.config.url.as_str()))
                .chain(data.env.values().map(String::as_str))
                .chain(data.headers.values().map(String::as_str))
                .any(|value| variable.is_match(value))
            {
                return Err(format!(
                    "Claude MCP environment variable expansion cannot be translated to {}; create a separate MCP entry with explicit settings",
                    cli.key()
                ));
            }
        }
        for (source, value) in &data.native {
            let unsupported = value
                .as_object()
                .ok_or("Invalid imported MCP entry")?
                .keys()
                .filter(|key| !COMMON.contains(&key.as_str()))
                .cloned()
                .collect::<Vec<_>>();
            if !unsupported.is_empty() {
                return Err(format!("MCP settings from {source} cannot be translated to {}: {}. Create a separate MCP entry with the required settings",cli.key(),unsupported.join(", ")));
            }
        }
    }
    let mut map = data
        .native
        .get(cli.key())
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();
    for key in COMMON {
        map.remove(*key);
    }
    let c = &data.config;
    match c.transport {
        McpTransport::Stdio => {
            map.insert("command".into(), Value::String(c.command.clone()));
            map.insert(
                "args".into(),
                serde_json::to_value(&c.args).map_err(|e| e.to_string())?,
            );
            if !data.env.is_empty() {
                map.insert(
                    "env".into(),
                    serde_json::to_value(&data.env).map_err(|e| e.to_string())?,
                );
            }
            if cli == Cli::Claude {
                map.insert("type".into(), Value::String("stdio".into()));
            }
        }
        McpTransport::Http => {
            let key = if cli == Cli::Agy { "serverUrl" } else { "url" };
            map.insert(key.into(), Value::String(c.url.clone()));
            if cli == Cli::Claude {
                map.insert("type".into(), Value::String("http".into()));
            }
            if !data.headers.is_empty() {
                let key = if cli == Cli::Codex {
                    "http_headers"
                } else {
                    "headers"
                };
                map.insert(
                    key.into(),
                    serde_json::to_value(&data.headers).map_err(|e| e.to_string())?,
                );
            }
        }
    }
    Ok(Value::Object(map))
}

pub(super) fn import(cli: Cli, value: &Value) -> Result<McpData> {
    let map = value.as_object().ok_or("MCP entry must be an object")?;
    let string = |k: &str| -> Result<String> {
        match map.get(k) {
            None => Ok(String::new()),
            Some(Value::String(s)) => Ok(s.clone()),
            _ => Err(format!("MCP {k} must be a string")),
        }
    };
    let command = string("command")?;
    let url = if map.contains_key("serverUrl") {
        string("serverUrl")?
    } else {
        string("url")?
    };
    let transport = if !command.is_empty() {
        McpTransport::Stdio
    } else {
        McpTransport::Http
    };
    if map.contains_key("httpUrl")
        || map
            .get("type")
            .and_then(Value::as_str)
            .is_some_and(|t| !matches!(t, "stdio" | "http" | "streamable-http"))
    {
        return Err("Only stdio and Streamable HTTP can be shared across these clients".into());
    }
    let mut data = McpData {
        config: McpConfig {
            transport,
            command,
            args: map
                .get("args")
                .map(|v| {
                    serde_json::from_value(v.clone()).map_err(|_| "MCP args must be a string array")
                })
                .transpose()?
                .unwrap_or_default(),
            url,
            oauth: map.contains_key("oauth"),
        },
        env: map
            .get("env")
            .map(|v| serde_json::from_value(v.clone()).map_err(|_| "MCP env must contain strings"))
            .transpose()?
            .unwrap_or_default(),
        headers: map
            .get(if cli == Cli::Codex {
                "http_headers"
            } else {
                "headers"
            })
            .map(|v| {
                serde_json::from_value(v.clone()).map_err(|_| "MCP headers must contain strings")
            })
            .transpose()?
            .unwrap_or_default(),
        native: BTreeMap::new(),
    };
    validate(&data)?;
    data.native.insert(cli.key().into(), value.clone());
    Ok(data)
}
