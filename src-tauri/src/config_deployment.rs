//! Atomic file transactions shared by statusline and provider deployment.
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::{self, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};
use tempfile::NamedTempFile;

pub(crate) type Result<T> = std::result::Result<T, String>;
pub(crate) static CONFIG_LOCK: Mutex<()> = Mutex::new(());

pub(crate) fn target_directory(data: &Path, config: &Path) -> PathBuf {
    let hash = config
        .to_string_lossy()
        .bytes()
        .fold(0xcbf29ce484222325u64, |hash, byte| {
            (hash ^ u64::from(byte)).wrapping_mul(0x100000001b3)
        });
    data.join("targets").join(format!("{hash:016x}"))
}

#[derive(Clone, Serialize, Deserialize)]
pub(crate) struct FileChange {
    pub(crate) path: PathBuf,
    pub(crate) before: Option<Vec<u8>>,
    pub(crate) after: Vec<u8>,
}

pub(crate) fn io_at<T>(path: &Path, result: io::Result<T>) -> Result<T> {
    result.map_err(|error| format!("{}: {error}", path.display()))
}

pub(crate) fn read_file(path: &Path) -> Result<Option<Vec<u8>>> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.is_file() && !metadata.file_type().is_symlink() => {
            io_at(path, fs::read(path)).map(Some)
        }
        Ok(_) => Err(format!("Expected a regular file: {}", path.display())),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => io_at(path, Err(error)),
    }
}

pub(crate) fn atomic_write(path: &Path, bytes: &[u8]) -> Result<()> {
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

pub(crate) fn check_snapshot(files: &[FileChange], applied: bool) -> Result<()> {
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

pub(crate) fn commit_files(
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
