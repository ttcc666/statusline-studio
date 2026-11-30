use super::Result;
use crate::commands::statusline::Cli;
use serde::Deserialize;
use std::{
    io::Read,
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::atomic::{AtomicBool, Ordering},
    thread,
    time::{Duration, Instant},
};

const LIMIT: u64 = 4 * 1024 * 1024;
const RESOLVER: &str = r#"
$ErrorActionPreference='Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$cli=$env:STUDIO_PLUGIN_CLI
$exe=Get-Command "$cli.exe" -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if ($exe) { @{ executable=$exe.Source; prefix=@() } | ConvertTo-Json -Compress; exit 0 }
if ($cli -eq 'agy') {
  $path=Join-Path $env:LOCALAPPDATA 'agy\bin\agy.exe'
  if (Test-Path -LiteralPath $path -PathType Leaf) { @{ executable=$path; prefix=@() } | ConvertTo-Json -Compress; exit 0 }
}
if ($cli -eq 'codex') {
  $shim=Get-Command codex.cmd -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($shim) {
    $js=Join-Path (Split-Path $shim.Source) 'node_modules\@openai\codex\bin\codex.js'
    if (Test-Path -LiteralPath $js -PathType Leaf) {
      $node=Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1
      @{ executable=$node.Source; prefix=@($js) } | ConvertTo-Json -Compress; exit 0
    }
  }
}
throw "Native CLI executable not found: $cli. Install the CLI and check PATH."
"#;

#[derive(Deserialize)]
pub(super) struct Program {
    pub executable: PathBuf,
    pub prefix: Vec<String>,
}

#[derive(Debug)]
pub(super) struct Output {
    pub stdout: String,
    stderr: String,
    code: Option<i32>,
}

impl Output {
    pub fn success(&self) -> Result<()> {
        if self.code == Some(0) {
            return Ok(());
        }
        let detail = if self.stderr.trim().is_empty() {
            &self.stdout
        } else {
            &self.stderr
        };
        Err(format!(
            "Plugin CLI exited with {:?}: {}",
            self.code,
            detail.chars().take(2048).collect::<String>()
        ))
    }
}

pub(super) fn resolve(cli: Cli, cancelled: &AtomicBool) -> Result<Program> {
    if !cfg!(windows) {
        return Err("Plugin management currently supports Windows only".into());
    }
    let override_key = match cli {
        Cli::Claude => Some("CLAUDE_CONFIG_DIR"),
        Cli::Codex => Some("CODEX_HOME"),
        Cli::Agy => None,
    };
    if let Some(key) = override_key {
        if let Some(path) = std::env::var_os(key).filter(|path| !path.is_empty()) {
            if !PathBuf::from(path).is_absolute() {
                return Err(format!("{key} must be an absolute path"));
            }
        }
    }
    let root = std::env::var_os("SystemRoot").ok_or("SystemRoot is not set")?;
    let mut command =
        Command::new(PathBuf::from(root).join("System32/WindowsPowerShell/v1.0/powershell.exe"));
    command
        .args(["-NoProfile", "-NonInteractive", "-Command", RESOLVER])
        .env("STUDIO_PLUGIN_CLI", cli.key());
    let output = capture(command, cancelled, Duration::from_secs(5), LIMIT)?;
    output.success()?;
    let program: Program =
        serde_json::from_str(output.stdout.trim_start_matches('\u{feff}').trim())
            .map_err(|e| format!("Cannot resolve native CLI: {e}"))?;
    if !program.executable.is_absolute() {
        return Err("CLI executable must be an absolute path".into());
    }
    Ok(program)
}

impl Program {
    pub fn run(&self, args: &[String], cancelled: &AtomicBool) -> Result<Output> {
        let mut command = Command::new(&self.executable);
        command.args(&self.prefix).args(args);
        capture(command, cancelled, Duration::from_secs(120), LIMIT)
    }

    pub fn text(&self, args: &[String], cancelled: &AtomicBool) -> Result<String> {
        let mut command = Command::new(&self.executable);
        command.args(&self.prefix).args(args);
        let output = capture(command, cancelled, Duration::from_secs(30), LIMIT)?;
        output.success()?;
        Ok(output
            .stdout
            .trim_start_matches('\u{feff}')
            .trim()
            .to_owned())
    }
}

pub(super) fn capture(
    mut command: Command,
    cancelled: &AtomicBool,
    timeout: Duration,
    limit: u64,
) -> Result<Output> {
    if cancelled.load(Ordering::SeqCst) {
        return Err("Plugin operation cancelled".into());
    }
    let cwd = tempfile::tempdir().map_err(|e| e.to_string())?;
    let out = tempfile::NamedTempFile::new().map_err(|e| e.to_string())?;
    let err = tempfile::NamedTempFile::new().map_err(|e| e.to_string())?;
    command
        .current_dir(cwd.path())
        .stdin(Stdio::null())
        .env("NO_COLOR", "1")
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdout(out.reopen().map_err(|e| e.to_string())?)
        .stderr(err.reopen().map_err(|e| e.to_string())?);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let mut child = command
        .spawn()
        .map_err(|e| format!("Cannot start plugin CLI: {e}"))?;
    let started = Instant::now();
    let status = loop {
        let sizes = out
            .as_file()
            .metadata()
            .and_then(|o| err.as_file().metadata().map(|e| o.len() + e.len()));
        let failure = match sizes {
            Err(error) => Some(error.to_string()),
            Ok(size) if size > limit => Some("Plugin CLI exceeded the output limit".into()),
            _ if cancelled.load(Ordering::SeqCst) => Some("Plugin operation cancelled; changes may already have been applied. Refresh native state.".into()),
            _ if started.elapsed() > timeout => Some("Plugin CLI timed out; changes may already have been applied. Refresh native state.".into()),
            _ => None,
        };
        if let Some(error) = failure {
            terminate(&mut child)?;
            return Err(error);
        }
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => thread::sleep(Duration::from_millis(25)),
            Err(error) => {
                terminate(&mut child)?;
                return Err(error.to_string());
            }
        }
    };
    let mut stdout = String::new();
    let mut stderr = String::new();
    out.reopen()
        .map_err(|e| e.to_string())?
        .take(limit + 1)
        .read_to_string(&mut stdout)
        .map_err(|e| format!("Invalid CLI stdout: {e}"))?;
    err.reopen()
        .map_err(|e| e.to_string())?
        .take(limit + 1)
        .read_to_string(&mut stderr)
        .map_err(|e| format!("Invalid CLI stderr: {e}"))?;
    if (stdout.len() + stderr.len()) as u64 > limit {
        return Err("Plugin CLI exceeded the output limit".into());
    }
    Ok(Output {
        stdout,
        stderr,
        code: status.code(),
    })
}

fn terminate(child: &mut Child) -> Result<()> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let root = std::env::var_os("SystemRoot").ok_or("SystemRoot is not set")?;
        let status = Command::new(PathBuf::from(root).join("System32/taskkill.exe"))
            .args(["/PID", &child.id().to_string(), "/T", "/F"])
            .creation_flags(0x08000000)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map_err(|e| e.to_string())?;
        if !status.success() && child.try_wait().map_err(|e| e.to_string())?.is_none() {
            return Err("Cannot stop plugin CLI process tree".into());
        }
    }
    #[cfg(not(windows))]
    child.kill().map_err(|e| e.to_string())?;
    child.wait().map_err(|e| e.to_string())?;
    Ok(())
}
