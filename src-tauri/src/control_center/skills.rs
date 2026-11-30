use super::*;
use crate::config_deployment::{io_at, read_file};
use std::{
    fs,
    path::{Component, Path},
};

pub(super) const MAX_FILES: usize = 2048;
const MAX_BYTES: usize = 16 * 1024 * 1024;

/// Reject Windows junctions as well as symlinks, including in parent directories.
pub(super) fn safe_path(path: &Path) -> Result<()> {
    if !path.is_absolute() || path.components().any(|c| matches!(c, Component::ParentDir)) {
        return Err("Expected an absolute path without parent traversal".into());
    }
    for ancestor in path.ancestors() {
        match fs::symlink_metadata(ancestor) {
            Ok(meta) => {
                let mut link = meta.file_type().is_symlink();
                #[cfg(windows)]
                {
                    use std::os::windows::fs::MetadataExt;
                    link |= meta.file_attributes() & 0x400 != 0;
                }
                if link {
                    return Err(format!(
                        "Linked paths are read-only: {}",
                        ancestor.display()
                    ));
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return io_at(ancestor, Err(e)),
        }
    }
    Ok(())
}

pub(super) fn valid_name(name: &str) -> Result<()> {
    let stem = name
        .split('.')
        .next()
        .unwrap_or_default()
        .to_ascii_uppercase();
    if name.is_empty()
        || name.len() > 64
        || name.starts_with(['-', '.'])
        || name.ends_with(['.', ' '])
        || !name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
        || matches!(
            stem.as_str(),
            "CON"
                | "PRN"
                | "AUX"
                | "NUL"
                | "COM1"
                | "COM2"
                | "COM3"
                | "COM4"
                | "COM5"
                | "COM6"
                | "COM7"
                | "COM8"
                | "COM9"
                | "LPT1"
                | "LPT2"
                | "LPT3"
                | "LPT4"
                | "LPT5"
                | "LPT6"
                | "LPT7"
                | "LPT8"
                | "LPT9"
        )
    {
        return Err("Resource name must be 1-64 safe filename characters (letters, digits, dash, underscore, dot)".into());
    }
    Ok(())
}

pub(super) fn snapshot(path: &Path) -> Result<Option<Files>> {
    safe_path(path)?;
    match fs::symlink_metadata(path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return io_at(path, Err(e)),
        Ok(meta) if !meta.is_dir() => {
            return Err(format!("Expected a skill directory: {}", path.display()))
        }
        Ok(_) => {}
    }
    let mut files = Files::new();
    let mut stack = vec![(path.to_path_buf(), 0usize)];
    let mut size = 0usize;
    let mut count = 0usize;
    while let Some((folder, depth)) = stack.pop() {
        if depth > 32 {
            return Err("Skill directory nesting exceeds 32 levels".into());
        }
        for entry in io_at(&folder, fs::read_dir(&folder))? {
            let entry = io_at(&folder, entry)?;
            let full = entry.path();
            safe_path(&full)?;
            let meta = io_at(&full, fs::symlink_metadata(&full))?;
            count += 1;
            if count > MAX_FILES {
                return Err("Skill exceeds 2048 entries".into());
            }
            let relative = full.strip_prefix(path).expect("walk remains inside root");
            let key = relative
                .to_str()
                .ok_or("Skill paths must be UTF-8")?
                .replace('\\', "/");
            validate_relative(&key)?;
            if files.keys().any(|k| k.eq_ignore_ascii_case(&key)) {
                return Err("Duplicate case-insensitive skill path".into());
            }
            if meta.is_dir() {
                files.insert(key, None);
                stack.push((full, depth + 1));
            } else if meta.is_file() {
                if meta.len() > MAX_BYTES as u64 {
                    return Err("Skill exceeds 16 MiB".into());
                }
                let bytes = read_file(&full)?.ok_or("Skill changed while importing")?;
                size += bytes.len();
                if size > MAX_BYTES {
                    return Err("Skill exceeds 16 MiB".into());
                }
                files.insert(key, Some(bytes));
            } else {
                return Err("Only regular skill files and directories can be imported".into());
            }
        }
    }
    Ok(Some(files))
}

fn validate_relative(path: &str) -> Result<()> {
    if path.is_empty()
        || path.contains(['\\', ':', '\0'])
        || Path::new(path)
            .components()
            .any(|p| !matches!(p, Component::Normal(_)))
        || path
            .split('/')
            .any(|p| p.is_empty() || p == "." || p == ".." || p.ends_with(['.', ' ']))
    {
        return Err("Unsafe relative skill path".into());
    }
    Ok(())
}

pub(super) fn validate(files: &Files) -> Result<()> {
    let bytes = files
        .get("SKILL.md")
        .and_then(Option::as_ref)
        .ok_or("Select a folder containing SKILL.md")?;
    if bytes.len() > 512 * 1024 {
        return Err("SKILL.md exceeds 512 KiB".into());
    }
    let text = std::str::from_utf8(bytes)
        .map_err(|_| "SKILL.md must use UTF-8")?
        .trim_start_matches('\u{feff}');
    let mut lines = text.lines();
    if lines.next() != Some("---") {
        return Err("SKILL.md must start with YAML frontmatter".into());
    }
    let mut name = false;
    let mut description = false;
    let mut closed = false;
    for line in lines {
        if line == "---" {
            closed = true;
            break;
        }
        if let Some(value) = line.strip_prefix("name:") {
            name = !value.trim().is_empty();
        }
        if let Some(value) = line.strip_prefix("description:") {
            description = !value.trim().is_empty();
        }
    }
    if !closed || !name || !description {
        return Err("SKILL.md needs name and description in a closed frontmatter block".into());
    }
    Ok(())
}

pub(super) fn replace(path: &Path, files: Option<&Files>) -> Result<()> {
    safe_path(path)?;
    let parent = path.parent().ok_or("Skill target has no parent")?;
    io_at(parent, fs::create_dir_all(parent))?;
    let staging = tempfile::Builder::new()
        .prefix(".studio-skill-")
        .tempdir_in(parent)
        .map_err(|e| e.to_string())?;
    let prepared = staging.path().join("new");
    let original = staging.path().join("old");
    if let Some(files) = files {
        io_at(&prepared, fs::create_dir(&prepared))?;
        for (relative, bytes) in files {
            validate_relative(relative)?;
            let destination = prepared.join(relative);
            match bytes {
                Some(bytes) => crate::config_deployment::atomic_write(&destination, bytes)?,
                None => io_at(&destination, fs::create_dir_all(&destination))?,
            }
        }
    }
    let exists = path.try_exists().map_err(|e| e.to_string())?;
    if exists {
        io_at(path, fs::rename(path, &original))?;
    }
    if files.is_some() {
        if let Err(error) = fs::rename(&prepared, path) {
            if exists {
                if let Err(recovery) = fs::rename(&original, path) {
                    let retained = staging.keep();
                    return Err(format!("Skill publish failed: {error}; restore failed: {recovery}; original retained at {}",retained.display()));
                }
            }
            return Err(format!("Skill publish failed: {error}"));
        }
    }
    Ok(())
}
