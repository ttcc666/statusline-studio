use super::*;
use crate::config_deployment::{atomic_write, io_at, read_file};
use std::{
    fs,
    path::Path,
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};

#[derive(Clone, PartialEq, Serialize, Deserialize)]
enum Installed {
    Mcp(serde_json::Value),
    Skill(Files),
}

#[derive(Clone, PartialEq, Serialize, Deserialize)]
pub(super) struct Binding {
    pub resource_id: String,
    pub cli: Cli,
    pub name: String,
    path: PathBuf,
    installed: Installed,
}

impl Binding {
    pub(super) fn kind(&self) -> ResourceKind {
        match self.installed {
            Installed::Mcp(_) => ResourceKind::Mcp,
            Installed::Skill(_) => ResourceKind::Skill,
        }
    }
}

#[derive(Default, Clone, Serialize, Deserialize)]
pub(super) struct State {
    pub bindings: Vec<Binding>,
    pub last_backup: Option<String>,
}

#[derive(Clone, Serialize, Deserialize)]
enum Patch {
    File {
        path: PathBuf,
        before: Option<Vec<u8>>,
        after: Option<Vec<u8>>,
    },
    Directory {
        path: PathBuf,
        before: Option<Files>,
        after: Option<Files>,
    },
}

impl Patch {
    fn path(&self) -> &Path {
        match self {
            Self::File { path, .. } | Self::Directory { path, .. } => path,
        }
    }

    fn matches(&self, applied: bool) -> Result<bool> {
        skills::safe_path(self.path())?;
        match self {
            Self::File {
                path,
                before,
                after,
            } => Ok(read_file(path)?.as_ref()
                == if applied {
                    after.as_ref()
                } else {
                    before.as_ref()
                }),
            Self::Directory {
                path,
                before,
                after,
            } => Ok(skills::snapshot(path)?.as_ref()
                == if applied {
                    after.as_ref()
                } else {
                    before.as_ref()
                }),
        }
    }

    fn check(&self, applied: bool) -> Result<()> {
        if !self.matches(applied)? {
            return Err(format!(
                "Changed outside the control center; review again: {}",
                self.path().display()
            ));
        }
        Ok(())
    }

    fn write(&self, applied: bool) -> Result<()> {
        skills::safe_path(self.path())?;
        match self {
            Self::File {
                path,
                before,
                after,
            } => {
                let bytes = if applied { after } else { before };
                match bytes {
                    Some(bytes) => atomic_write(path, bytes),
                    None => io_at(path, fs::remove_file(path)),
                }
            }
            Self::Directory {
                path,
                before,
                after,
            } => skills::replace(
                path,
                if applied {
                    after.as_ref()
                } else {
                    before.as_ref()
                },
            ),
        }
    }

    fn reversed(&self) -> Self {
        match self {
            Self::File {
                path,
                before,
                after,
            } => Self::File {
                path: path.clone(),
                before: after.clone(),
                after: before.clone(),
            },
            Self::Directory {
                path,
                before,
                after,
            } => Self::Directory {
                path: path.clone(),
                before: after.clone(),
                after: before.clone(),
            },
        }
    }
}

#[derive(Clone, Serialize, Deserialize)]
struct Backup {
    locations: Locations,
    patches: Vec<Patch>,
    changes: Vec<ControlChange>,
}

struct Prepared {
    id: u32,
    catalog: Option<Vec<u8>>,
    checks: Vec<Patch>,
    backup: Backup,
    backup_name: Option<String>,
    recovering: bool,
}

#[derive(Default)]
pub(crate) struct ControlDeploymentState(Mutex<(u32, Option<Prepared>)>);

pub(super) fn state(loc: &Locations) -> Result<State> {
    Ok(store::read(&loc.state_dir().join("state.bin"))?.unwrap_or_default())
}

pub(super) fn matches_resource(binding: &Binding, resource: &Resource) -> Result<bool> {
    Ok(match (&binding.installed, &resource.payload) {
        (Installed::Mcp(installed), Payload::Mcp { data }) => {
            *installed == mcp::native(data, binding.cli)?
        }
        (Installed::Skill(installed), Payload::Skill { files, .. }) => installed == files,
        _ => false,
    })
}

pub(super) fn matches_binding(loc: &Locations, binding: &Binding) -> Result<bool> {
    let target = loc.target(binding.cli);
    match &binding.installed {
        Installed::Mcp(value) => {
            if binding.path != target.mcp {
                return Ok(false);
            }
            skills::safe_path(&target.mcp)?;
            Ok(
                mcp::Document::parse(binding.cli, read_file(&target.mcp)?.as_deref())?
                    .entries()?
                    .get(&binding.name)
                    == Some(value),
            )
        }
        Installed::Skill(files) => Ok(binding.path == target.skills.join(&binding.name)
            && skills::snapshot(&binding.path)?.as_ref() == Some(files)),
    }
}

pub(crate) fn preview(loc: &Locations, pending: &ControlDeploymentState) -> Result<ControlPlan> {
    let mut slot = pending.0.lock().map_err(|e| e.to_string())?;
    slot.1 = None;
    loc.validate_layout()?;
    if loc
        .state_dir()
        .join("pending.bin")
        .try_exists()
        .map_err(|e| e.to_string())?
    {
        return Err("Recover the interrupted deployment first".into());
    }
    let catalog_bytes = read_file(&loc.data.join("catalog.bin"))?;
    let catalog = store::load(loc)?;
    if !projects::recovery_scopes(loc, &catalog)?.is_empty() {
        return Err("Recover interrupted deployments before synchronizing".into());
    }
    for resource in &catalog.resources {
        loc.validate_targets(resource.kind(), resource.targets_for(loc))?;
        if resource.kind() == ResourceKind::Mcp {
            mcp::validate_name(&resource.name, resource.targets_for(loc))?;
        }
    }
    let state_before = read_file(&loc.state_dir().join("state.bin"))?;
    let previous = state(loc)?;
    for binding in &previous.bindings {
        if !matches_binding(loc, binding)? {
            return Err(format!(
                "Managed resource changed or moved: {} ({})",
                binding.name,
                binding.cli.key()
            ));
        }
    }
    let mut next = State::default();
    let mut patches = vec![];
    let mut checks = vec![];
    let mut changes = vec![];
    let mut plaintext_credentials = false;
    for target in &loc.targets {
        let active = catalog
            .resources
            .iter()
            .filter(|r| r.targets_for(loc).contains(&target.cli))
            .collect::<Vec<_>>();
        let old = previous
            .bindings
            .iter()
            .filter(|b| b.cli == target.cli)
            .collect::<Vec<_>>();
        if active.iter().any(|r| r.kind() == ResourceKind::Mcp)
            || old.iter().any(|b| b.kind() == ResourceKind::Mcp)
        {
            skills::safe_path(&target.mcp)?;
            let before = read_file(&target.mcp)?;
            let mut doc = mcp::Document::parse(target.cli, before.as_deref())?;
            let entries = doc.entries()?;
            let mut native_changed = false;
            for binding in old.iter().filter(|b| b.kind() == ResourceKind::Mcp) {
                if !active.iter().any(|r| r.id == binding.resource_id) {
                    doc.set(&binding.name, None)?;
                    native_changed = true;
                    changes.push(change(
                        target.cli,
                        &binding.name,
                        ResourceKind::Mcp,
                        &target.mcp,
                        "remove",
                        1,
                    ));
                }
            }
            for resource in &active {
                let Payload::Mcp { data } = &resource.payload else {
                    continue;
                };
                let value = mcp::native(data, target.cli)?;
                let current = entries.get(&resource.name);
                let managed = old.iter().any(|b| b.resource_id == resource.id);
                let imported = data.native.get(target.cli.key()) == current && current.is_some();
                if !managed && current.is_some_and(|v| v != &value) && !imported {
                    return Err(format!(
                        "Unmanaged MCP name collision: {} ({})",
                        resource.name,
                        target.cli.key()
                    ));
                }
                let changed = current != Some(&value);
                if changed {
                    doc.set(&resource.name, Some(&value))?;
                    native_changed = true;
                }
                if changed || !managed {
                    changes.push(change(
                        target.cli,
                        &resource.name,
                        ResourceKind::Mcp,
                        &target.mcp,
                        if current.is_none() {
                            "install"
                        } else if managed {
                            "update"
                        } else {
                            "adopt"
                        },
                        1,
                    ));
                }
                plaintext_credentials |= !data.env.is_empty() || !data.headers.is_empty();
                next.bindings.push(Binding {
                    resource_id: resource.id.clone(),
                    cli: target.cli,
                    name: resource.name.clone(),
                    path: target.mcp.clone(),
                    installed: Installed::Mcp(value),
                });
            }
            let after = if native_changed {
                Some(doc.bytes()?)
            } else {
                before.clone()
            };
            checks.push(Patch::File {
                path: target.mcp.clone(),
                before: before.clone(),
                after: before.clone(),
            });
            if after != before {
                patches.push(Patch::File {
                    path: target.mcp.clone(),
                    before,
                    after,
                });
            }
        }
        for binding in old.iter().filter(|b| b.kind() == ResourceKind::Skill) {
            if loc.project.is_some() && target.cli == Cli::Codex {
                continue;
            }
            if !active.iter().any(|r| r.id == binding.resource_id) {
                let before = skills::snapshot(&binding.path)?;
                patches.push(Patch::Directory {
                    path: binding.path.clone(),
                    before,
                    after: None,
                });
                changes.push(change(
                    target.cli,
                    &binding.name,
                    ResourceKind::Skill,
                    &binding.path,
                    "remove",
                    1,
                ));
            }
        }
        for resource in &active {
            let Payload::Skill { files, .. } = &resource.payload else {
                continue;
            };
            let path = target.skills.join(&resource.name);
            if loc.project.is_some() && target.cli == Cli::Codex {
                next.bindings.push(Binding {
                    resource_id: resource.id.clone(),
                    cli: target.cli,
                    name: resource.name.clone(),
                    path,
                    installed: Installed::Skill(files.clone()),
                });
                continue;
            }
            let before = skills::snapshot(&path)?;
            let managed = old.iter().any(|b| b.resource_id == resource.id);
            if !managed && before.as_ref().is_some_and(|v| v != files) {
                return Err(format!(
                    "Unmanaged skill name collision: {} ({})",
                    resource.name,
                    target.cli.key()
                ));
            }
            let changed = before.as_ref() != Some(files);
            if changed || !managed {
                changes.push(change(
                    target.cli,
                    &resource.name,
                    ResourceKind::Skill,
                    &path,
                    if before.is_none() {
                        "install"
                    } else if managed {
                        "update"
                    } else {
                        "adopt"
                    },
                    files.values().filter(|v| v.is_some()).count() as u32,
                ));
            }
            checks.push(Patch::Directory {
                path: path.clone(),
                before: before.clone(),
                after: before.clone(),
            });
            if changed {
                patches.push(Patch::Directory {
                    path: path.clone(),
                    before,
                    after: Some(files.clone()),
                });
            }
            next.bindings.push(Binding {
                resource_id: resource.id.clone(),
                cli: target.cli,
                name: resource.name.clone(),
                path,
                installed: Installed::Skill(files.clone()),
            });
        }
    }
    let changed_state = next.bindings != previous.bindings;
    let backup_name = if changed_state || !patches.is_empty() {
        let time = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(|e| e.to_string())?
            .as_nanos();
        let name = format!("backup-{time}.bin");
        next.last_backup = Some(name.clone());
        patches.push(Patch::File {
            path: loc.state_dir().join("state.bin"),
            before: state_before.clone(),
            after: Some(store::encode(&next)?),
        });
        Some(name)
    } else {
        None
    };
    checks.push(Patch::File {
        path: loc.state_dir().join("state.bin"),
        before: state_before.clone(),
        after: state_before,
    });
    slot.0 = slot.0.checked_add(1).ok_or("Preview ID limit reached")?;
    let id = slot.0;
    slot.1 = Some(Prepared {
        id,
        catalog: catalog_bytes,
        checks,
        backup: Backup {
            locations: loc.clone(),
            patches,
            changes: changes.clone(),
        },
        backup_name,
        recovering: false,
    });
    Ok(ControlPlan {
        id,
        project: loc.project.clone(),
        changes,
        restoring: false,
        plaintext_credentials,
    })
}

fn change(
    cli: Cli,
    name: &str,
    kind: ResourceKind,
    path: &Path,
    action: &str,
    files: u32,
) -> ControlChange {
    ControlChange {
        cli,
        name: name.into(),
        kind,
        path: path.display().to_string(),
        action: action.into(),
        files,
    }
}

pub(crate) fn restore_preview(
    loc: &Locations,
    pending: &ControlDeploymentState,
) -> Result<ControlPlan> {
    let mut slot = pending.0.lock().map_err(|e| e.to_string())?;
    slot.1 = None;
    let recovery: Option<Backup> = store::read(&loc.state_dir().join("pending.bin"))?;
    let recovering = recovery.is_some();
    let backup = if let Some(backup) = recovery {
        backup
    } else {
        let name = state(loc)?
            .last_backup
            .ok_or("No deployment backup is available")?;
        if !name.starts_with("backup-")
            || !name
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'.'))
        {
            return Err("Invalid backup name".into());
        }
        store::read::<Backup>(&loc.state_dir().join(name))?.ok_or("Deployment backup is missing")?
    };
    if backup.locations != *loc {
        return Err("Configuration roots changed; restore using the original roots".into());
    }
    let mut patches = vec![];
    let mut checks = vec![];
    for patch in backup.patches.iter().rev() {
        if recovering && patch.matches(false)? {
            // A crash can happen before a patch is written. Keep checking these too.
            checks.push(patch.clone());
        } else {
            patch.check(true)?;
            patches.push(patch.reversed());
        }
    }
    let catalog = store::load(loc)?;
    for patch in &patches {
        if let Patch::File {
            path,
            after: Some(bytes),
            ..
        } = patch
        {
            if *path == loc.state_dir().join("state.bin") {
                let restored: State =
                    serde_json::from_slice(&crate::protected_storage::unprotect(bytes)?)
                        .map_err(|_| "Invalid state backup")?;
                if restored
                    .bindings
                    .iter()
                    .any(|b| !catalog.resources.iter().any(|r| r.id == b.resource_id))
                {
                    return Err(
                        "A previously deployed resource was deleted; re-import it before restoring"
                            .into(),
                    );
                }
            }
        }
    }
    let changes = backup
        .changes
        .iter()
        .map(|c| ControlChange {
            action: "restore".into(),
            ..c.clone()
        })
        .collect::<Vec<_>>();
    slot.0 = slot.0.checked_add(1).ok_or("Preview ID limit reached")?;
    let id = slot.0;
    slot.1 = Some(Prepared {
        id,
        catalog: read_file(&loc.data.join("catalog.bin"))?,
        checks,
        backup: Backup {
            locations: loc.clone(),
            patches,
            changes: changes.clone(),
        },
        backup_name: None,
        recovering,
    });
    Ok(ControlPlan {
        id,
        project: loc.project.clone(),
        changes,
        restoring: true,
        plaintext_credentials: false,
    })
}

fn commit(patches: &[Patch]) -> Result<()> {
    for (index, patch) in patches.iter().enumerate() {
        if let Err(error) = patch.check(false).and_then(|()| patch.write(true)) {
            let mut failures = vec![];
            for previous in patches[..index].iter().rev() {
                if let Err(recovery) = previous.check(true).and_then(|()| previous.write(false)) {
                    failures.push(recovery);
                }
            }
            return Err(if failures.is_empty() {
                error
            } else {
                format!("{error}; recovery failed: {}", failures.join("; "))
            });
        }
    }
    Ok(())
}

pub(crate) fn apply(loc: &Locations, id: u32, pending: &ControlDeploymentState) -> Result<()> {
    let prepared = pending
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .1
        .take()
        .filter(|p| p.id == id)
        .ok_or("Preview expired; review again")?;
    if prepared.backup.locations != *loc
        || prepared.catalog != read_file(&loc.data.join("catalog.bin"))?
    {
        return Err("Resources or target paths changed; review again".into());
    }
    for patch in &prepared.checks {
        patch.check(false)?;
    }
    for patch in &prepared.backup.patches {
        patch.check(false)?;
    }
    if prepared.backup.patches.is_empty() && !prepared.recovering {
        return Ok(());
    }
    let journal = loc.state_dir().join("pending.bin");
    if !prepared.recovering {
        if journal.try_exists().map_err(|e| e.to_string())? {
            return Err("Recover the interrupted deployment first".into());
        }
        let bytes = store::encode(&prepared.backup)?;
        if let Some(name) = &prepared.backup_name {
            atomic_write(&loc.state_dir().join(name), &bytes)?;
        }
        atomic_write(&journal, &bytes)?;
    }
    // Retain the journal on any error, including failed compensation. Recovery is explicit.
    commit(&prepared.backup.patches)?;
    io_at(&journal, fs::remove_file(&journal))
}

#[cfg(all(test, windows))]
#[path = "deployment_tests.rs"]
mod tests;
