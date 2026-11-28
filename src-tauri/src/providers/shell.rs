use crate::config_deployment::Result;
use std::{
    path::PathBuf,
    process::{Command, Stdio},
    time::{Duration, Instant},
};

pub(super) fn powershell() -> PathBuf {
    PathBuf::from(std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into()))
        .join("System32/WindowsPowerShell/v1.0/powershell.exe")
}

// Local discovery only. Bound runtime/output and never surface command output on failure.
fn information(mut command: Command) -> Result<String> {
    let output = tempfile::NamedTempFile::new().map_err(|e| e.to_string())?;
    command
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
        .map_err(|e| format!("Cannot run CLI discovery: {e}"))?;
    let started = Instant::now();
    loop {
        let oversized = output
            .as_file()
            .metadata()
            .map_err(|e| e.to_string())?
            .len()
            > 16384;
        if oversized || started.elapsed() > Duration::from_secs(5) {
            child.kill().map_err(|e| e.to_string())?;
            child.wait().map_err(|e| e.to_string())?;
            return Err("CLI discovery exceeded its time or output limit".into());
        }
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            if !status.success() {
                return Err("CLI discovery failed; check the installed executable".into());
            }
            return std::fs::read_to_string(output.path())
                .map(|s| s.trim_start_matches('\u{feff}').trim().to_owned())
                .map_err(|_| "Invalid CLI discovery output".into());
        }
        std::thread::sleep(Duration::from_millis(25));
    }
}

pub(super) fn check_codex_version(version: &str) -> Result<()> {
    let number = version
        .strip_prefix("codex-cli ")
        .ok_or("Cannot identify Codex CLI version")?;
    let parts: Vec<u32> = number
        .split('.')
        .map(str::parse)
        .collect::<std::result::Result<_, _>>()
        .map_err(|_| "Cannot identify Codex CLI version")?;
    // Conservative support floor: this is the version exercised by our isolated helper probe.
    if parts.len() != 3 || parts.as_slice() < [0, 172, 0].as_slice() {
        return Err(
            "Custom providers require Codex CLI 0.172.0 or newer; update Codex and review again"
                .into(),
        );
    }
    Ok(())
}

pub(super) fn check_codex() -> Result<()> {
    let mut command = Command::new(powershell());
    command.args(["-NoProfile", "-NonInteractive", "-Command", "$ErrorActionPreference='Stop'; $exe=Get-Command codex.exe,codex.cmd -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1; if (!$exe) { throw 'Codex CLI is missing' }; & $exe.Source --version; exit $LASTEXITCODE"]);
    check_codex_version(&information(command)?)
}

pub(super) fn env_file(bytes: &[u8], key: Option<&str>, url: &str) -> Result<Vec<u8>> {
    let bom = bytes.starts_with(b"\xef\xbb\xbf");
    let text = std::str::from_utf8(bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes))
        .map_err(|_| "Invalid .agy_env encoding")?;
    let newline = if text.contains("\r\n") || text.is_empty() {
        "\r\n"
    } else {
        "\n"
    };
    let entries = [
        ("GEMINI_API_KEY", key.map(|key| format!("\"{key}\""))),
        // An explicit empty value clears a previous URL in the documented launcher.
        ("GOOGLE_GEMINI_BASE_URL", key.map(|_| url.to_owned())),
    ];
    let mut found = [false; 2];
    let mut output = String::new();
    for line in text.split_inclusive('\n') {
        let content = line.trim_end_matches(['\r', '\n']);
        let ending = &line[content.len()..];
        let entry = content.split_once('=').and_then(|(name, value)| {
            entries
                .iter()
                .position(|(target, _)| name.trim() == *target)
                .map(|index| (index, name, value))
        });
        if let Some((index, name, value)) = entry {
            if found[index] {
                return Err("Duplicate key in .agy_env; review it before applying".into());
            }
            found[index] = true;
            if let Some(replacement) = &entries[index].1 {
                if value == replacement {
                    output.push_str(line);
                } else {
                    output.push_str(&format!("{name}={replacement}{ending}"));
                }
            }
        } else {
            output.push_str(line);
        }
    }
    for (index, (name, value)) in entries.iter().enumerate() {
        if let Some(value) = value {
            if !found[index] {
                if !output.is_empty() && !output.ends_with('\n') {
                    output.push_str(newline);
                }
                output.push_str(&format!("{name}={value}{newline}"));
            }
        }
    }
    let mut result = if bom || bytes.is_empty() {
        b"\xef\xbb\xbf".to_vec()
    } else {
        vec![]
    };
    result.extend_from_slice(output.as_bytes());
    Ok(result)
}
