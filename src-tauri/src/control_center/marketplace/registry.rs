use super::{
    network::{url, Http},
    *,
};
use serde_json::Value;

#[derive(Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Input {
    #[serde(default)]
    name: String,
    #[serde(default)]
    value_hint: String,
    #[serde(rename = "type", default)]
    kind: String,
    value: Option<String>,
    #[serde(default)]
    default: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    is_required: bool,
    #[serde(default)]
    is_secret: bool,
    #[serde(default)]
    is_repeated: bool,
    #[serde(default)]
    format: String,
    #[serde(default)]
    choices: Vec<String>,
    #[serde(default)]
    variables: BTreeMap<String, Input>,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Remote {
    #[serde(rename = "type")]
    kind: String,
    #[serde(default)]
    url: String,
    #[serde(default)]
    headers: Vec<Input>,
    #[serde(default)]
    variables: BTreeMap<String, Input>,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Package {
    registry_type: String,
    identifier: String,
    #[serde(default)]
    version: String,
    #[serde(default)]
    registry_base_url: String,
    #[serde(default)]
    runtime_hint: String,
    #[serde(default)]
    file_sha256: String,
    transport: Remote,
    #[serde(default)]
    runtime_arguments: Vec<Input>,
    #[serde(default)]
    package_arguments: Vec<Input>,
    #[serde(default)]
    environment_variables: Vec<Input>,
}

#[derive(Deserialize)]
struct Server {
    name: String,
    version: String,
    description: String,
    #[serde(default)]
    title: String,
    #[serde(default)]
    packages: Vec<Package>,
    #[serde(default)]
    remotes: Vec<Remote>,
}

#[derive(Deserialize)]
struct Response {
    server: Server,
    #[serde(rename = "_meta")]
    meta: Value,
}

fn active(response: &Response) -> bool {
    response.meta["io.modelcontextprotocol.registry/official"]["status"] == "active"
}

fn entry(server: &Server) -> Result<MarketEntry> {
    Ok(MarketEntry {
        id: format!("registry:{}", server.name),
        name: if server.title.is_empty() {
            server.name.clone()
        } else {
            server.title.clone()
        },
        description: server.description.clone(),
        version: server.version.clone(),
        installs: None,
        url: url(
            "https://registry.modelcontextprotocol.io",
            &["v0.1", "servers", &server.name, "versions", &server.version],
        )?
        .into(),
        reference: Some(MarketReference::Registry {
            name: server.name.clone(),
            version: server.version.clone(),
        }),
        problem: None,
    })
}

pub(super) async fn search(
    http: &mut Http,
    query: &str,
    cursor: Option<&str>,
) -> Result<MarketPage> {
    if query.len() > 200 || cursor.is_some_and(|c| c.len() > 2048) {
        return Err("Search query or cursor is too long".into());
    }
    let mut endpoint = url(
        "https://registry.modelcontextprotocol.io",
        &["v0.1", "servers"],
    )?;
    endpoint
        .query_pairs_mut()
        .append_pair("search", query.trim())
        .append_pair("version", "latest")
        .append_pair("limit", "30");
    if let Some(cursor) = cursor {
        endpoint.query_pairs_mut().append_pair("cursor", cursor);
    }
    #[derive(Deserialize)]
    struct Page {
        servers: Vec<Response>,
        metadata: Meta,
    }
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Meta {
        next_cursor: Option<String>,
    }
    let response: Page = http.json(endpoint).await?;
    let entries = response
        .servers
        .iter()
        .filter(|r| active(r))
        .map(|r| entry(&r.server))
        .collect::<Result<_>>()?;
    Ok(MarketPage {
        entries,
        next_cursor: response.metadata.next_cursor.filter(|s| !s.is_empty()),
    })
}

async fn get(http: &mut Http, name: &str, version: &str) -> Result<Server> {
    if name.len() > 300 || version.is_empty() || version.len() > 100 || version == "latest" {
        return Err("Choose a specific server version".into());
    }
    let response: Response = http
        .json(url(
            "https://registry.modelcontextprotocol.io",
            &["v0.1", "servers", name, "versions", version],
        )?)
        .await?;
    if !active(&response) || response.server.name != name || response.server.version != version {
        return Err("Server is no longer active or its identity changed".into());
    }
    Ok(response.server)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn fixture() -> Server {
        serde_json::from_value(json!({"name":"org.test/example","description":"Example","version":"1.2.3",
            "packages":[
                {"registryType":"npm","identifier":"@test/example","version":"1.2.3","transport":{"type":"stdio"},
                 "packageArguments":[{"type":"named","name":"--mode","value":"fast"},{"type":"positional","valueHint":"directory","isRequired":true}],
                 "environmentVariables":[{"name":"TOKEN","isSecret":true,"isRequired":true}]},
                {"registryType":"pypi","identifier":"example-mcp","version":"2.0.1","transport":{"type":"stdio"}}
            ],
            "remotes":[{"type":"streamable-http","url":"https://example.com/mcp","headers":[{"name":"Authorization","value":"Bearer {token}","variables":{"token":{"isSecret":true,"isRequired":true}}}]}]
        })).unwrap()
    }

    #[test]
    fn builds_fixed_packages_and_http_templates() {
        let server = fixture();
        let values = BTreeMap::from([
            ("arg.1".into(), "C:/my folder".into()),
            ("env.0".into(), "test-secret".into()),
        ]);
        let (npm, fields) = build(&server, "package:0", &values, false).unwrap();
        assert_eq!(npm.config.command, "npx");
        assert_eq!(
            npm.config.args,
            [
                "-y",
                "@test/example@1.2.3",
                "--mode",
                "fast",
                "C:/my folder"
            ]
        );
        assert_eq!(npm.env["TOKEN"], "test-secret");
        assert!(fields
            .iter()
            .any(|f| f.key == "env.0" && f.secret && f.required && f.default_value.is_empty()));
        let (pypi, _) = build(&server, "package:1", &BTreeMap::new(), false).unwrap();
        assert_eq!(pypi.config.command, "uvx");
        assert_eq!(pypi.config.args, ["example-mcp==2.0.1"]);
        let (remote, _) = build(
            &server,
            "remote:0",
            &BTreeMap::from([("header.0.token".into(), "test-secret".into())]),
            false,
        )
        .unwrap();
        assert_eq!(remote.config.url, "https://example.com/mcp");
        assert_eq!(remote.headers["Authorization"], "Bearer test-secret");
        assert!(!remote.config.oauth);
    }

    #[test]
    fn rejects_unsupported_or_incomplete_installation() {
        let mut server = fixture();
        assert!(build(&server, "package:0", &BTreeMap::new(), false)
            .err()
            .unwrap()
            .contains("Required"));
        server.packages[1].runtime_arguments = vec![Input::default()];
        assert!(build(&server, "package:1", &BTreeMap::new(), true)
            .err()
            .unwrap()
            .contains("runtime"));
        server.packages[1].runtime_arguments.clear();
        server.packages[1].version = "latest".into();
        assert!(build(&server, "package:1", &BTreeMap::new(), true).is_err());
        server.remotes[0].url = "https://server.smithery.ai/old/mcp".into();
        assert!(build(&server, "remote:0", &BTreeMap::new(), true)
            .err()
            .unwrap()
            .contains("discontinued"));
        server.remotes[0].url = "https://example.com/mcp".into();
        server.remotes[0].kind = "sse".into();
        assert!(build(&server, "remote:0", &BTreeMap::new(), true)
            .err()
            .unwrap()
            .contains("Streamable"));
    }

    #[test]
    fn validates_required_choices_and_formats() {
        let mut input = Input {
            is_required: true,
            format: "boolean".into(),
            ..Input::default()
        };
        assert!(input_value(&input, "field", &BTreeMap::new(), false).is_err());
        assert!(input_value(
            &input,
            "field",
            &BTreeMap::from([("field".into(), "yes".into())]),
            false
        )
        .is_err());
        assert_eq!(
            input_value(
                &input,
                "field",
                &BTreeMap::from([("field".into(), "false".into())]),
                false
            )
            .unwrap(),
            "false"
        );
        input.format = "number".into();
        assert!(input_value(
            &input,
            "field",
            &BTreeMap::from([("field".into(), "NaN".into())]),
            false
        )
        .is_err());
        input.format = "string".into();
        input.choices = vec!["allowed".into()];
        assert!(input_value(
            &input,
            "field",
            &BTreeMap::from([("field".into(), "unknown".into())]),
            false
        )
        .is_err());
        assert_eq!(
            input_value(
                &input,
                "field",
                &BTreeMap::from([("field".into(), "allowed".into())]),
                false
            )
            .unwrap(),
            "allowed"
        );
    }

    #[test]
    fn handles_optional_and_required_templates_without_incomplete_credentials() {
        let mut server = fixture();
        server.remotes[0].headers[0]
            .variables
            .get_mut("token")
            .unwrap()
            .is_required = false;
        let (config, _) = build(&server, "remote:0", &BTreeMap::new(), false).unwrap();
        assert!(config.headers.is_empty());
        server.remotes[0].headers[0].is_required = true;
        let (_, fields) = build(&server, "remote:0", &BTreeMap::new(), true).unwrap();
        assert!(fields[0].required);
        assert!(build(&server, "remote:0", &BTreeMap::new(), false).is_err());
        server.remotes[0].headers[0].variables.clear();
        assert!(build(&server, "remote:0", &BTreeMap::new(), true)
            .err()
            .unwrap()
            .contains("Undeclared"));
    }

    #[test]
    fn previews_host_variables_and_requires_them_on_install() {
        let mut server = fixture();
        server.remotes[0].headers.clear();
        server.remotes[0].url = "https://{host}/mcp".into();
        server.remotes[0]
            .variables
            .insert("host".into(), Input::default());
        let (preview, fields) = build(&server, "remote:0", &BTreeMap::new(), true).unwrap();
        assert_eq!(preview.config.url, "https://{host}/mcp");
        assert!(fields[0].required);
        assert!(build(&server, "remote:0", &BTreeMap::new(), false).is_err());
        let values = BTreeMap::from([("url.host".into(), "example.com".into())]);
        let (config, _) = build(&server, "remote:0", &values, false).unwrap();
        assert_eq!(config.config.url, "https://example.com/mcp");
    }
}

fn fields(
    input: &Input,
    key: &str,
    label: &str,
    output: &mut Vec<MarketField>,
    secret_allowed: bool,
) -> Result<()> {
    if !matches!(
        input.format.as_str(),
        "" | "string" | "number" | "boolean" | "filepath"
    ) {
        return Err("Unknown parameter format requires manual configuration".into());
    }
    if input.is_repeated {
        return Err("Repeated arguments require manual configuration".into());
    }
    if input.is_secret && !secret_allowed {
        return Err("Secrets in command arguments or URLs require manual configuration".into());
    }
    let template = input.value.as_deref().unwrap_or(&input.default);
    let placeholders =
        regex::Regex::new(r"\{([a-zA-Z_][a-zA-Z0-9_.-]*)\}").expect("template regex");
    if placeholders
        .captures_iter(template)
        .any(|capture| !input.variables.contains_key(&capture[1]))
    {
        return Err("Undeclared template variable requires manual configuration".into());
    }
    if input.value.is_none() {
        output.push(MarketField {
            key: key.into(),
            label: label.into(),
            description: input.description.clone(),
            required: input.is_required,
            secret: input.is_secret,
            default_value: if input.is_secret {
                String::new()
            } else {
                input.default.clone()
            },
            choices: input.choices.clone(),
        });
    }
    for (name, variable) in &input.variables {
        if name.is_empty()
            || name.contains(['{', '}'])
            || !variable.variables.is_empty()
            || input.value.is_none()
            || !template.contains(&format!("{{{name}}}"))
        {
            return Err("Unsupported nested variable template".into());
        }
        let variable = Input {
            is_required: input.is_required || variable.is_required,
            ..variable.clone()
        };
        fields(
            &variable,
            &format!("{key}.{name}"),
            &format!("{label}: {name}"),
            output,
            secret_allowed,
        )?;
    }
    Ok(())
}

fn input_value(
    input: &Input,
    key: &str,
    values: &BTreeMap<String, String>,
    preview: bool,
) -> Result<String> {
    let mut value = input.value.clone().unwrap_or_else(|| {
        values
            .get(key)
            .cloned()
            .unwrap_or_else(|| input.default.clone())
    });
    if value.len() > 8192 || value.contains('\0') {
        return Err(format!("Invalid value for {key}"));
    }
    if !preview && input.is_required && value.is_empty() {
        return Err(format!("Required parameter: {key}"));
    }
    let mut omit = false;
    for (name, variable) in &input.variables {
        let mut replacement = input_value(variable, &format!("{key}.{name}"), values, preview)?;
        if replacement.is_empty() {
            if preview {
                replacement = "example".into();
            } else if variable.is_required || input.is_required {
                return Err(format!("Template variable is required: {name}"));
            } else {
                // An absent optional credential omits its entire template, not just the token.
                omit = true;
            }
        }
        value = value.replace(&format!("{{{name}}}"), &replacement);
    }
    if omit {
        return Ok(String::new());
    }
    if !preview && !value.is_empty() {
        if !input.choices.is_empty() && !input.choices.contains(&value) {
            return Err(format!("Choose a listed value for {key}"));
        }
        match input.format.as_str() {
            "number" if value.parse::<f64>().ok().is_none_or(|n| !n.is_finite()) => {
                return Err(format!("Expected a number for {key}"))
            }
            "boolean" if value != "true" && value != "false" => {
                return Err(format!("Expected true or false for {key}"))
            }
            _ => {}
        }
    }
    Ok(value)
}

fn parameters(
    inputs: &[Input],
    prefix: &str,
    output: &mut Vec<MarketField>,
    secret_allowed: bool,
) -> Result<()> {
    for (index, input) in inputs.iter().enumerate() {
        fields(
            input,
            &format!("{prefix}.{index}"),
            if input.name.is_empty() {
                &input.value_hint
            } else {
                &input.name
            },
            output,
            secret_allowed,
        )?;
    }
    Ok(())
}

fn map_values(
    inputs: &[Input],
    prefix: &str,
    values: &BTreeMap<String, String>,
    preview: bool,
) -> Result<BTreeMap<String, String>> {
    let mut result = BTreeMap::new();
    for (index, input) in inputs.iter().enumerate() {
        let value = input_value(input, &format!("{prefix}.{index}"), values, preview)?;
        if input.name.is_empty() || result.contains_key(&input.name) {
            return Err("Invalid or duplicate parameter name".into());
        }
        if !value.is_empty() || input.value.as_deref() == Some("") {
            result.insert(input.name.clone(), value);
        }
    }
    Ok(result)
}

fn build(
    server: &Server,
    choice: &str,
    values: &BTreeMap<String, String>,
    preview: bool,
) -> Result<(McpData, Vec<MarketField>)> {
    let (kind, index) = choice
        .split_once(':')
        .ok_or("Choose an installation method")?;
    let index: usize = index.parse().map_err(|_| "Invalid installation method")?;
    let mut fields_out = vec![];
    let mut data = McpData {
        config: McpConfig {
            transport: McpTransport::Http,
            command: String::new(),
            args: vec![],
            url: String::new(),
            oauth: false,
        },
        env: BTreeMap::new(),
        headers: BTreeMap::new(),
        native: BTreeMap::new(),
    };
    if kind == "remote" {
        let remote = server
            .remotes
            .get(index)
            .ok_or("Installation method disappeared")?;
        if remote.kind != "streamable-http" {
            return Err("Only Streamable HTTP is supported".into());
        }
        let address = Input {
            value: Some(remote.url.clone()),
            variables: remote.variables.clone(),
            is_required: true,
            ..Input::default()
        };
        fields(&address, "url", "URL", &mut fields_out, false)?;
        parameters(&remote.headers, "header", &mut fields_out, true)?;
        data.config.url = input_value(&address, "url", values, preview)?;
        let endpoint =
            reqwest::Url::parse(&data.config.url).map_err(|_| "Invalid remote MCP URL")?;
        if !matches!(endpoint.scheme(), "http" | "https")
            || !endpoint.username().is_empty()
            || endpoint.password().is_some()
        {
            return Err("Invalid remote MCP URL".into());
        }
        if endpoint.host_str().is_some_and(|h| {
            h == "server.smithery.ai" || h == "run.tools" || h.ends_with(".run.tools")
        }) {
            return Err(
                "This Smithery proxy was discontinued; use the publisher's direct MCP URL".into(),
            );
        }
        if preview {
            data.config.url = remote.url.clone();
        }
        data.headers = map_values(&remote.headers, "header", values, preview)?;
    } else if kind == "package" {
        let package = server
            .packages
            .get(index)
            .ok_or("Installation method disappeared")?;
        if package.transport.kind != "stdio" {
            return Err("Only stdio packages are supported".into());
        }
        if !package.file_sha256.is_empty() {
            return Err(
                "This package requires file hash verification; use its publisher's installer"
                    .into(),
            );
        }
        let (command, base, separator) = match package.registry_type.as_str() {
            "npm" => ("npx", "https://registry.npmjs.org", "@"),
            "pypi" => ("uvx", "https://pypi.org", "=="),
            _ => return Err("This package type requires manual installation".into()),
        };
        if (!package.runtime_hint.is_empty() && package.runtime_hint != command)
            || !package.runtime_arguments.is_empty()
        {
            return Err("Custom runtime arguments require manual configuration".into());
        }
        if !package.registry_base_url.is_empty()
            && package.registry_base_url.trim_end_matches('/') != base
        {
            return Err("Custom package registries require manual configuration".into());
        }
        let name_ok = if command == "npx" {
            regex::Regex::new(r"^(?:@[a-zA-Z0-9._-]+/)?[a-zA-Z0-9][a-zA-Z0-9._-]*$")
                .expect("package regex")
                .is_match(&package.identifier)
        } else {
            regex::Regex::new(r"^[a-zA-Z0-9][a-zA-Z0-9._-]*$")
                .expect("package regex")
                .is_match(&package.identifier)
        };
        if !name_ok
            || package.version.is_empty()
            || !package
                .version
                .bytes()
                .next()
                .is_some_and(|c| c.is_ascii_digit())
            || !package
                .version
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"._+-!".contains(&c))
        {
            return Err("A valid package name and fixed version are required".into());
        }
        parameters(&package.environment_variables, "env", &mut fields_out, true)?;
        parameters(&package.package_arguments, "arg", &mut fields_out, false)?;
        data.config.transport = McpTransport::Stdio;
        data.config.command = command.into();
        if command == "npx" {
            data.config.args.push("-y".into());
        }
        data.config.args.push(format!(
            "{}{separator}{}",
            package.identifier, package.version
        ));
        for (index, input) in package.package_arguments.iter().enumerate() {
            let value = input_value(input, &format!("arg.{index}"), values, preview)?;
            if !matches!(input.kind.as_str(), "named" | "positional") {
                return Err("Unknown package argument type".into());
            }
            if value.is_empty() && input.value.as_deref() != Some("") && !input.is_required {
                continue;
            }
            if input.kind == "named" {
                if !input.name.starts_with('-') || input.name.chars().any(char::is_whitespace) {
                    return Err("Invalid argument flag".into());
                }
                data.config.args.push(input.name.clone());
            }
            if !value.is_empty()
                || (input.kind == "positional" && input.value.as_deref() == Some(""))
            {
                data.config.args.push(value);
            }
        }
        data.env = map_values(&package.environment_variables, "env", values, preview)?;
    } else {
        return Err("Unknown installation method".into());
    }
    if fields_out.len() > 64 {
        return Err("Too many installation parameters".into());
    }
    if values
        .keys()
        .any(|key| !fields_out.iter().any(|field| &field.key == key))
    {
        return Err("Unexpected installation parameter; reload the details".into());
    }
    if !preview {
        mcp::validate(&data)?;
    }
    Ok((data, fields_out))
}

pub(super) async fn detail(http: &mut Http, name: &str, version: &str) -> Result<MarketDetail> {
    let server = get(http, name, version).await?;
    let mut choices = vec![];
    let options = server
        .remotes
        .iter()
        .enumerate()
        .map(|(i, r)| (format!("remote:{i}"), format!("{} · {}", r.kind, r.url)))
        .chain(server.packages.iter().enumerate().map(|(i, p)| {
            (
                format!("package:{i}"),
                format!("{} · {} {}", p.registry_type, p.identifier, p.version),
            )
        }));
    for (id, label) in options {
        let (config, fields, problem) = match build(&server, &id, &BTreeMap::new(), true) {
            Ok((data, fields)) => (Some(data.config), fields, None),
            Err(error) => (None, vec![], Some(error)),
        };
        choices.push(MarketChoice {
            id,
            label,
            config,
            fields,
            problem,
        });
    }
    Ok(MarketDetail {
        entry: entry(&server)?,
        choices,
        candidates: vec![],
        skill: None,
    })
}

pub(super) async fn prepare(
    http: &mut Http,
    name: &str,
    version: &str,
    request: &MarketInstall,
) -> Result<PreparedInstall> {
    let server = get(http, name, version).await?;
    let (mut data, _) = build(&server, &request.choice, &request.values, false)?;
    data.config.oauth = request.oauth;
    mcp::validate(&data)?;
    let entry = entry(&server)?;
    Ok(PreparedInstall {
        origin: ResourceOrigin {
            id: entry.id,
            discovery_id: request.discovery_id.clone(),
            url: entry.url,
            version: entry.version,
        },
        payload: Payload::Mcp { data },
        staging: None,
    })
}
