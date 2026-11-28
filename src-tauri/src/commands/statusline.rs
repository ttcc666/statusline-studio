//! Read, preview, apply, and restore user-level CLI statusline settings.

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value as Json};
use specta::Type;
#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::{
    fs,
    io::{self, Write},
    path::{Path, PathBuf},
    process::Command,
    sync::Mutex,
};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;
use tempfile::{Builder, NamedTempFile};
use toml_edit::{value, Array, DocumentMut, InlineTable, Item, TableLike};

type Result<T> = std::result::Result<T, String>;
const SERVER: &str = "statusline_studio";
const PYTHON_SCRIPT: &str = "statusline_studio_mcp.py";
const POWERSHELL_SCRIPT: &str = "statusline-studio.ps1";
const CMD_SCRIPT: &str = "statusline-studio.cmd";
const TITLE_SCRIPT: &str = "statusline-studio-title.ps1";
const TITLE_WRAPPER: &str = "statusline-studio-title.cmd";
const CLAUDE_TITLE: &str = "CLAUDE_CODE_DISABLE_TERMINAL_TITLE";
const WRAPPER: &str = "@echo off\r\nif exist \"%ProgramFiles%\\PowerShell\\7\\pwsh.exe\" (\r\n  \"%ProgramFiles%\\PowerShell\\7\\pwsh.exe\" -NoProfile -ExecutionPolicy Bypass -File \"%~dp0statusline-studio.ps1\"\r\n) else (\r\n  \"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe\" -NoProfile -ExecutionPolicy Bypass -File \"%~dp0statusline-studio.ps1\"\r\n)\r\n";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum Cli {
    Agy,
    Claude,
    Codex,
}

impl Cli {
    pub(super) fn key(self) -> &'static str {
        match self {
            Self::Agy => "agy",
            Self::Claude => "claude",
            Self::Codex => "codex",
        }
    }

    pub(super) fn config(self, home: &Path) -> PathBuf {
        let (override_var, directory, filename) = match self {
            Self::Agy => (None, ".gemini/antigravity-cli", "settings.json"),
            Self::Claude => (Some("CLAUDE_CONFIG_DIR"), ".claude", "settings.json"),
            Self::Codex => (Some("CODEX_HOME"), ".codex", "config.toml"),
        };
        override_var
            .and_then(std::env::var_os)
            .filter(|path| !path.is_empty())
            .map_or_else(|| home.join(directory), PathBuf::from)
            .join(filename)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
    Shell,
    Native,
    Mcp,
    TitleOnly,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum AgyTitleMode {
    Native,
    Osc,
    Paused,
    Unmanaged,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum ClaudeTitleMode {
    Native,
    Osc,
    Disabled,
    Unmanaged,
}

#[derive(Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DeployRequest {
    cli: Cli,
    mode: Mode,
    script: Option<String>,
    title_script: Option<String>,
    agy_title_mode: Option<AgyTitleMode>,
    claude_title_mode: Option<ClaudeTitleMode>,
    terminal_title_from_rename: Option<bool>,
    terminal_progress_bar_enabled: Option<bool>,
    status_fields: Vec<String>,
    use_colors: bool,
    title_fields: Option<Vec<String>>,
    osc_title: bool,
    padding: u8,
    refresh_interval: u32,
    hide_vim_indicator: bool,
    agy_enabled: Option<bool>,
    agy_stack: Option<bool>,
    agy_padding: Option<u8>,
}

#[derive(Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CliStatus {
    config_path: String,
    mode: Option<Mode>,
    provider: Option<String>,
    config_error: Option<String>,
    draft: Option<String>,
    backup_path: Option<String>,
}

#[derive(Serialize, Type)]
pub struct Change {
    path: String,
    key: String,
    before: Option<String>,
    after: Option<String>,
}

#[derive(Serialize, Type)]
pub struct DeploymentPlan {
    id: u32,
    changes: Vec<Change>,
}

#[derive(Serialize, Deserialize)]
enum OriginalValue {
    Absent,
    Present(Json),
}

#[derive(Serialize, Deserialize)]
struct FileChange {
    path: PathBuf,
    before: Option<Vec<u8>>,
    after: Vec<u8>,
}

#[derive(Serialize, Deserialize)]
struct Backup {
    previous: Option<String>,
    files: Vec<FileChange>,
    original_title: Option<OriginalValue>,
    #[serde(default)]
    managed_claude_title: Option<Json>,
    #[serde(default)]
    original_agy_title: Option<OriginalValue>,
    #[serde(default)]
    managed_agy_title: Option<Json>,
}

struct Prepared {
    id: u32,
    cli: Cli,
    backup: Backup,
}

#[derive(Default)]
pub struct DeploymentState(Mutex<(u32, Option<Prepared>)>);

fn io_at<T>(path: &Path, result: io::Result<T>) -> Result<T> {
    result.map_err(|error| format!("{}: {error}", path.display()))
}

pub(super) fn read_file(path: &Path) -> Result<Option<Vec<u8>>> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.is_file() && !metadata.file_type().is_symlink() => {
            io_at(path, fs::read(path)).map(Some)
        }
        Ok(_) => Err(format!("Expected a regular file: {}", path.display())),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => io_at(path, Err(error)),
    }
}

fn read_json<T: serde::de::DeserializeOwned>(path: &Path) -> Result<Option<T>> {
    read_file(path)?
        .map(|bytes| {
            serde_json::from_slice(bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(&bytes))
                .map_err(|error| format!("{}: {error}", path.display()))
        })
        .transpose()
}

pub(super) fn atomic_write(path: &Path, bytes: &[u8]) -> Result<()> {
    let parent = path.parent().expect("application paths have a parent");
    io_at(parent, fs::create_dir_all(parent))?;
    let mut staged = io_at(parent, NamedTempFile::new_in(parent))?;
    if let Ok(metadata) = fs::metadata(path) {
        io_at(
            path,
            staged.as_file().set_permissions(metadata.permissions()),
        )?;
    }
    io_at(path, staged.write_all(bytes))?;
    io_at(path, staged.as_file().sync_all())?;
    io_at(path, staged.persist(path).map_err(|error| error.error))?;
    Ok(())
}

fn write_json(path: &Path, data: &impl Serialize) -> Result<()> {
    let bytes = serde_json::to_vec(data).map_err(|error| error.to_string())?;
    atomic_write(path, &bytes)
}

pub(super) fn locations(app: &AppHandle, cli: Cli) -> Result<(PathBuf, PathBuf)> {
    let dirs = app.path();
    let home = dirs.home_dir().map_err(|error| error.to_string())?;
    let data = dirs
        .app_local_data_dir()
        .map_err(|error| error.to_string())?;
    let config = cli.config(&home);
    if !config.is_absolute() {
        return Err(format!(
            "CLI configuration path must be absolute: {}",
            config.display()
        ));
    }
    Ok((config, data.join("statusline").join(cli.key())))
}

fn backups(data: &Path, config: &Path) -> PathBuf {
    // Use a stable digest instead of a path component that can exceed Windows path limits.
    let hash = config
        .to_string_lossy()
        .bytes()
        .fold(0xcbf29ce484222325u64, |hash, byte| {
            (hash ^ u64::from(byte)).wrapping_mul(0x100000001b3)
        });
    data.join("targets").join(format!("{hash:016x}"))
}

fn latest(data: &Path) -> Result<Option<String>> {
    let entry = read_json::<Option<String>>(&data.join("latest.json"))?.flatten();
    if entry.as_ref().is_some_and(|id| {
        !id.starts_with("backup-") || !id.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '-')
    }) {
        return Err("Invalid statusline backup identifier".into());
    }
    Ok(entry)
}

fn backup_path(data: &Path, id: &str) -> PathBuf {
    data.join(id).join("backup.json")
}

fn load_backup(data: &Path, id: &str) -> Result<Backup> {
    let path = backup_path(data, id);
    read_json(&path)?.ok_or_else(|| format!("Backup is missing: {}", path.display()))
}

fn parse_toml(path: &Path, bytes: Option<&[u8]>) -> Result<DocumentMut> {
    let input = bytes.unwrap_or_default();
    let text = std::str::from_utf8(input.strip_prefix(b"\xef\xbb\xbf").unwrap_or(input))
        .map_err(|error| format!("{}: {error}", path.display()))?;
    text.parse().map_err(|error: toml_edit::TomlError| {
        let span = error.span().unwrap_or_default();
        format!("{}: invalid TOML at byte {}", path.display(), span.start)
    })
}

fn parse_settings(path: &Path, bytes: Option<&[u8]>) -> Result<Map<String, Json>> {
    let Some(bytes) = bytes else {
        return Ok(Map::new());
    };
    serde_json::from_slice(bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes)).map_err(|error| {
        format!(
            "{}: invalid JSON at {}:{}",
            path.display(),
            error.line(),
            error.column()
        )
    })
}

fn statusline_paths(config: &Path) -> [PathBuf; 6] {
    [
        config.to_path_buf(),
        config.with_file_name(POWERSHELL_SCRIPT),
        config.with_file_name(CMD_SCRIPT),
        config.with_file_name(PYTHON_SCRIPT),
        config.with_file_name(TITLE_SCRIPT),
        config.with_file_name(TITLE_WRAPPER),
    ]
}

fn normalized_destination(path: &Path) -> Result<PathBuf> {
    match fs::canonicalize(path) {
        Ok(resolved) => Ok(resolved),
        Err(error) if error.kind() == io::ErrorKind::NotFound => {
            // A new export path can still be a CLI's configuration path.
            let parent = path.parent().ok_or("The destination has no directory")?;
            let name = path.file_name().ok_or("The destination has no filename")?;
            match fs::canonicalize(parent) {
                Ok(resolved) => Ok(resolved.join(name)),
                Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(path.to_path_buf()),
                Err(error) => io_at(parent, Err(error)),
            }
        }
        Err(error) => io_at(path, Err(error)),
    }
}

fn statusline_provider(doc: &DocumentMut) -> Option<&str> {
    doc.get("tui")?
        .get("status_line_provider")?
        .get("server")?
        .as_str()
}

#[tauri::command]
#[specta::specta]
pub fn read_statusline(app: AppHandle, cli: Cli) -> Result<CliStatus> {
    let (config, data) = locations(&app, cli)?;
    let detect = || -> Result<_> {
        let bytes = read_file(&config)?;
        if cli == Cli::Codex {
            let doc = parse_toml(&config, bytes.as_deref())?;
            let provider = statusline_provider(&doc).map(str::to_owned);
            let mode = if provider.is_some() {
                Some(Mode::Mcp)
            } else if doc
                .get("tui")
                .and_then(|tui| tui.get("status_line"))
                .is_some()
            {
                Some(Mode::Native)
            } else {
                None
            };
            Ok((mode, provider))
        } else {
            let settings = parse_settings(&config, bytes.as_deref())?;
            Ok((
                settings.contains_key("statusLine").then_some(Mode::Shell),
                None,
            ))
        }
    };
    let (mode, provider, config_error) = match detect() {
        Ok((mode, provider)) => (mode, provider, None),
        Err(error) => (None, None, Some(error)),
    };
    let backup_dir = backups(&data, &config);
    Ok(CliStatus {
        config_path: config.display().to_string(),
        mode,
        provider,
        config_error,
        draft: read_json(&data.join("draft.json"))?,
        backup_path: latest(&backup_dir)?
            .map(|id| backup_path(&backup_dir, &id).display().to_string()),
    })
}

#[tauri::command]
#[specta::specta]
pub fn save_statusline_draft(app: AppHandle, cli: Cli, draft: String) -> Result<()> {
    let _: Map<String, Json> = serde_json::from_str(&draft).map_err(|error| error.to_string())?;
    let (_, data) = locations(&app, cli)?;
    write_json(&data.join("draft.json"), &draft)
}

fn change(path: &Path, key: &str, before: Option<String>, after: Option<String>) -> Change {
    Change {
        path: path.display().to_string(),
        key: key.to_owned(),
        before,
        after,
    }
}

fn add_file(
    files: &mut Vec<FileChange>,
    changes: &mut Vec<Change>,
    path: PathBuf,
    bytes: Vec<u8>,
) -> Result<()> {
    let before = read_file(&path)?;
    if before.as_deref() != Some(&bytes) {
        changes.push(change(
            &path,
            "",
            before.as_ref().map(|_| "exists".into()),
            Some("generated".into()),
        ));
    }
    files.push(FileChange {
        path,
        before,
        after: bytes,
    });
    Ok(())
}

fn table<'a>(doc: &'a mut dyn TableLike, key: &str) -> Result<&'a mut dyn TableLike> {
    doc.entry(key)
        .or_insert_with(|| Item::Table(toml_edit::Table::new()))
        .as_table_like_mut()
        .ok_or_else(|| format!("Expected a TOML table: {key}"))
}

fn set_toml(
    table: &mut dyn TableLike,
    path: &Path,
    changes: &mut Vec<Change>,
    section: &str,
    key: &str,
    replacement: Option<Item>,
    reveal: bool,
) {
    let current = table.get(key);
    let before = current.map(ToString::to_string);
    let after = replacement.as_ref().map(ToString::to_string);
    if before != after {
        changes.push(change(
            path,
            &format!("{section}.{key}"),
            if reveal {
                before
            } else {
                before.map(|_| "exists".into())
            },
            after,
        ));
        if let Some(mut item) = replacement {
            if let (Some(old), Some(new)) = (current.and_then(Item::as_value), item.as_value_mut())
            {
                *new.decor_mut() = old.decor().clone();
            }
            table.insert(key, item);
        } else {
            table.remove(key);
        }
    }
}

fn codex_config(
    request: &DeployRequest,
    path: &Path,
    bytes: Option<&[u8]>,
    changes: &mut Vec<Change>,
) -> Result<Vec<u8>> {
    let mut doc = parse_toml(path, bytes)?;
    if request.mode == Mode::Mcp {
        let servers = table(doc.as_table_mut(), "mcp_servers")?;
        let script = path.with_file_name(PYTHON_SCRIPT);
        let script = script
            .to_str()
            .ok_or("The Python script path must be Unicode")?;
        let args: Array = ["-u", script].into_iter().collect();
        if let Some(existing) = servers.get(SERVER) {
            let matches_command = existing.get("command").and_then(Item::as_str) == Some("python");
            let matches_args = existing
                .get("args")
                .and_then(Item::as_array)
                .is_some_and(|args| {
                    args.len() == 2
                        && args.get(0).and_then(toml_edit::Value::as_str) == Some("-u")
                        && args.get(1).and_then(toml_edit::Value::as_str) == Some(script)
                });
            if !matches_command || !matches_args {
                return Err(format!("The MCP server name {SERVER} is already in use"));
            }
        } else {
            let server = table(servers, SERVER)?;
            let section = format!("mcp_servers.{SERVER}");
            set_toml(
                server,
                path,
                changes,
                &section,
                "command",
                Some(value("python")),
                false,
            );
            set_toml(
                server,
                path,
                changes,
                &section,
                "args",
                Some(value(args)),
                false,
            );
        }
        let features = table(doc.as_table_mut(), "features")?;
        set_toml(
            features,
            path,
            changes,
            "features",
            "tui_extensions_statusline",
            Some(value(true)),
            true,
        );
    }
    let tui = table(doc.as_table_mut(), "tui")?;
    if request.mode == Mode::Mcp {
        let mut provider = InlineTable::new();
        provider.insert("server", SERVER.into());
        provider.insert("tool", "codex_statusline".into());
        set_toml(
            tui,
            path,
            changes,
            "tui",
            "status_line_provider",
            Some(value(provider)),
            false,
        );
    } else if request.mode == Mode::Native {
        let fields: Array = request.status_fields.iter().map(String::as_str).collect();
        set_toml(
            tui,
            path,
            changes,
            "tui",
            "status_line",
            Some(value(fields)),
            true,
        );
        set_toml(
            tui,
            path,
            changes,
            "tui",
            "status_line_use_colors",
            Some(value(request.use_colors)),
            true,
        );
        set_toml(
            tui,
            path,
            changes,
            "tui",
            "status_line_provider",
            Some(value("default")),
            false,
        );
    }
    if let Some(fields) = &request.title_fields {
        let fields: Array = fields.iter().map(String::as_str).collect();
        set_toml(
            tui,
            path,
            changes,
            "tui",
            "terminal_title",
            Some(value(fields)),
            true,
        );
    }
    Ok(doc.to_string().into_bytes())
}

pub(super) fn wrapper_command(path: &Path, cli: Cli) -> Result<String> {
    let wrapper = path.to_str().ok_or("The wrapper path must be Unicode")?;
    if wrapper.contains(['%', '!', '"', '\r', '\n']) {
        return Err("The wrapper path contains unsupported cmd.exe characters".into());
    }
    if cli != Cli::Agy {
        return Ok(format!("\"{wrapper}\""));
    }
    let mut escaped = String::new();
    for character in wrapper.chars() {
        if " \t^&|<>()".contains(character) {
            escaped.push('^');
        }
        escaped.push(character);
    }
    Ok(escaped)
}

fn agy_title_config(
    request: &DeployRequest,
    path: &Path,
    bytes: &[u8],
    changes: &mut Vec<Change>,
    original: &mut Option<OriginalValue>,
    managed: &mut Option<Json>,
) -> Result<Vec<u8>> {
    let Some(mode) = request.agy_title_mode else {
        return Ok(bytes.to_vec());
    };
    let mut settings = parse_settings(path, Some(bytes))?;
    let old = settings.get("title").cloned();
    if mode == AgyTitleMode::Unmanaged {
        if managed.is_some() && old == *managed {
            match original.take() {
                Some(OriginalValue::Present(value)) => {
                    settings.insert("title".into(), value);
                }
                Some(OriginalValue::Absent) => {
                    settings.remove("title");
                }
                None => {}
            }
        }
        *original = None;
        *managed = None;
    } else {
        if managed.is_none() || old != *managed {
            *original = Some(
                old.clone()
                    .map_or(OriginalValue::Absent, OriginalValue::Present),
            );
        }
        let title = settings.entry("title").or_insert_with(|| json!({}));
        let title = title
            .as_object_mut()
            .ok_or("settings.json: title must be an object")?;
        title.insert("enabled".into(), json!(mode == AgyTitleMode::Native));
        if mode == AgyTitleMode::Native {
            title.insert("type".into(), json!("command"));
            title.insert(
                "command".into(),
                json!(wrapper_command(
                    &path.with_file_name(TITLE_WRAPPER),
                    Cli::Agy
                )?),
            );
        }
        *managed = settings.get("title").cloned();
    }
    if old.as_ref() != settings.get("title") {
        changes.push(change(
            path,
            "title",
            old.map(|value| value.to_string()),
            settings.get("title").map(ToString::to_string),
        ));
    }
    serde_json::to_vec_pretty(&settings).map_err(|error| error.to_string())
}

fn shell_config(
    request: &DeployRequest,
    path: &Path,
    bytes: Option<&[u8]>,
    changes: &mut Vec<Change>,
    original_title: &mut Option<OriginalValue>,
    managed_title: &mut Option<Json>,
) -> Result<Vec<u8>> {
    let mut settings = parse_settings(path, bytes)?;
    if request.mode == Mode::TitleOnly {
        return serde_json::to_vec_pretty(&settings).map_err(|error| error.to_string());
    }
    // agy passes the command through Go's argument quoting to cmd /c.
    // Embedded double quotes become literal \" sequences, so escape cmd
    // metacharacters without adding quotes to the path.
    let command = wrapper_command(&path.with_file_name(CMD_SCRIPT), request.cli)?;
    let status = settings.entry("statusLine").or_insert_with(|| json!({}));
    let before = status.clone();
    let status = status
        .as_object_mut()
        .ok_or("settings.json: statusLine must be an object")?;
    status.insert("type".into(), json!("command"));
    status.insert("command".into(), json!(command));
    if request.cli == Cli::Agy {
        for (key, new_value) in [
            ("enabled", request.agy_enabled.map(Json::Bool)),
            ("stack_with_default", request.agy_stack.map(Json::Bool)),
            ("padding", request.agy_padding.map(|padding| json!(padding))),
        ] {
            if let Some(value) = new_value {
                status.insert(key.into(), value);
            }
        }
    }
    if request.cli == Cli::Claude {
        status.insert("padding".into(), json!(request.padding));
        for (key, new_value) in [
            (
                "refreshInterval",
                (request.refresh_interval > 0).then(|| json!(request.refresh_interval)),
            ),
            (
                "hideVimModeIndicator",
                Some(Json::Bool(request.hide_vim_indicator)),
            ),
        ] {
            if let Some(new_value) = new_value {
                status.insert(key.into(), new_value);
            } else {
                status.remove(key);
            }
        }
        for (key, new_value) in [
            (
                "terminalTitleFromRename",
                request.terminal_title_from_rename,
            ),
            (
                "terminalProgressBarEnabled",
                request.terminal_progress_bar_enabled,
            ),
        ] {
            if let Some(new_value) = new_value {
                let old = settings.insert(key.into(), json!(new_value));
                if old != Some(json!(new_value)) {
                    changes.push(change(
                        path,
                        key,
                        old.map(|v| v.to_string()),
                        Some(new_value.to_string()),
                    ));
                }
            }
        }
        let title_mode = request.claude_title_mode.unwrap_or(if request.osc_title {
            ClaudeTitleMode::Osc
        } else {
            ClaudeTitleMode::Unmanaged
        });
        // Old backups only recorded the previous value, and always owned "1".
        if managed_title.is_none() && original_title.is_some() {
            *managed_title = Some(json!("1"));
        }
        if title_mode != ClaudeTitleMode::Unmanaged || managed_title.is_some() {
            let env = settings.entry("env").or_insert_with(|| json!({}));
            let env = env
                .as_object_mut()
                .ok_or("settings.json: env must be an object")?;
            let old = env.get(CLAUDE_TITLE).cloned();
            if title_mode != ClaudeTitleMode::Unmanaged {
                if managed_title.is_none() || old != *managed_title {
                    *original_title = Some(
                        old.clone()
                            .map_or(OriginalValue::Absent, OriginalValue::Present),
                    );
                }
                let owned_value = json!(if title_mode == ClaudeTitleMode::Native {
                    "0"
                } else {
                    "1"
                });
                env.insert(CLAUDE_TITLE.into(), owned_value.clone());
                *managed_title = Some(owned_value);
            } else {
                let prior = original_title.take();
                if old == *managed_title {
                    match prior {
                        Some(OriginalValue::Absent) => {
                            env.remove(CLAUDE_TITLE);
                        }
                        Some(OriginalValue::Present(value)) => {
                            env.insert(CLAUDE_TITLE.into(), value);
                        }
                        None => {}
                    }
                }
                *managed_title = None;
            }
            if env.get(CLAUDE_TITLE) != old.as_ref() {
                changes.push(change(
                    path,
                    CLAUDE_TITLE,
                    old.map(|value| value.to_string()),
                    env.get(CLAUDE_TITLE).map(ToString::to_string),
                ));
            }
        }
    }
    let old_status = before.as_object().expect("statusLine validated");
    let status = settings["statusLine"]
        .as_object()
        .expect("statusLine validated");
    for key in [
        "type",
        "command",
        "padding",
        "refreshInterval",
        "hideVimModeIndicator",
        "enabled",
        "stack_with_default",
    ] {
        if old_status.get(key) != status.get(key) {
            changes.push(change(
                path,
                &format!("statusLine.{key}"),
                old_status.get(key).map(|old| {
                    if key == "command" {
                        "configured".into()
                    } else {
                        old.to_string()
                    }
                }),
                status.get(key).map(ToString::to_string),
            ));
        }
    }
    let mut output = serde_json::to_vec_pretty(&settings).map_err(|error| error.to_string())?;
    output.push(b'\n');
    Ok(output)
}

fn check_mcp_requirements() -> Result<()> {
    let mut codex_command = Command::new("codex.exe");
    #[cfg(windows)]
    codex_command.creation_flags(0x08000000); // CREATE_NO_WINDOW
    let codex = codex_command
        .arg("--version")
        .output()
        .or_else(|error| {
            if error.kind() != io::ErrorKind::NotFound {
                return Err(error);
            }
            let mut command = Command::new("codex.cmd");
            #[cfg(windows)]
            command.creation_flags(0x08000000); // CREATE_NO_WINDOW
            command.arg("--version").output()
        })
        .map_err(|error| format!("Cannot run Codex CLI: {error}"))?;
    let output = String::from_utf8_lossy(&codex.stdout);
    let version = output.split_whitespace().last().unwrap_or_default();
    let numbers: Vec<u32> = version
        .split('.')
        .take(3)
        .map(str::parse)
        .collect::<std::result::Result<_, _>>()
        .unwrap_or_default();
    if !codex.status.success() || numbers.as_slice() < &[0, 171, 0] {
        return Err("Experimental statusline requires Codex CLI 0.171.0 or newer".into());
    }
    let mut python_command = Command::new("python.exe");
    #[cfg(windows)]
    python_command.creation_flags(0x08000000); // CREATE_NO_WINDOW
    let python = python_command
        .arg("--version")
        .output()
        .map_err(|error| format!("Cannot run Python: {error}"))?;
    if !python.status.success() || !python.stdout.starts_with(b"Python 3.") {
        return Err("Experimental statusline requires Python 3 on PATH".into());
    }
    Ok(())
}

fn prepare(request: DeployRequest, config: &Path, data: &Path) -> Result<(Backup, Vec<Change>)> {
    let existing_shell = if request.cli == Cli::Agy && request.mode == Mode::TitleOnly {
        read_file(&config.with_file_name(POWERSHELL_SCRIPT))?
    } else {
        None
    };
    if let Some(script) = &existing_shell {
        // Generated scripts used to mention CONOUT$ in an unconditional comment.
        // Keep recognizing their executable OSC block when upgrading those scripts.
        if String::from_utf8_lossy(script).lines().any(|line| {
            let line = line.trim_start_matches('\u{feff}').trim_start();
            line == "# Statusline Studio OSC title: on"
                || (!line.starts_with('#')
                    && (line.contains("CONOUT$") || line.contains("[Console]::Title")))
        }) {
            return Err("The statusline script still emits OSC titles. Review and apply the complete native-title configuration first.".into());
        }
    }
    if request.cli == Cli::Codex && request.mode == Mode::Shell
        || request.cli == Cli::Claude && request.mode != Mode::Shell
        || request.cli == Cli::Agy && !matches!(request.mode, Mode::Shell | Mode::TitleOnly)
        || request.mode == Mode::TitleOnly
            && request.cli == Cli::Codex
            && request.title_fields.is_none()
        || request.mode == Mode::TitleOnly
            && request.cli == Cli::Agy
            && !matches!(
                request.agy_title_mode,
                Some(AgyTitleMode::Native | AgyTitleMode::Paused | AgyTitleMode::Unmanaged)
            )
        || request.cli == Cli::Agy
            && request.agy_title_mode != Some(AgyTitleMode::Osc)
            && request.osc_title
        || request.cli == Cli::Claude
            && request
                .claude_title_mode
                .is_some_and(|mode| mode != ClaudeTitleMode::Osc)
            && request.osc_title
    {
        return Err("Invalid statusline mode for this CLI".into());
    }
    let previous = latest(data)?;
    let (
        mut original_title,
        mut managed_claude_title,
        mut original_agy_title,
        mut managed_agy_title,
    ) = if let Some(id) = &previous {
        let backup = load_backup(data, id)?;
        (
            backup.original_title,
            backup.managed_claude_title,
            backup.original_agy_title,
            backup.managed_agy_title,
        )
    } else {
        (None, None, None, None)
    };
    let before = read_file(config)?;
    let mut changes = Vec::new();
    let mut after = if request.cli == Cli::Codex {
        codex_config(&request, config, before.as_deref(), &mut changes)?
    } else {
        shell_config(
            &request,
            config,
            before.as_deref(),
            &mut changes,
            &mut original_title,
            &mut managed_claude_title,
        )?
    };
    if request.cli == Cli::Agy {
        after = agy_title_config(
            &request,
            config,
            &after,
            &mut changes,
            &mut original_agy_title,
            &mut managed_agy_title,
        )?;
    }
    let config_changed = !changes.is_empty() || before.is_none();
    let mut files = Vec::new();
    if let Some(bytes) = existing_shell {
        // Snapshot-only dependency: set_file skips identical before/after bytes.
        files.push(FileChange {
            path: config.with_file_name(POWERSHELL_SCRIPT),
            before: Some(bytes.clone()),
            after: bytes,
        });
    }
    if request.cli == Cli::Agy && request.agy_title_mode == Some(AgyTitleMode::Native) {
        let script = request
            .title_script
            .as_deref()
            .filter(|script| !script.trim().is_empty())
            .ok_or("The generated title script is empty")?;
        let mut encoded = b"\xef\xbb\xbf".to_vec();
        encoded.extend(script.as_bytes());
        add_file(
            &mut files,
            &mut changes,
            config.with_file_name(TITLE_SCRIPT),
            encoded,
        )?;
        add_file(
            &mut files,
            &mut changes,
            config.with_file_name(TITLE_WRAPPER),
            WRAPPER
                .replace(POWERSHELL_SCRIPT, TITLE_SCRIPT)
                .into_bytes(),
        )?;
    }
    if matches!(request.mode, Mode::Shell | Mode::Mcp) {
        let script = request
            .script
            .as_deref()
            .filter(|script| !script.trim().is_empty())
            .ok_or("The generated statusline script is empty")?;
        if request.mode == Mode::Shell {
            let mut encoded = b"\xef\xbb\xbf".to_vec();
            encoded.extend(script.as_bytes());
            add_file(
                &mut files,
                &mut changes,
                config.with_file_name(POWERSHELL_SCRIPT),
                encoded,
            )?;
            add_file(
                &mut files,
                &mut changes,
                config.with_file_name(CMD_SCRIPT),
                WRAPPER.as_bytes().to_vec(),
            )?;
        } else {
            add_file(
                &mut files,
                &mut changes,
                config.with_file_name(PYTHON_SCRIPT),
                script.as_bytes().to_vec(),
            )?;
        }
    }
    if changes.is_empty() {
        files.clear();
    } else {
        // Include the config in the snapshot even when only its script changes.
        // An edit to the config after review invalidates the whole plan.
        let after = if config_changed {
            after
        } else {
            before.clone().expect("config exists")
        };
        files.push(FileChange {
            path: config.to_owned(),
            before,
            after,
        });
    }
    Ok((
        Backup {
            previous,
            files,
            original_title,
            managed_claude_title,
            original_agy_title,
            managed_agy_title,
        },
        changes,
    ))
}

#[tauri::command]
#[specta::specta]
pub async fn plan_statusline(app: AppHandle, request: DeployRequest) -> Result<DeploymentPlan> {
    if !cfg!(windows) {
        return Err("Applying statusline configurations is supported on Windows".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<DeploymentState>();
        let mut pending = state.0.lock().map_err(|error| error.to_string())?;
        pending.1 = None;
        let (config, data) = locations(&app, request.cli)?;
        let cli = request.cli;
        let mode = request.mode;
        let (backup, changes) = prepare(request, &config, &backups(&data, &config))?;
        if mode == Mode::Mcp {
            check_mcp_requirements()?;
        }
        pending.0 = pending.0.wrapping_add(1);
        let id = pending.0;
        pending.1 = Some(Prepared { id, cli, backup });
        Ok(DeploymentPlan { id, changes })
    })
    .await
    .map_err(|error| error.to_string())?
}

fn check_snapshot(files: &[FileChange], applied: bool) -> Result<()> {
    for file in files {
        let expected = if applied {
            Some(file.after.as_slice())
        } else {
            file.before.as_deref()
        };
        if read_file(&file.path)?.as_deref() != expected {
            return Err(format!(
                "File changed since the snapshot: {}",
                file.path.display()
            ));
        }
    }
    Ok(())
}

fn set_file(file: &FileChange, applied: bool) -> Result<()> {
    if file.before.as_deref() == Some(&file.after) {
        return Ok(());
    }
    let bytes = if applied {
        Some(file.after.as_slice())
    } else {
        file.before.as_deref()
    };
    if let Some(bytes) = bytes {
        atomic_write(&file.path, bytes)
    } else {
        io_at(&file.path, fs::remove_file(&file.path))
    }
}

fn commit_files(
    files: &[&FileChange],
    apply: bool,
    backup: &Path,
    finish: impl FnOnce() -> Result<()>,
) -> Result<()> {
    let mut changed = 0;
    let result = (|| {
        for file in files {
            check_snapshot(std::slice::from_ref(*file), !apply)?;
            set_file(file, apply)?;
            changed += 1;
        }
        finish()
    })();
    if let Err(error) = result {
        let failures: Vec<_> = files[..changed]
            .iter()
            .rev()
            .filter(|file| file.before.as_deref() != Some(&file.after))
            .filter_map(|file| {
                check_snapshot(std::slice::from_ref(*file), apply)
                    .and_then(|()| set_file(file, !apply))
                    .err()
            })
            .collect();
        return if failures.is_empty() {
            Err(error)
        } else {
            Err(format!(
                "{error}; recovery failed: {}; backup: {}",
                failures.join("; "),
                backup.display()
            ))
        };
    }
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub fn apply_statusline(app: AppHandle, id: u32) -> Result<String> {
    let state = app.state::<DeploymentState>();
    let mut pending = state.0.lock().map_err(|error| error.to_string())?;
    let prepared = pending
        .1
        .take()
        .filter(|prepared| prepared.id == id)
        .ok_or("Deployment preview is out of date. Run the preview again.")?;
    let (config, data) = locations(&app, prepared.cli)?;
    let data = backups(&data, &config);
    let backup = prepared.backup;
    if backup.files.is_empty() {
        return Err("There are no changes to apply".into());
    }
    check_snapshot(&backup.files, false)?;
    io_at(&data, fs::create_dir_all(&data))?;
    let directory = io_at(&data, Builder::new().prefix("backup-").tempdir_in(&data))?.keep();
    let backup_id = directory
        .file_name()
        .and_then(|name| name.to_str())
        .expect("temporary backup name");
    let path = backup_path(&data, backup_id);
    write_json(&path, &backup)?;
    let files: Vec<_> = backup.files.iter().collect();
    commit_files(&files, true, &path, || {
        write_json(&data.join("latest.json"), &backup_id)
    })?;
    Ok(path.display().to_string())
}

#[tauri::command]
#[specta::specta]
pub fn rollback_statusline(app: AppHandle, cli: Cli) -> Result<String> {
    let state = app.state::<DeploymentState>();
    let mut pending = state.0.lock().map_err(|error| error.to_string())?;
    pending.1 = None;
    let (config, data) = locations(&app, cli)?;
    let data = backups(&data, &config);
    let id = latest(&data)?.ok_or("No statusline backup is available")?;
    let path = backup_path(&data, &id);
    let backup = load_backup(&data, &id)?;
    let allowed = statusline_paths(&config);
    if backup
        .files
        .iter()
        .any(|file| !allowed.contains(&file.path))
    {
        return Err(format!(
            "The backup targets a different CLI directory: {}",
            path.display()
        ));
    }
    check_snapshot(&backup.files, true)?;
    let files: Vec<_> = backup.files.iter().rev().collect();
    commit_files(&files, false, &path, || {
        write_json(&data.join("latest.json"), &backup.previous)
    })?;
    Ok(path.display().to_string())
}

#[tauri::command]
#[specta::specta]
pub async fn export_statusline_source(app: AppHandle, name: String, text: String) -> Result<bool> {
    let extension = match name.as_str() {
        POWERSHELL_SCRIPT => "ps1",
        CMD_SCRIPT => "cmd",
        "settings.statusline.json" => "json",
        "config.statusline.toml" => "toml",
        PYTHON_SCRIPT => "py",
        "title.txt" => "txt",
        _ => return Err("Unknown statusline source type".into()),
    };
    tauri::async_runtime::spawn_blocking(move || {
        let selected = app
            .dialog()
            .file()
            .set_file_name(name)
            .add_filter(extension, &[extension])
            .blocking_save_file();
        let Some(selected) = selected else {
            return Ok(false);
        };
        let path = selected.into_path().map_err(|error| error.to_string())?;
        let target = normalized_destination(&path)?;
        let home = app.path().home_dir().map_err(|error| error.to_string())?;
        for cli in [Cli::Agy, Cli::Claude, Cli::Codex] {
            for managed in statusline_paths(&cli.config(&home)) {
                let managed = normalized_destination(&managed)?;
                if managed == target
                    || (cfg!(windows)
                        && managed
                            .to_string_lossy()
                            .eq_ignore_ascii_case(&target.to_string_lossy()))
                {
                    return Err("Use Review changes to write a managed CLI file".into());
                }
            }
        }
        read_file(&path)?;
        let mut bytes = Vec::new();
        if extension == "ps1" {
            bytes.extend(b"\xef\xbb\xbf");
        }
        bytes.extend(text.as_bytes());
        atomic_write(&path, &bytes)?;
        Ok(true)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(cli: Cli, mode: Mode) -> DeployRequest {
        DeployRequest {
            cli,
            mode,
            script: Some("fixture".into()),
            title_script: None,
            agy_title_mode: None,
            claude_title_mode: None,
            terminal_title_from_rename: None,
            terminal_progress_bar_enabled: None,
            status_fields: vec!["model".into()],
            use_colors: false,
            title_fields: Some(vec!["project".into()]),
            osc_title: false,
            padding: 0,
            refresh_interval: 0,
            hide_vim_indicator: false,
            agy_enabled: None,
            agy_stack: None,
            agy_padding: None,
        }
    }

    #[test]
    fn agy_status_options_preserve_merge_title_only_and_restore_conflicts() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("settings.json");
        let original = br#"{"statusLine":{"command":"third-party","enabled":false,"stack_with_default":true,"padding":4,"custom":42},"unrelated":true}"#;
        fs::write(&path, original).unwrap();
        let unchanged = shell_config(
            &request(Cli::Agy, Mode::Shell),
            &path,
            Some(original),
            &mut Vec::new(),
            &mut None,
            &mut None,
        )
        .unwrap();
        let status = parse_settings(&path, Some(&unchanged)).unwrap();
        assert_eq!(status["statusLine"]["enabled"], false);
        assert_eq!(status["statusLine"]["stack_with_default"], true);
        assert_eq!(status["statusLine"]["padding"], 4);
        for enabled in [false, true] {
            for stack in [false, true] {
                for padding in [0, 6, 255] {
                    let mut req = request(Cli::Agy, Mode::Shell);
                    req.agy_enabled = Some(enabled);
                    req.agy_stack = Some(stack);
                    req.agy_padding = Some(padding);
                    let mut changes = Vec::new();
                    let output = shell_config(
                        &req,
                        &path,
                        Some(original),
                        &mut changes,
                        &mut None,
                        &mut None,
                    )
                    .unwrap();
                    let actual = parse_settings(&path, Some(&output)).unwrap();
                    assert_eq!(actual["statusLine"]["enabled"], enabled);
                    assert_eq!(actual["statusLine"]["stack_with_default"], stack);
                    assert_eq!(actual["statusLine"]["padding"], padding);
                    assert_eq!(actual["statusLine"]["custom"], 42);
                    assert_eq!(actual["unrelated"], true);
                    assert!(changes.iter().any(|item| item.key == "statusLine.padding"
                        && item.after == Some(padding.to_string())));
                    req.mode = Mode::TitleOnly;
                    let title_only = shell_config(
                        &req,
                        &path,
                        Some(original),
                        &mut Vec::new(),
                        &mut None,
                        &mut None,
                    )
                    .unwrap();
                    assert_eq!(
                        parse_settings(&path, Some(&title_only)).unwrap()["statusLine"],
                        parse_settings(&path, Some(original)).unwrap()["statusLine"]
                    );
                }
            }
        }
        let mut req = request(Cli::Agy, Mode::Shell);
        req.agy_enabled = Some(true);
        req.agy_stack = Some(false);
        req.agy_padding = Some(0);
        let (backup, _) = prepare(req, &path, &root.path().join("backups")).unwrap();
        let files: Vec<_> = backup.files.iter().collect();
        commit_files(&files, true, root.path(), || Ok(())).unwrap();
        assert_eq!(
            parse_settings(&path, Some(&fs::read(&path).unwrap())).unwrap()["statusLine"]
                ["padding"],
            0
        );
        check_snapshot(&backup.files, true).unwrap();
        let deployed = fs::read(&path).unwrap();
        fs::write(&path, b"external edit").unwrap();
        assert!(check_snapshot(&backup.files, true).is_err());
        assert_eq!(fs::read(&path).unwrap(), b"external edit");
        fs::write(&path, deployed).unwrap();
        commit_files(
            &files.into_iter().rev().collect::<Vec<_>>(),
            false,
            root.path(),
            || Ok(()),
        )
        .unwrap();
        assert_eq!(fs::read(&path).unwrap(), original);
    }

    #[test]
    #[ignore = "Executed by contracts.test.ts with actual TypeScript-generated scripts"]
    fn generated_agy_title_only_contract() {
        let fixture = std::env::var("STATUSLINE_STUDIO_TITLE_FIXTURE").unwrap();
        let requests: Vec<Json> = serde_json::from_slice(&fs::read(fixture).unwrap()).unwrap();
        for legacy in [false, true] {
            let root = tempfile::tempdir().unwrap();
            let config = root.path().join("settings.json");
            let data = root.path().join("backups");
            let mut native: DeployRequest = serde_json::from_value(requests[0].clone()).unwrap();
            if legacy {
                native.script = native.script.map(|script| {
                    script
                        .lines()
                        .filter(|line| !line.starts_with("# Statusline Studio OSC title:"))
                        .collect::<Vec<_>>()
                        .join("\n")
                });
            }
            let (full, _) = prepare(native, &config, &data).unwrap();
            commit_files(
                &full.files.iter().collect::<Vec<_>>(),
                true,
                root.path(),
                || Ok(()),
            )
            .unwrap();
            let statusline = fs::read(config.with_file_name(POWERSHELL_SCRIPT)).unwrap();
            let old_settings = parse_settings(&config, Some(&fs::read(&config).unwrap())).unwrap();
            let mut title: DeployRequest = serde_json::from_value(requests[1].clone()).unwrap();
            title.mode = Mode::TitleOnly;
            title.script = None;
            let (planned, changes) = prepare(title, &config, &data).unwrap();
            assert!(changes
                .iter()
                .any(|change| change.path.ends_with(TITLE_SCRIPT)));
            assert!(check_snapshot(&planned.files, false).is_ok());
            fs::write(config.with_file_name(POWERSHELL_SCRIPT), "external edit").unwrap();
            let conflict = check_snapshot(&planned.files, false).unwrap_err();
            assert!(conflict.contains(POWERSHELL_SCRIPT));
            fs::write(config.with_file_name(POWERSHELL_SCRIPT), &statusline).unwrap();
            commit_files(
                &planned.files.iter().collect::<Vec<_>>(),
                true,
                root.path(),
                || Ok(()),
            )
            .unwrap();
            assert_eq!(
                fs::read(config.with_file_name(POWERSHELL_SCRIPT)).unwrap(),
                statusline
            );
            assert_eq!(
                parse_settings(&config, Some(&fs::read(&config).unwrap())).unwrap()["statusLine"],
                old_settings["statusLine"]
            );
            assert!(fs::read_to_string(config.with_file_name(TITLE_SCRIPT))
                .unwrap()
                .contains("updated title"));
            let mut osc: DeployRequest = serde_json::from_value(requests[2].clone()).unwrap();
            if legacy {
                osc.script = osc.script.map(|script| {
                    script
                        .lines()
                        .filter(|line| !line.starts_with("# Statusline Studio OSC title:"))
                        .collect::<Vec<_>>()
                        .join("\n")
                });
            }
            let (full, _) = prepare(osc, &config, &data).unwrap();
            commit_files(
                &full.files.iter().collect::<Vec<_>>(),
                true,
                root.path(),
                || Ok(()),
            )
            .unwrap();
            let mut title: DeployRequest = serde_json::from_value(requests[1].clone()).unwrap();
            title.mode = Mode::TitleOnly;
            assert!(prepare(title, &config, &data)
                .err()
                .unwrap()
                .contains("still emits OSC"));
        }
    }

    #[test]
    fn agy_title_only_round_trip_preserves_statusline_and_restores_files() {
        let root = tempfile::tempdir().unwrap();
        let config = root.path().join("settings.json");
        let original = br#"{"statusLine":{"command":"third-party","enabled":false},"title":{"enabled":false,"custom":"kept"},"unrelated":42}"#;
        fs::write(&config, original).unwrap();
        fs::write(config.with_file_name(POWERSHELL_SCRIPT), "untouched").unwrap();
        let mut request = request(Cli::Agy, Mode::TitleOnly);
        request.agy_title_mode = Some(AgyTitleMode::Native);
        request.title_script = Some("[Console]::WriteLine('title')".into());
        request.script = None;
        let (backup, changes) = prepare(request, &config, &root.path().join("backups")).unwrap();
        assert_eq!(backup.files.len(), 4);
        assert!(backup
            .files
            .iter()
            .all(|file| !file.path.ends_with(CMD_SCRIPT)));
        let shell = backup
            .files
            .iter()
            .find(|file| file.path.ends_with(POWERSHELL_SCRIPT))
            .unwrap();
        assert_eq!(shell.before.as_deref(), Some(shell.after.as_slice()));
        assert!(changes
            .iter()
            .all(|change| !change.path.ends_with(POWERSHELL_SCRIPT)));
        assert!(changes.iter().any(|item| item.key == "title"));
        let files: Vec<_> = backup.files.iter().collect();
        commit_files(&files, true, root.path(), || Ok(())).unwrap();
        let settings = parse_settings(&config, Some(&fs::read(&config).unwrap())).unwrap();
        assert_eq!(
            settings["statusLine"],
            json!({"command":"third-party","enabled":false})
        );
        assert_eq!(settings["title"]["custom"], "kept");
        assert_eq!(settings["title"]["enabled"], true);
        assert_eq!(
            settings["title"]["command"],
            wrapper_command(&config.with_file_name(TITLE_WRAPPER), Cli::Agy).unwrap()
        );
        assert_eq!(
            fs::read_to_string(config.with_file_name(POWERSHELL_SCRIPT)).unwrap(),
            "untouched"
        );
        check_snapshot(&backup.files, true).unwrap();
        commit_files(
            &files.into_iter().rev().collect::<Vec<_>>(),
            false,
            root.path(),
            || Ok(()),
        )
        .unwrap();
        assert_eq!(fs::read(&config).unwrap(), original);
        assert!(!config.with_file_name(TITLE_SCRIPT).exists());
        assert!(!config.with_file_name(TITLE_WRAPPER).exists());
        fs::write(
            config.with_file_name(POWERSHELL_SCRIPT),
            "WriteAllText('CONOUT$', 'OSC')",
        )
        .unwrap();
        let mut request = super::tests::request(Cli::Agy, Mode::TitleOnly);
        request.agy_title_mode = Some(AgyTitleMode::Native);
        request.title_script = Some("title".into());
        assert!(prepare(request, &config, root.path())
            .err()
            .unwrap()
            .contains("still emits OSC"));
    }

    #[test]
    fn agy_native_osc_unmanaged_restores_absent_disabled_and_third_party_titles() {
        let path = Path::new("fixture/settings.json");
        for prior in [
            None,
            Some(json!({"enabled":false})),
            Some(json!({"type":"command","command":"third-party","enabled":true})),
        ] {
            let mut original = None;
            let mut managed = None;
            let mut settings = json!({"other":true});
            if let Some(value) = &prior {
                settings["title"] = value.clone();
            }
            let mut request = request(Cli::Agy, Mode::Shell);
            request.agy_title_mode = Some(AgyTitleMode::Native);
            let native = agy_title_config(
                &request,
                path,
                settings.to_string().as_bytes(),
                &mut Vec::new(),
                &mut original,
                &mut managed,
            )
            .unwrap();
            request.agy_title_mode = Some(AgyTitleMode::Osc);
            let osc = agy_title_config(
                &request,
                path,
                &native,
                &mut Vec::new(),
                &mut original,
                &mut managed,
            )
            .unwrap();
            assert_eq!(
                parse_settings(path, Some(&osc)).unwrap()["title"]["enabled"],
                false
            );
            request.agy_title_mode = Some(AgyTitleMode::Unmanaged);
            let restored = agy_title_config(
                &request,
                path,
                &osc,
                &mut Vec::new(),
                &mut original,
                &mut managed,
            )
            .unwrap();
            assert_eq!(
                parse_settings(path, Some(&restored)).unwrap().get("title"),
                prior.as_ref()
            );
            assert!(original.is_none());
            assert!(managed.is_none());
        }
    }

    #[test]
    fn agy_unmanaged_keeps_external_title_edits_and_rejects_competing_title_modes() {
        let path = Path::new("fixture/settings.json");
        let mut request = request(Cli::Agy, Mode::Shell);
        request.agy_title_mode = Some(AgyTitleMode::Unmanaged);
        let mut original = Some(OriginalValue::Absent);
        let mut managed = Some(json!({"command":"owned"}));
        let output = agy_title_config(
            &request,
            path,
            br#"{"title":{"command":"external"}}"#,
            &mut Vec::new(),
            &mut original,
            &mut managed,
        )
        .unwrap();
        assert_eq!(
            parse_settings(path, Some(&output)).unwrap()["title"]["command"],
            "external"
        );
        request.agy_title_mode = Some(AgyTitleMode::Native);
        request.osc_title = true;
        let root = tempfile::tempdir().unwrap();
        assert!(prepare(request, &root.path().join("settings.json"), root.path()).is_err());
        let old: Backup =
            serde_json::from_str(r#"{"previous":null,"files":[],"original_title":null}"#).unwrap();
        assert!(old.original_agy_title.is_none());
        assert!(old.managed_agy_title.is_none());
    }

    #[test]
    #[cfg(windows)]
    fn agy_deployment_command_preserves_stdin_and_special_paths() {
        use std::process::Stdio;

        let root = tempfile::tempdir().unwrap();
        for folder in ["plain", "中文 & (test) ^"] {
            let directory = root.path().join(folder);
            fs::create_dir(&directory).unwrap();
            let path = directory.join("settings.json");
            let output = shell_config(
                &request(Cli::Agy, Mode::Shell),
                &path,
                Some(br#"{"unrelated":true}"#),
                &mut Vec::new(),
                &mut None,
                &mut None,
            )
            .unwrap();
            let settings = parse_settings(&path, Some(&output)).unwrap();
            assert_eq!(settings["unrelated"], true);
            fs::write(directory.join(CMD_SCRIPT), WRAPPER).unwrap();
            fs::write(
                directory.join(POWERSHELL_SCRIPT),
                "[Console]::OutputEncoding = [Text.Encoding]::UTF8\n[Console]::Write([Console]::In.ReadToEnd())",
            )
            .unwrap();
            let command = settings["statusLine"]["command"].as_str().unwrap();
            // Model agy's CRT-escaped cmd /c string, including its quote escaping.
            let mut child = Command::new("cmd.exe")
                .raw_arg(format!("/c \"{}\"", command.replace('"', "\\\"")))
                .current_dir(root.path())
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped())
                .creation_flags(0x0800_0000)
                .spawn()
                .unwrap();
            let input = "{\"model\":\"Agy 中文 fixture\"}";
            child
                .stdin
                .take()
                .unwrap()
                .write_all(input.as_bytes())
                .unwrap();
            let result = child.wait_with_output().unwrap();
            assert!(
                result.status.success(),
                "{}",
                String::from_utf8_lossy(&result.stderr)
            );
            assert!(result.stderr.is_empty());
            assert_eq!(String::from_utf8(result.stdout).unwrap(), input);
        }
    }

    #[test]
    fn native_overrides_active_provider_and_keeps_other_tables() {
        let input = br#"# important comment
[mcp_servers.third_party]
command = "existing"
[tui]
status_line_provider = { server = "third_party", tool = "render" }
"#;
        let mut request = request(Cli::Codex, Mode::Native);
        request.status_fields.clear();
        let path = Path::new("config.toml");
        let mut changes = Vec::new();
        let output =
            String::from_utf8(codex_config(&request, path, Some(input), &mut changes).unwrap())
                .unwrap();
        assert!(output.contains("# important comment"));
        assert!(output.contains("command = \"existing\""));
        assert!(output.contains("status_line = []"));
        assert!(output.contains("status_line_provider = \"default\""));
        assert!(changes
            .iter()
            .any(|item| item.key == "tui.status_line_provider"
                && item.after == Some("\"default\"".into())));
    }

    #[test]
    fn title_only_leaves_provider_and_checks_server_name_collision() {
        let input = br#"[mcp_servers.statusline_studio]
command = "another-program"
[tui]
status_line_provider = { server = "statusline_studio", tool = "render" }
"#;
        let path = Path::new("config.toml");
        let mut changes = Vec::new();
        let output = codex_config(
            &request(Cli::Codex, Mode::TitleOnly),
            path,
            Some(input),
            &mut changes,
        )
        .unwrap();
        let doc = parse_toml(path, Some(&output)).unwrap();
        assert_eq!(statusline_provider(&doc), Some(SERVER));
        assert_eq!(changes.len(), 1);
        assert!(codex_config(
            &request(Cli::Codex, Mode::Mcp),
            path,
            Some(input),
            &mut Vec::new()
        )
        .is_err());
    }

    #[test]
    fn claude_restores_only_the_application_managed_title_value() {
        let path = Path::new("fixture/settings.json");
        let mut request = request(Cli::Claude, Mode::Shell);
        let input =
            br#"{"unrelated":true,"env":{"OTHER":"x","CLAUDE_CODE_DISABLE_TERMINAL_TITLE":"0"}}"#;
        let mut previous = None;
        let mut managed = None;
        request.osc_title = true;
        let enabled = shell_config(
            &request,
            path,
            Some(input),
            &mut Vec::new(),
            &mut previous,
            &mut managed,
        )
        .unwrap();
        let settings = parse_settings(path, Some(&enabled)).unwrap();
        assert_eq!(settings["env"][CLAUDE_TITLE], "1");
        assert_eq!(settings["env"]["OTHER"], "x");
        request.osc_title = false;
        let disabled = shell_config(
            &request,
            path,
            Some(&enabled),
            &mut Vec::new(),
            &mut previous,
            &mut managed,
        )
        .unwrap();
        let settings = parse_settings(path, Some(&disabled)).unwrap();
        assert_eq!(settings["env"][CLAUDE_TITLE], "0");
        assert_eq!(settings["unrelated"], true);
        assert!(previous.is_none());
    }

    #[test]
    fn claude_title_modes_preserve_original_and_external_edits() {
        let path = Path::new("fixture/settings.json");
        let mut req = request(Cli::Claude, Mode::Shell);
        let input = br#"{"env":{"OTHER":"x","CLAUDE_CODE_DISABLE_TERMINAL_TITLE":"external"},"terminalTitleFromRename":true,"terminalProgressBarEnabled":true}"#;
        let mut previous = None;
        let mut managed = None;
        let mut bytes = input.to_vec();
        for (mode, expected) in [
            (ClaudeTitleMode::Native, "0"),
            (ClaudeTitleMode::Disabled, "1"),
            (ClaudeTitleMode::Osc, "1"),
            (ClaudeTitleMode::Native, "0"),
            (ClaudeTitleMode::Unmanaged, "external"),
        ] {
            req.claude_title_mode = Some(mode);
            bytes = shell_config(
                &req,
                path,
                Some(&bytes),
                &mut Vec::new(),
                &mut previous,
                &mut managed,
            )
            .unwrap();
            let actual = parse_settings(path, Some(&bytes)).unwrap();
            assert_eq!(actual["env"][CLAUDE_TITLE], expected);
            assert_eq!(actual["env"]["OTHER"], "x");
            assert_eq!(actual["terminalTitleFromRename"], true);
            assert_eq!(actual["terminalProgressBarEnabled"], true);
        }
        assert!(previous.is_none());
        assert!(managed.is_none());
        req.claude_title_mode = Some(ClaudeTitleMode::Native);
        let _ = shell_config(
            &req,
            path,
            Some(input),
            &mut Vec::new(),
            &mut previous,
            &mut managed,
        )
        .unwrap();
        req.claude_title_mode = Some(ClaudeTitleMode::Unmanaged);
        let output = shell_config(
            &req,
            path,
            Some(input),
            &mut Vec::new(),
            &mut previous,
            &mut managed,
        )
        .unwrap();
        assert_eq!(
            parse_settings(path, Some(&output)).unwrap()["env"][CLAUDE_TITLE],
            "external"
        );
    }

    #[test]
    fn claude_official_settings_write_false_and_round_trip_through_backup() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("settings.json");
        let original = br#"{"terminalTitleFromRename":true,"terminalProgressBarEnabled":true,"statusLine":{"hideVimModeIndicator":true},"unrelated":42}"#;
        fs::write(&path, original).unwrap();
        let mut req = request(Cli::Claude, Mode::Shell);
        req.claude_title_mode = Some(ClaudeTitleMode::Native);
        req.terminal_title_from_rename = Some(false);
        req.terminal_progress_bar_enabled = Some(false);
        let (backup, changes) = prepare(req, &path, &root.path().join("backups")).unwrap();
        for key in [
            "terminalTitleFromRename",
            "terminalProgressBarEnabled",
            "statusLine.hideVimModeIndicator",
        ] {
            assert!(changes
                .iter()
                .any(|item| item.key == key && item.after == Some("false".into())));
        }
        let files: Vec<_> = backup.files.iter().collect();
        commit_files(&files, true, root.path(), || Ok(())).unwrap();
        let actual = parse_settings(&path, Some(&fs::read(&path).unwrap())).unwrap();
        assert_eq!(actual["terminalTitleFromRename"], false);
        assert_eq!(actual["terminalProgressBarEnabled"], false);
        assert_eq!(actual["statusLine"]["hideVimModeIndicator"], false);
        assert_eq!(actual["unrelated"], 42);
        commit_files(&files, false, root.path(), || Ok(())).unwrap();
        assert_eq!(fs::read(&path).unwrap(), original);
    }

    #[test]
    fn agy_paused_title_keeps_command_and_restores_original() {
        let path = Path::new("fixture/settings.json");
        let input = br#"{"title":{"command":"third-party","enabled":true,"custom":42},"statusLine":{"command":"unchanged"}}"#;
        let mut req = request(Cli::Agy, Mode::TitleOnly);
        req.agy_title_mode = Some(AgyTitleMode::Paused);
        let mut original = None;
        let mut managed = None;
        let paused = agy_title_config(
            &req,
            path,
            input,
            &mut Vec::new(),
            &mut original,
            &mut managed,
        )
        .unwrap();
        let actual = parse_settings(path, Some(&paused)).unwrap();
        assert_eq!(
            actual["title"],
            json!({"command":"third-party","enabled":false,"custom":42})
        );
        assert_eq!(actual["statusLine"]["command"], "unchanged");
        req.agy_title_mode = Some(AgyTitleMode::Unmanaged);
        let restored = agy_title_config(
            &req,
            path,
            &paused,
            &mut Vec::new(),
            &mut original,
            &mut managed,
        )
        .unwrap();
        assert_eq!(
            parse_settings(path, Some(&restored)).unwrap(),
            parse_settings(path, Some(input)).unwrap()
        );
    }

    #[test]
    fn deployment_checks_invalid_json_and_detects_preflight_drift() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("带 空格");
        fs::create_dir(&path).unwrap();
        let config = path.join("settings.json");
        fs::write(&config, "{INVALID").unwrap();
        let data = root.path().join("data");
        assert!(prepare(request(Cli::Agy, Mode::Shell), &config, &data).is_err());
        assert!(!path.join(POWERSHELL_SCRIPT).exists());
        fs::write(&config, "{}").unwrap();
        let (backup, _) = prepare(request(Cli::Agy, Mode::Shell), &config, &data).unwrap();
        assert!(backup.files[0].after.starts_with(b"\xef\xbb\xbf"));
        assert_eq!(backup.files[1].after, WRAPPER.as_bytes());
        check_snapshot(&backup.files, false).unwrap();
        fs::write(&config, "{\"external\": true}").unwrap();
        assert!(check_snapshot(&backup.files, false).is_err());
    }

    #[test]
    fn backup_history_is_scoped_to_the_config_path() {
        let base = Path::new("data/claude");
        let first = Path::new("first/settings.json");
        let second = Path::new("second/settings.json");
        assert_ne!(backups(base, first), backups(base, second));
        assert_eq!(backups(base, first), backups(base, first));
    }

    #[test]
    fn reused_scripts_remain_in_the_review_snapshot() {
        let root = tempfile::tempdir().unwrap();
        let config = root.path().join("settings.json");
        let data = root.path().join("backups");
        let request = request(Cli::Claude, Mode::Shell);
        fs::write(
            config.with_file_name(POWERSHELL_SCRIPT),
            b"\xef\xbb\xbffixture",
        )
        .unwrap();
        fs::write(config.with_file_name(CMD_SCRIPT), WRAPPER).unwrap();
        let (backup, changes) = prepare(request, &config, &data).unwrap();
        assert!(changes
            .iter()
            .all(|change| change.path.ends_with("settings.json")));
        assert_eq!(backup.files.len(), 3);
        fs::write(config.with_file_name(POWERSHELL_SCRIPT), "external").unwrap();
        assert!(check_snapshot(&backup.files, false).is_err());
    }

    #[test]
    fn transactions_restore_bytes_when_final_write_fails() {
        let root = tempfile::tempdir().unwrap();
        let config = root.path().join("settings.json");
        let existing = b"{ \"existing\": true }\r\n";
        fs::write(&config, existing).unwrap();
        let (backup, changes) = prepare(
            request(Cli::Agy, Mode::Shell),
            &config,
            &root.path().join("backup"),
        )
        .unwrap();
        assert!(!changes.is_empty());
        let files: Vec<_> = backup.files.iter().collect();
        assert!(commit_files(&files, true, root.path(), || Err("fixture failure".into())).is_err());
        assert_eq!(fs::read(&config).unwrap(), existing);
        assert!(!root.path().join(CMD_SCRIPT).exists());
        commit_files(&files, true, root.path(), || Ok(())).unwrap();
        check_snapshot(&backup.files, true).unwrap();
        let reversed: Vec<_> = backup.files.iter().rev().collect();
        commit_files(&reversed, false, root.path(), || Ok(())).unwrap();
        assert_eq!(fs::read(&config).unwrap(), existing);
        assert!(!root.path().join(POWERSHELL_SCRIPT).exists());
    }
}
