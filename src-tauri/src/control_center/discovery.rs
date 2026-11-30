use super::*;
use std::{
    process::{Command, Stdio},
    time::{Duration, Instant},
};

#[derive(Serialize, Type)]
pub struct ClientVersion {
    pub cli: Cli,
    pub version: Option<String>,
    pub error: Option<String>,
}

pub(crate) fn versions() -> Vec<ClientVersion> {
    CLIS.iter()
        .map(|&cli| match version(cli) {
            Ok(version) => ClientVersion {
                cli,
                version: Some(version),
                error: None,
            },
            Err(error) => ClientVersion {
                cli,
                version: None,
                error: Some(error),
            },
        })
        .collect()
}

fn version(cli: Cli) -> Result<String> {
    if !cfg!(windows) {
        return Err("CLI detection currently supports Windows only".into());
    }
    let executable = match cli {
        Cli::Agy => "$exe=Get-Command agy.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1; if ($exe) { $path=$exe.Source } else { $path=Join-Path $env:LOCALAPPDATA 'agy\\bin\\agy.exe' }",
        Cli::Claude => "$exe=Get-Command claude.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1; $path=$exe.Source",
        Cli::Codex => "$exe=Get-Command codex.exe,codex.cmd -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1; if (!$exe) { throw 'CLI not found' }; $path=$exe.Source",
    };
    let script = format!(
        "$ErrorActionPreference='Stop'; {executable}; & $path --version; exit $LASTEXITCODE"
    );
    let powershell = PathBuf::from(std::env::var_os("SystemRoot").ok_or("SystemRoot is not set")?)
        .join("System32/WindowsPowerShell/v1.0/powershell.exe");
    let output = tempfile::NamedTempFile::new().map_err(|e| e.to_string())?;
    let mut command = Command::new(powershell);
    command
        .args(["-NoProfile", "-NonInteractive", "-Command", &script])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .stdout(output.reopen().map_err(|e| e.to_string())?);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let mut child = command
        .spawn()
        .map_err(|e| format!("Cannot inspect CLI version: {e}"))?;
    let start = Instant::now();
    loop {
        if output
            .as_file()
            .metadata()
            .map_err(|e| e.to_string())?
            .len()
            > 4096
            || start.elapsed() > Duration::from_secs(5)
        {
            child.kill().map_err(|e| e.to_string())?;
            child.wait().map_err(|e| e.to_string())?;
            return Err("Version check exceeded its time or output limit".into());
        }
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            if !status.success() {
                return Err("CLI unavailable; check installation and PATH".into());
            }
            let result =
                std::fs::read_to_string(output.path()).map_err(|_| "Invalid CLI version output")?;
            let result = result.trim_start_matches('\u{feff}').trim().to_string();
            if result.is_empty() || result.len() > 256 {
                return Err("Unexpected CLI version output".into());
            }
            return Ok(result);
        }
        std::thread::sleep(Duration::from_millis(25));
    }
}
