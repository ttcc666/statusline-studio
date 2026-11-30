use super::*;
use crate::{
    config_deployment::{atomic_write, read_file},
    control_center::tests::{http, locations},
};
use tempfile::TempDir;

fn project(global: &Locations, root: &Path) -> Locations {
    fs::create_dir_all(root).unwrap();
    let saved = register(global, root).unwrap();
    scoped(global, Some(&saved.id)).unwrap()
}

fn deploy(loc: &Locations, pending: &ControlDeploymentState) {
    let plan = preview(loc, pending).unwrap();
    apply(loc, plan.id, pending).unwrap();
}

#[test]
fn registration_is_idempotent_and_writes_no_project_configuration() {
    let temp = TempDir::new().unwrap();
    let global = locations(&temp);
    let a = project(&global, &temp.path().join("项目 A"));
    let saved = a.project.as_ref().unwrap();
    assert_eq!(
        register(&global, &saved.path.join(".")).unwrap().id,
        saved.id
    );
    assert_eq!(
        register(
            &global,
            &PathBuf::from(saved.path.to_string_lossy().to_uppercase())
        )
        .unwrap()
        .id,
        saved.id
    );
    assert_eq!(list(&global).unwrap().projects.len(), 1);
    assert_eq!(fs::read_dir(&saved.path).unwrap().count(), 0);
    assert_eq!(
        a.target(Cli::Agy).mcp,
        saved.path.join(".agents/mcp_config.json")
    );
    assert_eq!(a.target(Cli::Claude).mcp, saved.path.join(".mcp.json"));
    assert_eq!(
        a.target(Cli::Codex).mcp,
        saved.path.join(".codex/config.toml")
    );
    assert_eq!(a.target(Cli::Agy).skills, a.target(Cli::Codex).skills);
    assert!(register(&global, Path::new("relative")).is_err());
    assert!(register(&global, &global.data).is_err());
    assert!(scoped(&global, Some("missing")).is_err());
    let mut moved_global = global.clone();
    moved_global.targets[2].mcp = a.target(Cli::Codex).mcp.clone();
    assert!(scoped(&moved_global, Some(&saved.id))
        .unwrap_err()
        .contains("overlap"));
    remove(&global, &saved.id).unwrap();
    assert!(saved.path.is_dir());
    assert!(list(&global).unwrap().projects.is_empty());
}

#[test]
fn global_scope_rejects_paths_overlapping_registered_projects() {
    let temp = TempDir::new().unwrap();
    let global = locations(&temp);
    let a = project(&global, &temp.path().join("A"));
    let original = read_file(&global.data.join("catalog.bin")).unwrap();
    assert_eq!(scoped(&global, None).unwrap(), global);
    for kind in [ResourceKind::Mcp, ResourceKind::Skill] {
        let mut changed = global.clone();
        match kind {
            ResourceKind::Mcp => changed.targets[2].mcp = a.target(Cli::Codex).mcp.clone(),
            ResourceKind::Skill => changed.targets[2].skills = a.target(Cli::Agy).skills.clone(),
        }
        assert!(scoped(&changed, None).unwrap_err().contains("overlap"));
    }
    assert_eq!(
        read_file(&global.data.join("catalog.bin")).unwrap(),
        original
    );
    assert_eq!(
        fs::read_dir(&a.project.as_ref().unwrap().path)
            .unwrap()
            .count(),
        0
    );
}

#[test]
fn project_install_and_restore_leave_other_scopes_unchanged() {
    let temp = TempDir::new().unwrap();
    let global = locations(&temp);
    let a = project(&global, &temp.path().join("A"));
    let b = project(&global, &temp.path().join("B"));
    let pending = ControlDeploymentState::default();
    let id = save_mcp(&global, http("docs")).unwrap();
    deploy(&global, &pending);
    let global_bytes = read_file(&global.target(Cli::Claude).mcp).unwrap();
    let agy_bytes = read_file(&global.target(Cli::Agy).mcp).unwrap();
    let global_state = read_file(&global.state_dir().join("state.bin")).unwrap();
    set_targets(&a, &id, 1, CLIS.to_vec()).unwrap();
    assert!(inspect(&global).unwrap().resources[0]
        .statuses
        .iter()
        .all(|s| s.state == "deployed"));
    let unchanged = preview(&global, &pending).unwrap();
    assert!(unchanged.changes.is_empty());
    apply(&global, unchanged.id, &pending).unwrap();
    assert_eq!(
        read_file(&global.state_dir().join("state.bin")).unwrap(),
        global_state
    );
    deploy(&a, &pending);
    set_targets(&b, &id, 2, CLIS.to_vec()).unwrap();
    deploy(&b, &pending);
    let b_bytes = read_file(&b.target(Cli::Claude).mcp).unwrap();
    let b_state = read_file(&b.state_dir().join("state.bin")).unwrap();
    let mut update = http("docs");
    update.id = Some(id.clone());
    update.revision = Some(3);
    update.config.url = "https://example.com/new".into();
    save_mcp(&a, update).unwrap();
    for loc in [&global, &a, &b] {
        assert!(inspect(loc).unwrap().resources[0]
            .statuses
            .iter()
            .all(|s| s.state == "update_pending"));
    }
    deploy(&a, &pending);
    let recovery = restore_preview(&a, &pending).unwrap();
    assert_eq!(recovery.project, a.project);
    apply(&a, recovery.id, &pending).unwrap();
    assert_eq!(
        read_file(&global.target(Cli::Claude).mcp).unwrap(),
        global_bytes
    );
    assert_eq!(
        read_file(&global.state_dir().join("state.bin")).unwrap(),
        global_state
    );
    assert_eq!(read_file(&b.target(Cli::Claude).mcp).unwrap(), b_bytes);
    assert_eq!(
        read_file(&b.state_dir().join("state.bin")).unwrap(),
        b_state
    );
    assert_eq!(read_file(&a.target(Cli::Claude).mcp).unwrap(), b_bytes);
    let plan = preview(&a, &pending).unwrap();
    assert!(apply(&b, plan.id, &pending)
        .unwrap_err()
        .contains("paths changed"));
    let plan = preview(&a, &pending).unwrap();
    atomic_write(&a.target(Cli::Claude).mcp, b"{}").unwrap();
    assert!(apply(&a, plan.id, &pending).is_err());
    assert_eq!(read_file(&a.target(Cli::Agy).mcp).unwrap(), agy_bytes);
}

#[test]
fn project_skills_have_one_shared_patch_and_independent_scope_lifecycle() {
    let temp = TempDir::new().unwrap();
    let global = locations(&temp);
    let a = project(&global, &temp.path().join("A"));
    let b = project(&global, &temp.path().join("B"));
    let source = temp.path().join("example");
    atomic_write(
        &source.join("SKILL.md"),
        b"---\nname: example\ndescription: Test\n---\noriginal",
    )
    .unwrap();
    atomic_write(&source.join("assets/image.bin"), &[0, 255, 8]).unwrap();
    let id = import_skill(&a, &source, None, None, CLIS.to_vec()).unwrap();
    let pending = ControlDeploymentState::default();
    let plan = preview(&a, &pending).unwrap();
    assert_eq!(plan.changes.len(), 2);
    assert_eq!(
        plan.changes
            .iter()
            .filter(|c| c.path.contains(".agents"))
            .count(),
        1
    );
    apply(&a, plan.id, &pending).unwrap();
    assert_eq!(deployment::state(&a).unwrap().bindings.len(), 3);
    assert!(global.targets.iter().all(|t| !t.skills.exists()));
    assert!(set_targets(&a, &id, 1, vec![Cli::Agy]).is_err());
    set_targets(&b, &id, 1, vec![Cli::Agy, Cli::Codex]).unwrap();
    deploy(&b, &pending);
    let b_files = skills::snapshot(&b.target(Cli::Agy).skills.join("example")).unwrap();
    let b_state = read_file(&b.state_dir().join("state.bin")).unwrap();
    set_targets(&a, &id, 2, vec![Cli::Claude]).unwrap();
    let remove_plan = preview(&a, &pending).unwrap();
    assert_eq!(remove_plan.changes.len(), 1);
    assert_eq!(remove_plan.changes[0].action, "remove");
    apply(&a, remove_plan.id, &pending).unwrap();
    assert!(!a.target(Cli::Agy).skills.join("example").exists());
    assert!(a
        .target(Cli::Claude)
        .skills
        .join("example/SKILL.md")
        .exists());
    let restore = restore_preview(&a, &pending).unwrap();
    apply(&a, restore.id, &pending).unwrap();
    assert_eq!(
        skills::snapshot(&a.target(Cli::Agy).skills.join("example")).unwrap(),
        b_files
    );
    assert_eq!(
        skills::snapshot(&b.target(Cli::Agy).skills.join("example")).unwrap(),
        b_files
    );
    assert_eq!(
        read_file(&b.state_dir().join("state.bin")).unwrap(),
        b_state
    );
    assert!(remove(&global, &a.project.as_ref().unwrap().id).is_err());
    assert!(delete(&global, &id, 3).is_err());
}

#[test]
fn v1_catalog_migration_preserves_secrets_and_blocks_during_recovery() {
    let temp = TempDir::new().unwrap();
    let global = locations(&temp);
    save_mcp(&global, http("docs")).unwrap();
    let mut legacy = serde_json::to_value(store::load(&global).unwrap()).unwrap();
    legacy["version"] = 1.into();
    legacy.as_object_mut().unwrap().remove("projects");
    legacy.as_object_mut().unwrap().remove("next_project_id");
    legacy["resources"][0]
        .as_object_mut()
        .unwrap()
        .remove("project_targets");
    let original = store::encode(&legacy).unwrap();
    atomic_write(&global.data.join("catalog.bin"), &original).unwrap();
    atomic_write(&global.state_dir().join("pending.bin"), b"interrupted").unwrap();
    assert!(save_mcp(&global, http("blocked")).is_err());
    assert_eq!(
        read_file(&global.data.join("catalog.bin"))
            .unwrap()
            .unwrap(),
        original
    );
    // Remove only the test fixture's journal; no client files have been written.
    fs::remove_file(global.state_dir().join("pending.bin")).unwrap();
    let a = project(&global, &temp.path().join("A"));
    assert_eq!(
        read_file(&global.data.join("catalog-v1.bin"))
            .unwrap()
            .unwrap(),
        original
    );
    let catalog = store::load(&a).unwrap();
    assert_eq!(catalog.version, 2);
    assert_eq!(catalog.resources[0].targets, CLIS);
    assert!(catalog.resources[0].project_targets.is_empty());
    let Payload::Mcp { data } = &catalog.resources[0].payload else {
        panic!("MCP expected")
    };
    assert_eq!(data.headers["Authorization"], "Bearer test-secret");
    assert!(inspect(&a).unwrap().resources[0]
        .statuses
        .iter()
        .all(|s| s.state == "inactive"));
}

#[test]
fn scope_recovery_and_missing_roots_are_explicit() {
    let temp = TempDir::new().unwrap();
    let global = locations(&temp);
    let a = project(&global, &temp.path().join("A"));
    let b = project(&global, &temp.path().join("B"));
    atomic_write(&a.state_dir().join("pending.bin"), b"interrupted").unwrap();
    assert_eq!(
        list(&global).unwrap().recovery_scopes,
        vec![Some(a.project.as_ref().unwrap().id.clone())]
    );
    assert!(save_mcp(&b, http("blocked")).is_err());
    assert!(preview(&b, &ControlDeploymentState::default()).is_err());
    assert!(remove(&global, &a.project.as_ref().unwrap().id).is_err());
    fs::rename(
        &b.project.as_ref().unwrap().path,
        temp.path().join("B-moved"),
    )
    .unwrap();
    assert!(scoped(&global, Some(&b.project.as_ref().unwrap().id))
        .unwrap_err()
        .contains("missing"));
    assert!(!b.project.as_ref().unwrap().path.exists());
}

#[test]
fn discover_import_reuses_matching_library_content_without_changing_other_scopes() {
    let temp = TempDir::new().unwrap();
    let global = locations(&temp);
    let a = project(&global, &temp.path().join("A"));
    let source = temp.path().join("example");
    let content = b"---\nname: example\ndescription: Test\n---\nbody";
    atomic_write(&source.join("SKILL.md"), content).unwrap();
    let id = import_skill(&global, &source, None, None, vec![Cli::Claude]).unwrap();
    atomic_write(&a.target(Cli::Agy).skills.join("example/SKILL.md"), content).unwrap();
    assert_eq!(
        import_existing(&a, Cli::Agy, ResourceKind::Skill, "example").unwrap(),
        id
    );
    assert_eq!(
        inspect(&a).unwrap().resources[0].targets,
        [Cli::Agy, Cli::Codex]
    );
    assert_eq!(
        inspect(&global).unwrap().resources[0].targets,
        [Cli::Claude]
    );
    let catalog = read_file(&global.data.join("catalog.bin")).unwrap();
    atomic_write(
        &a.target(Cli::Agy).skills.join("example/SKILL.md"),
        b"---\nname: example\ndescription: Changed\n---\nbody",
    )
    .unwrap();
    assert!(import_existing(&a, Cli::Codex, ResourceKind::Skill, "example").is_err());
    assert_eq!(
        read_file(&global.data.join("catalog.bin")).unwrap(),
        catalog
    );
}

#[test]
fn migration_write_failure_preserves_catalog_and_original_backup() {
    use std::{fs::OpenOptions, os::windows::fs::OpenOptionsExt};
    let temp = TempDir::new().unwrap();
    let global = locations(&temp);
    let legacy = Catalog {
        version: 1,
        next_id: 1,
        resources: vec![],
        projects: vec![],
        next_project_id: 1,
    };
    let original = store::encode(&legacy).unwrap();
    let path = global.data.join("catalog.bin");
    atomic_write(&path, &original).unwrap();
    let lock = OpenOptions::new()
        .read(true)
        .share_mode(1)
        .open(&path)
        .unwrap();
    assert!(save_mcp(&global, http("docs")).is_err());
    assert_eq!(read_file(&path).unwrap().unwrap(), original);
    assert_eq!(
        read_file(&global.data.join("catalog-v1.bin"))
            .unwrap()
            .unwrap(),
        original
    );
    drop(lock);
    save_mcp(&global, http("docs")).unwrap();
    assert_eq!(store::load(&global).unwrap().version, 2);
}

#[test]
fn canonical_paths_preserve_unc_roots_and_reject_overlapping_projects() {
    assert_eq!(
        display_path(Path::new(r"\\?\UNC\server\share\project")),
        PathBuf::from(r"\\server\share\project")
    );
    let temp = TempDir::new().unwrap();
    let global = locations(&temp);
    let a = project(&global, &temp.path().join("A"));
    let inside_skills = a.target(Cli::Agy).skills.join("nested-project");
    fs::create_dir_all(&inside_skills).unwrap();
    assert!(register(&global, &inside_skills)
        .unwrap_err()
        .contains("overlap"));
    let nested = project(
        &global,
        &a.project.as_ref().unwrap().path.join("packages/B"),
    );
    assert_ne!(a.project, nested.project);
}
