//! Bounded local diagnostics and explicit one-shot, redacted capture requests.
use super::statusline::{atomic_write, locations, read_file, wrapper_command, Cli};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use specta::Type;
#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::{
    fs,
    io::Write,
    path::Path,
    process::{Command, Stdio},
    sync::Mutex,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::AppHandle;
use tempfile::NamedTempFile;

type Result<T> = std::result::Result<T, String>;
const LIMIT: u64 = 262_144;
static CAPTURE_LOCK: Mutex<()> = Mutex::new(());

#[derive(Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticOutput {
    stdout: String,
    stderr: String,
    success: bool,
}

#[derive(Serialize, Type)]
pub struct DiagnosticCheck {
    name: String,
    status: String,
    detail: String,
}

fn run_bounded(mut command: Command, input: &[u8], directory: &Path) -> Result<DiagnosticOutput> {
    let mut stdin = NamedTempFile::new_in(directory).map_err(|e| e.to_string())?;
    stdin.write_all(input).map_err(|e| e.to_string())?;
    let stdout = NamedTempFile::new_in(directory).map_err(|e| e.to_string())?;
    let stderr = NamedTempFile::new_in(directory).map_err(|e| e.to_string())?;
    command.stdin(Stdio::from(
        fs::File::open(stdin.path()).map_err(|e| e.to_string())?,
    ));
    command.stdout(Stdio::from(stdout.reopen().map_err(|e| e.to_string())?));
    command.stderr(Stdio::from(stderr.reopen().map_err(|e| e.to_string())?));
    command.current_dir(directory);
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    let mut child = command.spawn().map_err(|e| e.to_string())?;
    let started = Instant::now();
    let status = loop {
        let oversized = stdout
            .as_file()
            .metadata()
            .map_err(|e| e.to_string())?
            .len()
            > LIMIT
            || stderr
                .as_file()
                .metadata()
                .map_err(|e| e.to_string())?
                .len()
                > LIMIT;
        if oversized || started.elapsed() > Duration::from_secs(10) {
            if child.try_wait().map_err(|e| e.to_string())?.is_none() {
                child.kill().map_err(|e| e.to_string())?;
                child.wait().map_err(|e| e.to_string())?;
            }
            return Err(if oversized {
                "Diagnostic output exceeds 256 KiB"
            } else {
                "Diagnostic timed out after 10 seconds"
            }
            .into());
        }
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            break status;
        }
        std::thread::sleep(Duration::from_millis(25));
    };
    if stdout
        .as_file()
        .metadata()
        .map_err(|e| e.to_string())?
        .len()
        > LIMIT
        || stderr
            .as_file()
            .metadata()
            .map_err(|e| e.to_string())?
            .len()
            > LIMIT
    {
        return Err("Diagnostic output exceeds 256 KiB".into());
    }
    Ok(DiagnosticOutput {
        stdout: String::from_utf8_lossy(&fs::read(stdout.path()).map_err(|e| e.to_string())?)
            .trim_start_matches('\u{feff}')
            .to_owned(),
        stderr: String::from_utf8_lossy(&fs::read(stderr.path()).map_err(|e| e.to_string())?)
            .into_owned(),
        success: status.success(),
    })
}

fn powershell() -> std::path::PathBuf {
    if let Some(program_files) = std::env::var_os("ProgramFiles") {
        let path = Path::new(&program_files).join("PowerShell/7/pwsh.exe");
        if path.is_file() {
            return path;
        }
    }
    "powershell.exe".into()
}

#[tauri::command]
#[specta::specta]
pub async fn run_statusline_diagnostic(
    cli: Cli,
    script: String,
    payload: String,
    columns: u16,
    lines: u16,
) -> Result<DiagnosticOutput> {
    if script.len() > 1_048_576 || payload.len() as u64 > LIMIT || columns > 512 || lines > 512 {
        return Err("Diagnostic input exceeds limits".into());
    }
    let _: serde_json::Map<String, Value> =
        serde_json::from_str(&payload).map_err(|e| e.to_string())?;
    // The UI supplies generateOutput().script, never commands from imported payloads/settings.
    if !script.contains("# Statusline Studio capture v1")
        || (cli != Cli::Codex && !script.starts_with("param([switch]$Diagnostic)"))
    {
        return Err("Regenerate the Statusline Studio script before running diagnostics".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let temp = tempfile::tempdir().map_err(|e| e.to_string())?;
        let path = temp.path().join(if cli == Cli::Codex {
            "generated.py"
        } else {
            "generated.ps1"
        });
        fs::write(
            &path,
            if cli == Cli::Codex {
                script
            } else {
                format!("\u{feff}{script}")
            },
        )
        .map_err(|e| e.to_string())?;
        let mut command = if cli == Cli::Codex {
            Command::new("python.exe")
        } else {
            Command::new(powershell())
        };
        if cli == Cli::Codex {
            command.arg("-u").arg(&path).arg("--diagnostic");
        } else {
            command
                .args([
                    "-NoProfile",
                    "-NonInteractive",
                    "-ExecutionPolicy",
                    "Bypass",
                    "-File",
                ])
                .arg(&path)
                .arg("-Diagnostic");
        }
        command.env("COLUMNS", columns.to_string());
        command.env("LINES", lines.to_string());
        run_bounded(command, payload.as_bytes(), temp.path())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
#[specta::specta]
pub async fn diagnose_statusline(app: AppHandle, cli: Cli) -> Result<Vec<DiagnosticCheck>> {
    let (config, _) = locations(&app, cli)?;
    tauri::async_runtime::spawn_blocking(move || {
        let temp = tempfile::tempdir().map_err(|e| e.to_string())?;
        let mut checks = Vec::new();
        let cli_version = format!(
            "$ErrorActionPreference = 'Stop'; & {} --version; exit $LASTEXITCODE",
            cli.key()
        );
        for (name, program, args) in [
            (
                "CLI",
                powershell(),
                vec!["-NoProfile", "-NonInteractive", "-Command", &cli_version],
            ),
            (
                "PowerShell",
                powershell(),
                vec![
                    "-NoProfile",
                    "-NonInteractive",
                    "-Command",
                    "$PSVersionTable.PSVersion.ToString()",
                ],
            ),
            ("Python", "python.exe".into(), vec!["--version"]),
            ("Git", "git.exe".into(), vec!["--version"]),
        ] {
            if (name == "Python" && cli != Cli::Codex)
                || (name == "PowerShell" && cli == Cli::Codex)
            {
                checks.push(DiagnosticCheck {
                    name: name.into(),
                    status: "not_applicable".into(),
                    detail: "Not used by this CLI's generated statusline".into(),
                });
                continue;
            }
            let mut command = Command::new(program);
            command.args(args);
            let result = run_bounded(command, b"", temp.path());
            checks.push(match result {
                Ok(output) => DiagnosticCheck {
                    name: name.into(),
                    status: if output.success { "passed" } else { "failed" }.into(),
                    detail: format!("{}{}", output.stdout, output.stderr)
                        .trim()
                        .to_owned(),
                },
                Err(detail) => DiagnosticCheck {
                    name: name.into(),
                    status: "failed".into(),
                    detail,
                },
            });
        }
        match read_file(&config) {
            Ok(Some(bytes)) => {
                let text =
                    String::from_utf8_lossy(bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(&bytes));
                let parsed = if cli == Cli::Codex {
                    text.parse::<toml_edit::DocumentMut>()
                        .map(|doc| {
                            doc.get("tui")
                                .and_then(|t| t.get("status_line_provider"))
                                .map_or_else(|| "Native statusline".into(), ToString::to_string)
                        })
                        .map_err(|e| e.to_string())
                } else {
                    serde_json::from_str::<serde_json::Map<String, Value>>(&text)
                        .map(|doc| {
                            if doc.contains_key("statusLine") {
                                "statusLine configured".into()
                            } else {
                                "statusLine not configured".into()
                            }
                        })
                        .map_err(|e| e.to_string())
                };
                checks.push(match parsed {
                    Ok(detail) => DiagnosticCheck {
                        name: "Configuration / provider".into(),
                        status: "passed".into(),
                        detail,
                    },
                    Err(detail) => DiagnosticCheck {
                        name: "Configuration / provider".into(),
                        status: "failed".into(),
                        detail,
                    },
                });
            }
            Ok(None) => checks.push(DiagnosticCheck {
                name: "Configuration".into(),
                status: "missing".into(),
                detail: config.display().to_string(),
            }),
            Err(detail) => checks.push(DiagnosticCheck {
                name: "Configuration".into(),
                status: "failed".into(),
                detail,
            }),
        }
        for name in if cli == Cli::Codex {
            vec!["statusline_studio_mcp.py"]
        } else if cli == Cli::Agy {
            vec![
                "statusline-studio.ps1",
                "statusline-studio.cmd",
                "statusline-studio-title.ps1",
                "statusline-studio-title.cmd",
            ]
        } else {
            vec!["statusline-studio.ps1", "statusline-studio.cmd"]
        } {
            let path = config.with_file_name(name);
            let (status, detail) = match read_file(&path) {
                Ok(Some(bytes)) => (
                    "passed",
                    if name.ends_with(".cmd") || name.contains("-title") {
                        "File exists".into()
                    } else if String::from_utf8_lossy(&bytes)
                        .contains("# Statusline Studio capture v1")
                    {
                        "Capture v1 supported".into()
                    } else {
                        "Older script: redeploy to enable capture".into()
                    },
                ),
                Ok(None) => ("missing", path.display().to_string()),
                Err(error) => ("failed", error),
            };
            checks.push(DiagnosticCheck {
                name: name.into(),
                status: status.into(),
                detail,
            });
        }
        Ok(checks)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum CaptureAction {
    Start,
    Poll,
    Cancel,
}

#[derive(Serialize, Type)]
pub struct CaptureStatus {
    state: String,
    source: String,
    sample: Option<String>,
    detail: Option<String>,
}

fn epoch() -> Result<u64> {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|time| time.as_secs())
        .map_err(|e| e.to_string())
}

fn directory_exists(path: &Path) -> Result<bool> {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.is_dir() && !meta.file_type().is_symlink() => Ok(true),
        Ok(_) => Err(format!(
            "Expected a regular capture directory: {}",
            path.display()
        )),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(e.to_string()),
    }
}

fn capture_at(config: &Path, cli: Cli, action: CaptureAction) -> Result<CaptureStatus> {
    let _lock = CAPTURE_LOCK.lock().map_err(|e| e.to_string())?;
    let base = config.with_file_name(".statusline-studio-capture");
    directory_exists(&base)?;
    let current = base.join("current.json");
    let mut root = if let Some(bytes) = read_file(&current)? {
        let id: String = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
        let suffix = id
            .strip_prefix("request-")
            .ok_or("Invalid capture request ID")?;
        if suffix.is_empty() || !suffix.bytes().all(|c| c.is_ascii_alphanumeric()) {
            return Err("Invalid capture request ID".into());
        }
        let path = base.join(id);
        directory_exists(&path)?;
        path
    } else {
        base.join("inactive")
    };
    let states = [
        "pending",
        "working",
        "captured",
        "cancelled",
        "expired",
        "failed",
    ];
    if matches!(action, CaptureAction::Start) {
        let config_bytes = read_file(config)?
            .ok_or("Deploy a Statusline Studio configuration before capturing")?;
        let config_text = String::from_utf8_lossy(
            config_bytes
                .strip_prefix(b"\xef\xbb\xbf")
                .unwrap_or(&config_bytes),
        );
        let owned = if cli == Cli::Codex {
            let doc = config_text
                .parse::<toml_edit::DocumentMut>()
                .map_err(|e| e.to_string())?;
            let provider = doc.get("tui").and_then(|t| t.get("status_line_provider"));
            provider
                .and_then(|p| p.get("server"))
                .and_then(toml_edit::Item::as_str)
                == Some("statusline_studio")
                && provider
                    .and_then(|p| p.get("tool"))
                    .and_then(toml_edit::Item::as_str)
                    == Some("codex_statusline")
        } else {
            let doc: Value = serde_json::from_str(&config_text).map_err(|e| e.to_string())?;
            doc["statusLine"]["command"].as_str()
                == Some(
                    wrapper_command(&config.with_file_name("statusline-studio.cmd"), cli)?.as_str(),
                )
        };
        if !owned {
            return Err("The active provider is not Statusline Studio; review and deploy the generated configuration first".into());
        }
        let script = config.with_file_name(if cli == Cli::Codex {
            "statusline_studio_mcp.py"
        } else {
            "statusline-studio.ps1"
        });
        let bytes = read_file(&script)?.ok_or("Deploy the generated script before capturing")?;
        if !String::from_utf8_lossy(&bytes).contains("# Statusline Studio capture v1") {
            return Err("Redeploy the generated script to enable capture v1".into());
        }
        for state in ["pending", "working"] {
            if directory_exists(&root.join(state))? {
                return Err("A capture is already pending; cancel or refresh it first".into());
            }
        }
        // Remove only files created by this protocol. Unknown files prevent removal.
        for state in &states[2..] {
            let path = root.join(state);
            if directory_exists(&path)? {
                for name in ["request.json", "sample.json", "error.txt"] {
                    let file = path.join(name);
                    if read_file(&file)?.is_some() {
                        fs::remove_file(&file).map_err(|e| e.to_string())?;
                    }
                }
                fs::remove_dir(&path).map_err(|e| e.to_string())?;
            }
        }
        if directory_exists(&root)? {
            fs::remove_dir(&root).map_err(|e| e.to_string())?;
        }
        fs::create_dir_all(&base).map_err(|e| e.to_string())?;
        let staging = tempfile::Builder::new()
            .prefix("request-")
            .tempdir_in(&base)
            .map_err(|e| e.to_string())?;
        let id = staging
            .path()
            .file_name()
            .and_then(|name| name.to_str())
            .expect("tempfile name")
            .to_owned();
        let request = json!({ "id": id, "cli": cli.key(), "expires": epoch()? + 120 });
        fs::create_dir(staging.path().join("pending")).map_err(|e| e.to_string())?;
        fs::write(
            staging.path().join("pending/request.json"),
            request.to_string(),
        )
        .map_err(|e| e.to_string())?;
        atomic_write(&current, json!(id).to_string().as_bytes())?;
        root = staging.keep();
    }
    for state in states {
        let path = root.join(state);
        if !directory_exists(&path)? {
            continue;
        }
        let request: Value = serde_json::from_slice(
            &read_file(&path.join("request.json"))?.ok_or("Capture request missing")?,
        )
        .map_err(|e| e.to_string())?;
        let active = state == "pending" || state == "working";
        if active
            && (matches!(action, CaptureAction::Cancel)
                || epoch()?
                    >= request["expires"]
                        .as_u64()
                        .ok_or("Invalid capture expiry")?)
        {
            let target = if matches!(action, CaptureAction::Cancel) {
                "cancelled"
            } else {
                "expired"
            };
            match fs::rename(&path, root.join(target)) {
                Ok(()) => {
                    return Ok(CaptureStatus {
                        state: target.into(),
                        source: cli.key().into(),
                        sample: None,
                        detail: None,
                    })
                }
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
                Err(e) => return Err(e.to_string()),
            }
        }
        let sample = if state == "captured" {
            let bytes = read_file(&path.join("sample.json"))?.ok_or("Capture sample missing")?;
            if bytes.len() as u64 > LIMIT {
                return Err("Capture sample exceeds 256 KiB".into());
            }
            Some(String::from_utf8(bytes).map_err(|e| e.to_string())?)
        } else {
            None
        };
        return Ok(CaptureStatus {
            state: state.into(),
            source: format!(
                "{} / {}",
                cli.key(),
                request["id"].as_str().ok_or("Invalid capture ID")?
            ),
            sample,
            detail: (state == "failed")
                .then(|| "Capture failed; validate the provider payload and retry.".into()),
        });
    }
    Ok(CaptureStatus {
        state: "idle".into(),
        source: cli.key().into(),
        sample: None,
        detail: None,
    })
}

#[tauri::command]
#[specta::specta]
pub fn capture_statusline(
    app: AppHandle,
    cli: Cli,
    action: CaptureAction,
) -> Result<CaptureStatus> {
    let (config, _) = locations(&app, cli)?;
    capture_at(&config, cli, action)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn current_capture(config: &Path) -> std::path::PathBuf {
        let base = config.with_file_name(".statusline-studio-capture");
        let id: String =
            serde_json::from_slice(&fs::read(base.join("current.json")).unwrap()).unwrap();
        base.join(id)
    }

    #[test]
    fn capture_requires_owned_provider_and_supports_cancel_expiry_and_read() {
        let root = tempfile::tempdir().unwrap();
        let config = root.path().join("settings.json");
        fs::write(&config, r#"{"statusLine":{"command":"third-party"}}"#).unwrap();
        fs::write(
            config.with_file_name("statusline-studio.ps1"),
            "# Statusline Studio capture v1",
        )
        .unwrap();
        assert!(capture_at(&config, Cli::Claude, CaptureAction::Start).is_err());
        fs::write(&config, json!({"statusLine":{"command":wrapper_command(&config.with_file_name("statusline-studio.cmd"), Cli::Claude).unwrap()}}).to_string()).unwrap();
        assert_eq!(
            capture_at(&config, Cli::Claude, CaptureAction::Start)
                .unwrap()
                .state,
            "pending"
        );
        assert!(capture_at(&config, Cli::Claude, CaptureAction::Start).is_err());
        assert_eq!(
            capture_at(&config, Cli::Claude, CaptureAction::Cancel)
                .unwrap()
                .state,
            "cancelled"
        );
        assert_eq!(
            capture_at(&config, Cli::Claude, CaptureAction::Poll)
                .unwrap()
                .state,
            "cancelled"
        );
        capture_at(&config, Cli::Claude, CaptureAction::Start).unwrap();
        let capture = current_capture(&config);
        fs::write(
            capture.join("pending/request.json"),
            r#"{"id":"expired","expires":0}"#,
        )
        .unwrap();
        assert_eq!(
            capture_at(&config, Cli::Claude, CaptureAction::Poll)
                .unwrap()
                .state,
            "expired"
        );
        capture_at(&config, Cli::Claude, CaptureAction::Start).unwrap();
        let capture = current_capture(&config);
        fs::rename(capture.join("pending"), capture.join("working")).unwrap();
        assert_eq!(
            capture_at(&config, Cli::Claude, CaptureAction::Cancel)
                .unwrap()
                .state,
            "cancelled"
        );
        capture_at(&config, Cli::Claude, CaptureAction::Start).unwrap();
        let next = current_capture(&config);
        assert_ne!(capture, next);
        assert!(!capture.join("working").exists());
        let capture = next;
        fs::write(
            capture.join("pending/sample.json"),
            r#"{"session_name":"[redacted]"}"#,
        )
        .unwrap();
        fs::rename(capture.join("pending"), capture.join("captured")).unwrap();
        let result = capture_at(&config, Cli::Claude, CaptureAction::Poll).unwrap();
        assert_eq!(result.state, "captured");
        assert_eq!(
            result.sample.as_deref(),
            Some(r#"{"session_name":"[redacted]"}"#)
        );
    }

    #[test]
    #[cfg(windows)]
    fn diagnostic_passes_dimensions_and_rejects_oversized_height() {
        let script = "param([switch]$Diagnostic)\n# Statusline Studio capture v1\n[Console]::Write(\"$env:COLUMNS,$env:LINES\")";
        let result = tauri::async_runtime::block_on(run_statusline_diagnostic(
            Cli::Claude,
            script.into(),
            "{}".into(),
            80,
            24,
        ))
        .unwrap();
        assert!(result.success);
        assert_eq!(result.stdout, "80,24");
        assert!(result.stderr.is_empty());
        assert!(tauri::async_runtime::block_on(run_statusline_diagnostic(
            Cli::Claude,
            script.into(),
            "{}".into(),
            80,
            513
        ))
        .is_err());
    }

    #[test]
    #[cfg(windows)]
    fn diagnostic_runner_reports_failures_and_bounds_time_and_output() {
        let root = tempfile::tempdir().unwrap();
        for (source, expected) in [
            ("[Console]::Write('x' * 300000)", "256 KiB"),
            ("Start-Sleep -Seconds 20", "10 seconds"),
        ] {
            let mut command = Command::new(powershell());
            command.args(["-NoProfile", "-NonInteractive", "-Command", source]);
            assert!(run_bounded(command, b"", root.path())
                .err()
                .unwrap()
                .contains(expected));
        }
        let mut command = Command::new(powershell());
        command.args([
            "-NoProfile",
            "-Command",
            "[Console]::Error.Write('fixture failure'); exit 2",
        ]);
        let result = run_bounded(command, b"", root.path()).unwrap();
        assert!(!result.success);
        assert_eq!(result.stderr, "fixture failure");
        assert!(run_bounded(
            Command::new("statusline-missing-runtime-fixture.exe"),
            b"",
            root.path()
        )
        .is_err());
    }
}
