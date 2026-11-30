use super::*;
use crate::control_center::tests::locations;

fn request() -> MarketInstall {
    MarketInstall {
        reference: MarketReference::Registry {
            name: "org.test/server".into(),
            version: "1.0.0".into(),
        },
        discovery_id: "registry:org.test/server".into(),
        name: "example".into(),
        targets: CLIS.to_vec(),
        choice: "remote:0".into(),
        values: BTreeMap::new(),
        oauth: false,
        download_id: "test-download".into(),
    }
}

fn prepared() -> PreparedInstall {
    PreparedInstall {
        origin: ResourceOrigin {
            id: "registry:org.test/server".into(),
            discovery_id: "registry:org.test/server".into(),
            url: "https://example.com".into(),
            version: "1.0.0".into(),
        },
        payload: Payload::Mcp {
            data: McpData {
                config: McpConfig {
                    transport: McpTransport::Http,
                    command: String::new(),
                    args: vec![],
                    url: "https://example.com/mcp".into(),
                    oauth: false,
                },
                env: BTreeMap::new(),
                headers: BTreeMap::new(),
                native: BTreeMap::new(),
            },
        },
        staging: None,
    }
}

#[test]
fn public_install_keeps_client_configs_untouched_and_rejects_duplicate_origin() {
    let temp = tempfile::tempdir().unwrap();
    let loc = locations(&temp);
    let id = install(&loc, request(), prepared(), &AtomicBool::new(false)).unwrap();
    assert_eq!(store::load(&loc).unwrap().resources[0].id, id);
    assert_eq!(
        store::load(&loc).unwrap().resources[0]
            .origin
            .as_ref()
            .unwrap()
            .version,
        "1.0.0"
    );
    assert!(loc
        .targets
        .iter()
        .all(|t| !t.mcp.exists() && !t.skills.exists()));
    let before = std::fs::read(loc.data.join("catalog.bin")).unwrap();
    let mut second = request();
    second.name = "different-name".into();
    assert!(install(&loc, second, prepared(), &AtomicBool::new(false))
        .unwrap_err()
        .contains("already"));
    assert_eq!(before, std::fs::read(loc.data.join("catalog.bin")).unwrap());
}

#[test]
fn market_mcp_names_follow_selected_clients_before_catalog_commit() {
    let temp = tempfile::tempdir().unwrap();
    let loc = locations(&temp);
    let mut invalid = request();
    invalid.name = "docs.v1".into();
    assert!(install(&loc, invalid, prepared(), &AtomicBool::new(false))
        .unwrap_err()
        .contains("Claude MCP names"));
    assert!(!loc.data.join("catalog.bin").exists());

    let mut valid = request();
    valid.name = "docs.v1".into();
    valid.targets = vec![Cli::Codex];
    let id = install(&loc, valid, prepared(), &AtomicBool::new(false)).unwrap();
    let catalog = store::load(&loc).unwrap();
    assert_eq!(catalog.resources[0].id, id);
    assert_eq!(catalog.resources[0].name, "docs.v1");
    assert_eq!(catalog.resources[0].targets, [Cli::Codex]);
    assert!(loc.targets.iter().all(|target| !target.mcp.exists()));
}

#[test]
fn cancel_and_recovery_prevent_catalog_writes() {
    let temp = tempfile::tempdir().unwrap();
    let loc = locations(&temp);
    assert!(install(&loc, request(), prepared(), &AtomicBool::new(true))
        .unwrap_err()
        .contains("cancelled"));
    assert!(!loc.data.join("catalog.bin").exists());
    atomic_write(&loc.data.join("pending.bin"), b"pending").unwrap();
    assert!(
        install(&loc, request(), prepared(), &AtomicBool::new(false))
            .unwrap_err()
            .contains("Recover")
    );
    assert!(!loc.data.join("catalog.bin").exists());
}

#[test]
fn source_removal_keeps_installed_resources() {
    let temp = tempfile::tempdir().unwrap();
    let loc = locations(&temp);
    let source = GithubSource {
        repository: "someone/skills".into(),
        reference: "release/v1".into(),
        path: "skills".into(),
    };
    save_source(&loc, source.clone(), false).unwrap();
    assert!(sources(&loc).unwrap().contains(&source));
    install(&loc, request(), prepared(), &AtomicBool::new(false)).unwrap();
    save_source(&loc, source.clone(), true).unwrap();
    assert!(!sources(&loc).unwrap().contains(&source));
    assert_eq!(store::load(&loc).unwrap().resources.len(), 1);
}

#[test]
fn unsafe_sources_and_windows_paths_are_rejected() {
    for path in [
        "../evil",
        "/absolute",
        "a//b",
        "CON.txt",
        "folder/a:stream",
        "dir/file. ",
        "dir\\file",
        "LPT1.log",
        "COM¹.txt",
        "CONIN$",
    ] {
        assert!(github_path(path).is_err(), "{path}");
    }
    assert!(github_path("scripts/中文 file.py").is_ok());
    let bad = GithubSource {
        repository: "../../bad".into(),
        reference: "main".into(),
        path: String::new(),
    };
    assert!(validate_source(&bad).is_err());
}

#[test]
fn download_guard_cancels_and_releases_identity() {
    let state = MarketDownloads::default();
    let guard = state.begin("download-1").unwrap();
    assert!(state.begin("download-1").is_err());
    state.cancel("download-1").unwrap();
    assert!(guard.cancelled.load(Ordering::SeqCst));
    drop(guard);
    assert!(state.begin("download-1").is_ok());
}

fn prepared_skill() -> PreparedInstall {
    let staging = tempfile::tempdir().unwrap();
    let source = staging.path().join("skill");
    let files = Files::from([
        (
            "SKILL.md".into(),
            Some(b"---\nname: example\ndescription: Example\n---\nInstructions".to_vec()),
        ),
        ("logo.png".into(), Some(vec![0, 255, 128])),
    ]);
    skills::replace(&source, Some(&files)).unwrap();
    PreparedInstall {
        payload: Payload::Skill { source, files },
        staging: Some(staging),
        ..prepared()
    }
}

fn upstream_skill(version: &str) -> PreparedInstall {
    let mut skill = prepared_skill();
    skill.origin = ResourceOrigin {
        id: "github:fixture/upstream/skills/example".into(),
        discovery_id: "skills.sh:fixture/upstream/example".into(),
        url: format!("https://github.com/fixture/upstream/tree/{version}/skills/example"),
        version: version.into(),
    };
    skill
}

#[test]
fn upstream_update_replaces_the_snapshot_without_deploying() {
    let temp = tempfile::tempdir().unwrap();
    let loc = locations(&temp);
    let mut selection = request();
    selection.name = "my-example".into();
    selection.targets = vec![Cli::Codex];
    let id = install(
        &loc,
        selection,
        upstream_skill(&"a".repeat(40)),
        &AtomicBool::new(false),
    )
    .unwrap();
    let old = store::load(&loc).unwrap();
    let Payload::Skill {
        source: old_source, ..
    } = &old.resources[0].payload
    else {
        panic!("skill")
    };
    let mut next = upstream_skill(&"b".repeat(40));
    let Payload::Skill { files, .. } = &mut next.payload else {
        panic!("skill")
    };
    files.remove("logo.png");
    files.insert("new.png".into(), Some(vec![255, 0, 17, 128]));
    files.insert(
        "SKILL.md".into(),
        Some(b"---\nname: example\ndescription: New upstream\n---\nNew instructions".to_vec()),
    );
    updates::apply(&loc, &id, 1, next, &AtomicBool::new(false)).unwrap();
    let catalog = store::load(&loc).unwrap();
    assert_eq!(catalog.resources.len(), 1);
    let resource = &catalog.resources[0];
    assert_eq!(resource.id, id);
    assert_eq!(resource.name, "my-example");
    assert_eq!(resource.targets, [Cli::Codex]);
    assert_eq!(resource.revision, 2);
    let origin = resource.origin.as_ref().unwrap();
    assert_eq!(origin.version, "b".repeat(40));
    assert_eq!(origin.discovery_id, "skills.sh:fixture/upstream/example");
    let Payload::Skill { source, files } = &resource.payload else {
        panic!("skill")
    };
    assert_ne!(source, old_source);
    assert_eq!(skills::snapshot(source).unwrap().as_ref(), Some(files));
    assert_eq!(
        std::fs::read(source.join("new.png")).unwrap(),
        [255, 0, 17, 128]
    );
    assert!(!source.join("logo.png").exists());
    assert_eq!(
        std::fs::read(old_source.join("logo.png")).unwrap(),
        [0, 255, 128]
    );
    assert!(loc
        .targets
        .iter()
        .all(|target| !target.mcp.exists() && !target.skills.exists()));
}

#[test]
fn project_market_install_and_upstream_update_require_each_scope_to_sync() {
    let temp = tempfile::tempdir().unwrap();
    let global = locations(&temp);
    let mut scopes = vec![global.clone()];
    for name in ["A", "B"] {
        let root = temp.path().join(name);
        std::fs::create_dir_all(&root).unwrap();
        let project = projects::register(&global, &root).unwrap();
        scopes.push(projects::scoped(&global, Some(&project.id)).unwrap());
    }
    let id = install(
        &scopes[1],
        request(),
        upstream_skill(&"a".repeat(40)),
        &AtomicBool::new(false),
    )
    .unwrap();
    assert!(store::inspect(&global).unwrap().resources[0]
        .targets
        .is_empty());
    assert!(store::inspect(&scopes[2]).unwrap().resources[0]
        .targets
        .is_empty());
    assert!(scopes[1].targets.iter().all(|t| !t.skills.exists()));
    store::set_targets(&global, &id, 1, CLIS.to_vec()).unwrap();
    store::set_targets(&scopes[2], &id, 2, CLIS.to_vec()).unwrap();
    let pending = ControlDeploymentState::default();
    for scope in &scopes {
        let plan = preview(scope, &pending).unwrap();
        apply(scope, plan.id, &pending).unwrap();
    }
    let before: Vec<_> = scopes
        .iter()
        .map(|s| skills::snapshot(&s.target(Cli::Claude).skills.join("example")).unwrap())
        .collect();
    let mut next = upstream_skill(&"b".repeat(40));
    let Payload::Skill { files, .. } = &mut next.payload else {
        panic!("skill")
    };
    files.insert("logo.png".into(), Some(vec![1, 2, 3]));
    updates::apply(&global, &id, 3, next, &AtomicBool::new(false)).unwrap();
    for (index, scope) in scopes.iter().enumerate() {
        assert!(store::inspect(scope).unwrap().resources[0]
            .statuses
            .iter()
            .all(|s| s.state == "update_pending"));
        assert_eq!(
            skills::snapshot(&scope.target(Cli::Claude).skills.join("example")).unwrap(),
            before[index]
        );
    }
    let plan = preview(&scopes[1], &pending).unwrap();
    apply(&scopes[1], plan.id, &pending).unwrap();
    assert_eq!(
        std::fs::read(scopes[1].target(Cli::Agy).skills.join("example/logo.png")).unwrap(),
        [1, 2, 3]
    );
    for index in [0, 2] {
        assert_eq!(
            skills::snapshot(&scopes[index].target(Cli::Claude).skills.join("example")).unwrap(),
            before[index]
        );
        assert!(store::inspect(&scopes[index]).unwrap().resources[0]
            .statuses
            .iter()
            .all(|s| s.state == "update_pending"));
    }
}

#[test]
fn upstream_update_preserves_previous_data_on_conflicts_and_cancellation() {
    let temp = tempfile::tempdir().unwrap();
    let loc = locations(&temp);
    let id = install(
        &loc,
        request(),
        upstream_skill(&"a".repeat(40)),
        &AtomicBool::new(false),
    )
    .unwrap();
    let before = std::fs::read(loc.data.join("catalog.bin")).unwrap();
    for (revision, cancelled, other_source, expected) in [
        (2, false, false, "changed"),
        (1, true, false, "cancelled"),
        (1, false, true, "does not match"),
    ] {
        let mut next = upstream_skill(&"b".repeat(40));
        if other_source {
            next.origin.id = "github:other/repo/skills/example".into();
        }
        assert!(
            updates::apply(&loc, &id, revision, next, &AtomicBool::new(cancelled))
                .unwrap_err()
                .contains(expected)
        );
        assert_eq!(std::fs::read(loc.data.join("catalog.bin")).unwrap(), before);
        assert_eq!(
            std::fs::read_dir(loc.data.join("downloads"))
                .unwrap()
                .count(),
            1
        );
    }
    atomic_write(&loc.data.join("pending.bin"), b"pending").unwrap();
    assert!(updates::apply(
        &loc,
        &id,
        1,
        upstream_skill(&"b".repeat(40)),
        &AtomicBool::new(false)
    )
    .unwrap_err()
    .contains("Recover"));
    assert_eq!(std::fs::read(loc.data.join("catalog.bin")).unwrap(), before);
    assert_eq!(
        std::fs::read_dir(loc.data.join("downloads"))
            .unwrap()
            .count(),
        1
    );
}

#[test]
fn failed_upstream_publish_keeps_old_cache_and_catalog() {
    use std::os::windows::fs::OpenOptionsExt;
    let temp = tempfile::tempdir().unwrap();
    let loc = locations(&temp);
    let id = install(
        &loc,
        request(),
        upstream_skill(&"a".repeat(40)),
        &AtomicBool::new(false),
    )
    .unwrap();
    let path = loc.data.join("catalog.bin");
    let before = std::fs::read(&path).unwrap();
    let _lock = std::fs::OpenOptions::new()
        .read(true)
        .share_mode(1)
        .open(&path)
        .unwrap();
    assert!(updates::apply(
        &loc,
        &id,
        1,
        upstream_skill(&"b".repeat(40)),
        &AtomicBool::new(false)
    )
    .is_err());
    assert_eq!(std::fs::read(&path).unwrap(), before);
    assert_eq!(
        std::fs::read_dir(loc.data.join("downloads"))
            .unwrap()
            .count(),
        1
    );
    let resource = &store::load(&loc).unwrap().resources[0];
    let Payload::Skill { source, .. } = &resource.payload else {
        panic!("skill")
    };
    assert_eq!(
        std::fs::read(source.join("logo.png")).unwrap(),
        [0, 255, 128]
    );
}

#[test]
fn skill_cache_survives_install_and_local_edits_clear_the_pinned_origin() {
    let temp = tempfile::tempdir().unwrap();
    let loc = locations(&temp);
    let id = install(&loc, request(), prepared_skill(), &AtomicBool::new(false)).unwrap();
    let catalog = store::load(&loc).unwrap();
    let resource = &catalog.resources[0];
    let Payload::Skill { source, files } = &resource.payload else {
        panic!("skill expected")
    };
    assert_eq!(skills::snapshot(source).unwrap().as_ref(), Some(files));
    assert_eq!(
        std::fs::read(source.join("logo.png")).unwrap(),
        [0, 255, 128]
    );
    assert!(source.starts_with(loc.data.join("downloads")));
    assert!(resource.origin.is_some());
    assert!(loc
        .targets
        .iter()
        .all(|t| !t.mcp.exists() && !t.skills.exists()));
    std::fs::write(source.join("logo.png"), [1, 2, 3]).unwrap();
    store::import_skill(&loc, source, Some(&id), Some(1), vec![]).unwrap();
    let updated = store::load(&loc).unwrap();
    assert!(updated.resources[0].origin.is_none());
    assert_eq!(updated.resources[0].revision, 2);
}

#[test]
fn failed_catalog_commit_removes_download_cache() {
    use std::os::windows::fs::OpenOptionsExt;
    let temp = tempfile::tempdir().unwrap();
    let loc = locations(&temp);
    store::persist(&loc, &store::load(&loc).unwrap()).unwrap();
    let path = loc.data.join("catalog.bin");
    let before = std::fs::read(&path).unwrap();
    let _lock = std::fs::OpenOptions::new()
        .read(true)
        .share_mode(1)
        .open(&path)
        .unwrap();
    assert!(install(&loc, request(), prepared_skill(), &AtomicBool::new(false)).is_err());
    assert_eq!(std::fs::read(&path).unwrap(), before);
    assert_eq!(
        std::fs::read_dir(loc.data.join("downloads"))
            .unwrap()
            .count(),
        0
    );
}

#[test]
fn reads_legacy_catalog_without_origin() {
    let temp = tempfile::tempdir().unwrap();
    let loc = locations(&temp);
    install(&loc, request(), prepared(), &AtomicBool::new(false)).unwrap();
    let mut legacy = serde_json::to_value(store::load(&loc).unwrap()).unwrap();
    legacy["resources"][0]
        .as_object_mut()
        .unwrap()
        .remove("origin");
    atomic_write(
        &loc.data.join("catalog.bin"),
        &store::encode(&legacy).unwrap(),
    )
    .unwrap();
    let catalog = store::load(&loc).unwrap();
    assert_eq!(catalog.resources[0].name, "example");
    assert!(catalog.resources[0].origin.is_none());
    assert_eq!(catalog.resources[0].targets, CLIS);
}
