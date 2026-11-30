use super::*;
use crate::control_center::tests::{http, locations};
use std::{fs::OpenOptions, os::windows::fs::OpenOptionsExt};
use tempfile::TempDir;

#[test]
fn locked_client_rolls_back_earlier_writes_and_retains_recoverable_journal() {
    let temp = TempDir::new().unwrap();
    let loc = locations(&temp);
    let pending = ControlDeploymentState::default();
    let source = temp.path().join("lock-test");
    atomic_write(
        &source.join("SKILL.md"),
        b"---\nname: lock-test\ndescription: test\n---\noriginal",
    )
    .unwrap();
    let skill = store::import_skill(&loc, &source, None, None, vec![Cli::Agy]).unwrap();
    let mcp = store::save_mcp(&loc, http("docs")).unwrap();
    let plan = preview(&loc, &pending).unwrap();
    apply(&loc, plan.id, &pending).unwrap();
    let original_mcp = read_file(&loc.target(Cli::Agy).mcp).unwrap();
    let original_state = read_file(&loc.data.join("state.bin")).unwrap();
    let mut request = http("docs");
    request.id = Some(mcp);
    request.revision = Some(1);
    request.config.url = "https://example.com/updated".into();
    store::save_mcp(&loc, request).unwrap();
    atomic_write(
        &source.join("SKILL.md"),
        b"---\nname: lock-test\ndescription: test\n---\nupdated",
    )
    .unwrap();
    store::import_skill(&loc, &source, Some(&skill), Some(1), vec![Cli::Agy]).unwrap();
    let target = loc.target(Cli::Agy).skills.join("lock-test");
    let original_skill = skills::snapshot(&target).unwrap();
    // Allow inspection but deny replacement, like a client holding its config file open.
    let lock = OpenOptions::new()
        .read(true)
        .share_mode(1)
        .open(&loc.target(Cli::Claude).mcp)
        .unwrap();
    let plan = preview(&loc, &pending).unwrap();
    assert!(apply(&loc, plan.id, &pending).is_err());
    assert_eq!(read_file(&loc.target(Cli::Agy).mcp).unwrap(), original_mcp);
    assert_eq!(
        read_file(&loc.data.join("state.bin")).unwrap(),
        original_state
    );
    assert_eq!(skills::snapshot(&target).unwrap(), original_skill);
    assert!(store::inspect(&loc).unwrap().recovery_pending);
    assert!(store::save_mcp(&loc, http("blocked")).is_err());
    drop(lock);
    let recovery = restore_preview(&loc, &pending).unwrap();
    apply(&loc, recovery.id, &pending).unwrap();
    assert!(!loc.data.join("pending.bin").exists());
    let retry = preview(&loc, &pending).unwrap();
    apply(&loc, retry.id, &pending).unwrap();
    assert!(
        String::from_utf8(read_file(&target.join("SKILL.md")).unwrap().unwrap())
            .unwrap()
            .ends_with("updated")
    );
}

#[test]
fn interrupted_batch_recovers_written_patches_and_preserves_external_changes() {
    let temp = TempDir::new().unwrap();
    let loc = locations(&temp);
    let pending = ControlDeploymentState::default();
    store::save_mcp(&loc, http("docs")).unwrap();
    preview(&loc, &pending).unwrap();
    let prepared = pending.0.lock().unwrap().1.take().unwrap();
    atomic_write(
        &loc.data.join("pending.bin"),
        &store::encode(&prepared.backup).unwrap(),
    )
    .unwrap();
    // Simulate a process exit after one of the three client files was written.
    prepared.backup.patches[0].write(true).unwrap();
    assert!(loc.target(Cli::Agy).mcp.is_file());
    assert!(!loc.target(Cli::Claude).mcp.exists());
    let recovery = restore_preview(&loc, &pending).unwrap();
    let external = b"{\"external\":true}";
    atomic_write(&loc.target(Cli::Agy).mcp, external).unwrap();
    assert!(apply(&loc, recovery.id, &pending).is_err());
    assert_eq!(
        read_file(&loc.target(Cli::Agy).mcp).unwrap().unwrap(),
        external
    );
    assert!(loc.data.join("pending.bin").exists());
    assert!(restore_preview(&loc, &pending).is_err());
    prepared.backup.patches[0].write(true).unwrap();
    let recovery = restore_preview(&loc, &pending).unwrap();
    apply(&loc, recovery.id, &pending).unwrap();
    for cli in CLIS {
        assert!(!loc.target(cli).mcp.exists());
    }
    assert!(!loc.data.join("pending.bin").exists());
    assert!(store::inspect(&loc).unwrap().resources[0]
        .statuses
        .iter()
        .all(|s| s.state == "pending"));
}

#[test]
fn project_crash_recovery_leaves_other_scopes_byte_identical() {
    let temp = TempDir::new().unwrap();
    let global = locations(&temp);
    let root = temp.path().join("Project A");
    fs::create_dir_all(&root).unwrap();
    let project = projects::register(&global, &root).unwrap();
    let loc = projects::scoped(&global, Some(&project.id)).unwrap();
    let pending = ControlDeploymentState::default();
    let id = store::save_mcp(&global, http("docs")).unwrap();
    let plan = preview(&global, &pending).unwrap();
    apply(&global, plan.id, &pending).unwrap();
    let originals: Vec<_> = global
        .targets
        .iter()
        .map(|t| read_file(&t.mcp).unwrap())
        .collect();
    let original_state = read_file(&global.state_dir().join("state.bin")).unwrap();
    store::set_targets(&loc, &id, 1, CLIS.to_vec()).unwrap();
    preview(&loc, &pending).unwrap();
    let prepared = pending.0.lock().unwrap().1.take().unwrap();
    atomic_write(
        &loc.state_dir().join("pending.bin"),
        &store::encode(&prepared.backup).unwrap(),
    )
    .unwrap();
    prepared.backup.patches[0].write(true).unwrap();
    assert!(store::save_mcp(&global, http("blocked")).is_err());
    let recovery = restore_preview(&loc, &pending).unwrap();
    apply(&loc, recovery.id, &pending).unwrap();
    assert!(loc.targets.iter().all(|t| !t.mcp.exists()));
    assert!(!loc.state_dir().join("pending.bin").exists());
    assert_eq!(
        global
            .targets
            .iter()
            .map(|t| read_file(&t.mcp).unwrap())
            .collect::<Vec<_>>(),
        originals
    );
    assert_eq!(
        read_file(&global.state_dir().join("state.bin")).unwrap(),
        original_state
    );
}

#[test]
fn legacy_backups_and_journals_without_scope_restore_globally() {
    for interrupted in [false, true] {
        let temp = TempDir::new().unwrap();
        let loc = locations(&temp);
        let pending = ControlDeploymentState::default();
        store::save_mcp(&loc, http("docs")).unwrap();
        let plan = preview(&loc, &pending).unwrap();
        apply(&loc, plan.id, &pending).unwrap();
        let backup_path = loc
            .state_dir()
            .join(state(&loc).unwrap().last_backup.unwrap());
        let mut legacy: serde_json::Value = store::read(&backup_path).unwrap().unwrap();
        legacy["locations"]
            .as_object_mut()
            .unwrap()
            .remove("project");
        let path = if interrupted {
            loc.state_dir().join("pending.bin")
        } else {
            backup_path
        };
        atomic_write(&path, &store::encode(&legacy).unwrap()).unwrap();
        let recovery = restore_preview(&loc, &pending).unwrap();
        assert!(recovery.project.is_none());
        apply(&loc, recovery.id, &pending).unwrap();
        assert!(loc.targets.iter().all(|t| !t.mcp.exists()));
        assert!(state(&loc).unwrap().bindings.is_empty());
        assert!(!loc.state_dir().join("pending.bin").exists());
    }
}
