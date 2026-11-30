use super::*;
use crate::config_deployment::{atomic_write, read_file};
use serde_json::json;
use tempfile::TempDir;

pub(super) fn locations(temp: &TempDir) -> Locations {
    Locations {
        project: None,
        data: temp.path().join("control"),
        targets: CLIS
            .iter()
            .map(|&cli| Target {
                cli,
                mcp: temp.path().join(cli.key()).join(if cli == Cli::Codex {
                    "config.toml"
                } else {
                    "mcp.json"
                }),
                skills: temp.path().join(cli.key()).join("skills"),
            })
            .collect(),
    }
}

pub(super) fn http(name: &str) -> SaveMcp {
    SaveMcp {
        id: None,
        revision: None,
        name: name.into(),
        targets: CLIS.to_vec(),
        config: McpConfig {
            transport: McpTransport::Http,
            command: String::new(),
            args: vec![],
            url: "https://example.com/mcp".into(),
            oauth: true,
        },
        env: None,
        headers: Some(BTreeMap::from([(
            "Authorization".into(),
            "Bearer test-secret".into(),
        )])),
    }
}

fn deploy(loc: &Locations, pending: &ControlDeploymentState) {
    let plan = preview(loc, pending).unwrap();
    apply(loc, plan.id, pending).unwrap();
}

#[test]
fn mcp_three_clients_preserve_unrelated_config_and_encrypt_secrets() {
    let temp = TempDir::new().unwrap();
    let loc = locations(&temp);
    for cli in [Cli::Agy, Cli::Claude] {
        atomic_write(
            &loc.target(cli).mcp,
            br#"{"other":{"keep":true},"mcpServers":{"unmanaged":{"command":"custom"}}}"#,
        )
        .unwrap();
    }
    atomic_write(
        &loc.target(Cli::Codex).mcp,
        b"# keep comment\nmodel = 'original'\n[mcp_servers.unmanaged]\ncommand = 'custom'\n",
    )
    .unwrap();
    save_mcp(&loc, http("docs")).unwrap();
    let encrypted = read_file(&loc.data.join("catalog.bin")).unwrap().unwrap();
    assert!(!encrypted.windows(11).any(|s| s == b"test-secret"));
    let pending = ControlDeploymentState::default();
    let plan = preview(&loc, &pending).unwrap();
    assert_eq!(plan.changes.len(), 3);
    assert!(plan.plaintext_credentials);
    assert!(!serde_json::to_string(&plan)
        .unwrap()
        .contains("test-secret"));
    assert!(
        !String::from_utf8(read_file(&loc.target(Cli::Agy).mcp).unwrap().unwrap())
            .unwrap()
            .contains("docs")
    );
    apply(&loc, plan.id, &pending).unwrap();
    for cli in CLIS {
        let bytes = read_file(&loc.target(cli).mcp).unwrap().unwrap();
        let entries = mcp::Document::parse(cli, Some(&bytes))
            .unwrap()
            .entries()
            .unwrap();
        assert_eq!(entries["unmanaged"]["command"], "custom");
        let url_key = if cli == Cli::Agy { "serverUrl" } else { "url" };
        let headers = if cli == Cli::Codex {
            "http_headers"
        } else {
            "headers"
        };
        assert_eq!(entries["docs"][url_key], "https://example.com/mcp");
        assert_eq!(
            entries["docs"][headers]["Authorization"],
            "Bearer test-secret"
        );
        if cli == Cli::Claude {
            assert_eq!(entries["docs"]["type"], "http");
        }
        if cli == Cli::Codex {
            assert!(String::from_utf8(bytes).unwrap().contains("# keep comment"));
        } else {
            assert_eq!(
                serde_json::from_slice::<serde_json::Value>(&bytes).unwrap()["other"]["keep"],
                true
            );
        }
    }
    assert!(inspect(&loc).unwrap().resources[0]
        .statuses
        .iter()
        .all(|s| s.state == "deployed"));
    let before = read_file(&loc.data.join("state.bin")).unwrap();
    let plan = preview(&loc, &pending).unwrap();
    assert!(plan.changes.is_empty());
    apply(&loc, plan.id, &pending).unwrap();
    assert_eq!(read_file(&loc.data.join("state.bin")).unwrap(), before);
}

#[test]
fn imported_mcp_preserves_platform_options_and_unknown_fields() {
    let temp = TempDir::new().unwrap();
    let loc = locations(&temp);
    let original = json!({"mcpServers":{"docs":{"serverUrl":"https://example.com/mcp","timeoutSeconds":600,"headers":{"X-Key":"private"},"tools":{"read":{"eager":true}}}}});
    atomic_write(
        &loc.target(Cli::Agy).mcp,
        &serde_json::to_vec(&original).unwrap(),
    )
    .unwrap();
    let id = import_existing(&loc, Cli::Agy, ResourceKind::Mcp, "docs").unwrap();
    let editor = edit_mcp(&loc, &id).unwrap();
    assert_eq!(editor.header_names, vec!["X-Key"]);
    assert!(!serde_json::to_string(&editor).unwrap().contains("private"));
    let pending = ControlDeploymentState::default();
    deploy(&loc, &pending);
    let mut request = http("docs");
    request.id = Some(id);
    request.revision = Some(1);
    request.headers = None;
    request.config.url = "https://example.com/new".into();
    request.targets = vec![Cli::Agy];
    save_mcp(&loc, request).unwrap();
    deploy(&loc, &pending);
    let bytes = read_file(&loc.target(Cli::Agy).mcp).unwrap().unwrap();
    let doc: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(doc["mcpServers"]["docs"]["timeoutSeconds"], 600);
    assert_eq!(doc["mcpServers"]["docs"]["tools"]["read"]["eager"], true);
    assert_eq!(doc["mcpServers"]["docs"]["headers"]["X-Key"], "private");
    assert_eq!(
        doc["mcpServers"]["docs"]["serverUrl"],
        "https://example.com/new"
    );
}

#[test]
fn claude_reserved_names_cannot_be_selected() {
    let temp = TempDir::new().unwrap();
    let loc = locations(&temp);
    for name in ["workspace", "computer-use", "claude-in-chrome"] {
        assert!(save_mcp(&loc, http(name)).unwrap_err().contains("reserved"));
        assert!(!loc.data.join("catalog.bin").exists());
    }
    for name in ["workspace", "computer-use", "claude-in-chrome"] {
        let mut request = http(name);
        request.targets = vec![Cli::Agy, Cli::Codex];
        let id = save_mcp(&loc, request).unwrap();
        let before = read_file(&loc.data.join("catalog.bin")).unwrap();
        assert!(set_targets(&loc, &id, 1, CLIS.to_vec())
            .unwrap_err()
            .contains("reserved"));
        assert_eq!(read_file(&loc.data.join("catalog.bin")).unwrap(), before);
    }
    assert!(loc.targets.iter().all(|target| !target.mcp.exists()));
}

#[test]
fn mcp_names_follow_selected_clients_without_changing_saved_targets_on_error() {
    let temp = TempDir::new().unwrap();
    let loc = locations(&temp);
    assert!(save_mcp(&loc, http("docs.v1"))
        .unwrap_err()
        .contains("Claude MCP names"));
    assert!(!loc.data.join("catalog.bin").exists());

    let mut request = http("docs.v1");
    request.targets = vec![Cli::Agy, Cli::Codex];
    let id = save_mcp(&loc, request).unwrap();
    let pending = ControlDeploymentState::default();
    deploy(&loc, &pending);
    let before = read_file(&loc.data.join("catalog.bin")).unwrap();
    assert!(set_targets(&loc, &id, 1, CLIS.to_vec())
        .unwrap_err()
        .contains("Claude MCP names"));
    let mut edit = http("docs.v1");
    edit.id = Some(id);
    edit.revision = Some(1);
    assert!(save_mcp(&loc, edit)
        .unwrap_err()
        .contains("Claude MCP names"));
    assert_eq!(read_file(&loc.data.join("catalog.bin")).unwrap(), before);
    for cli in [Cli::Agy, Cli::Codex] {
        let entries =
            mcp::Document::parse(cli, read_file(&loc.target(cli).mcp).unwrap().as_deref())
                .unwrap()
                .entries()
                .unwrap();
        assert!(entries.contains_key("docs.v1"));
    }
    assert!(!loc.target(Cli::Claude).mcp.exists());

    let skill = temp.path().join("guide.v1");
    atomic_write(
        &skill.join("SKILL.md"),
        b"---\nname: guide\ndescription: Test\n---\nbody",
    )
    .unwrap();
    import_skill(&loc, &skill, None, None, vec![Cli::Claude]).unwrap();
    deploy(&loc, &pending);
    assert!(loc
        .target(Cli::Claude)
        .skills
        .join("guide.v1/SKILL.md")
        .exists());
}

#[test]
fn mcp_discovery_and_import_report_invalid_claude_names() {
    let temp = TempDir::new().unwrap();
    let loc = locations(&temp);
    let bytes = br#"{"mcpServers":{"docs.v1":{"type":"http","url":"https://example.com/mcp"}}}"#;
    atomic_write(&loc.target(Cli::Claude).mcp, bytes).unwrap();
    let discovered = inspect(&loc).unwrap();
    let entry = discovered
        .existing
        .iter()
        .find(|entry| entry.cli == Cli::Claude)
        .unwrap();
    assert!(entry.problem.as_ref().unwrap().contains("Claude MCP names"));
    assert!(
        import_existing(&loc, Cli::Claude, ResourceKind::Mcp, "docs.v1")
            .unwrap_err()
            .contains("Claude MCP names")
    );
    assert_eq!(
        read_file(&loc.target(Cli::Claude).mcp).unwrap().unwrap(),
        bytes
    );
    assert!(!loc.data.join("catalog.bin").exists());
}

#[test]
fn mcp_preview_blocks_legacy_invalid_names_and_allows_deselecting_claude() {
    let temp = TempDir::new().unwrap();
    let loc = locations(&temp);
    let mut request = http("docs.v1");
    request.targets = vec![Cli::Codex];
    let id = save_mcp(&loc, request).unwrap();
    let mut catalog = store::load(&loc).unwrap();
    catalog.resources[0].targets = CLIS.to_vec();
    store::persist(&loc, &catalog).unwrap();
    let before = read_file(&loc.data.join("catalog.bin")).unwrap();
    let pending = ControlDeploymentState::default();
    assert!(preview(&loc, &pending)
        .unwrap_err()
        .contains("Claude MCP names"));
    assert_eq!(read_file(&loc.data.join("catalog.bin")).unwrap(), before);
    assert!(loc.targets.iter().all(|target| !target.mcp.exists()));
    set_targets(&loc, &id, 1, vec![Cli::Codex]).unwrap();
    deploy(&loc, &pending);
    assert!(loc.target(Cli::Codex).mcp.exists());
    assert!(!loc.target(Cli::Claude).mcp.exists());
}

#[test]
fn claude_variable_expansion_stays_at_source_and_blocks_cross_client_preview() {
    for variable in ["${REVIEW_TOKEN}", "${REVIEW_TOKEN:-review-default}"] {
        for value in [
            json!({"type":"stdio","command":variable,"args":[]}),
            json!({"type":"stdio","command":"server","args":[variable]}),
            json!({"type":"stdio","command":"server","args":[],"env":{"TOKEN":variable}}),
            json!({"type":"http","url":format!("https://example.com/{variable}")}),
            json!({"type":"http","url":"https://example.com/mcp","headers":{"Authorization":format!("Bearer {variable}")}}),
        ] {
            let temp = TempDir::new().unwrap();
            let loc = locations(&temp);
            atomic_write(
                &loc.target(Cli::Claude).mcp,
                &serde_json::to_vec(&json!({"mcpServers":{"docs":value}})).unwrap(),
            )
            .unwrap();
            let id = import_existing(&loc, Cli::Claude, ResourceKind::Mcp, "docs").unwrap();
            let catalog = store::load(&loc).unwrap();
            let Payload::Mcp { data } = &catalog.resources[0].payload else {
                unreachable!()
            };
            assert_eq!(mcp::native(data, Cli::Claude).unwrap(), value);
            for cli in [Cli::Agy, Cli::Codex] {
                let error = mcp::native(data, cli).unwrap_err();
                assert!(error.contains("environment variable expansion"));
                assert!(!error.contains(variable));
            }
            let pending = ControlDeploymentState::default();
            deploy(&loc, &pending);
            let source = read_file(&loc.target(Cli::Claude).mcp).unwrap();
            set_targets(&loc, &id, 1, CLIS.to_vec()).unwrap();
            assert!(preview(&loc, &pending)
                .unwrap_err()
                .contains("environment variable expansion"));
            assert_eq!(read_file(&loc.target(Cli::Claude).mcp).unwrap(), source);
            assert!(!loc.target(Cli::Agy).mcp.exists());
            assert!(!loc.target(Cli::Codex).mcp.exists());
        }
    }
}

#[test]
fn incompatible_claude_variables_keep_deployed_resources_editable() {
    let temp = TempDir::new().unwrap();
    let loc = locations(&temp);
    atomic_write(
        &loc.target(Cli::Claude).mcp,
        br#"{"mcpServers":{"docs":{"type":"http","url":"https://example.com/mcp","headers":{"Authorization":"Bearer test-secret"}}}}"#,
    )
    .unwrap();
    let id = import_existing(&loc, Cli::Claude, ResourceKind::Mcp, "docs").unwrap();
    set_targets(&loc, &id, 1, CLIS.to_vec()).unwrap();
    let pending = ControlDeploymentState::default();
    deploy(&loc, &pending);
    let mut request = http("docs");
    request.id = Some(id.clone());
    request.revision = Some(2);
    request.headers = Some(BTreeMap::from([(
        "Authorization".into(),
        "Bearer ${REVIEW_TOKEN}".into(),
    )]));
    save_mcp(&loc, request).unwrap();

    let status = inspect(&loc).unwrap();
    assert_eq!(status.resources[0].id, id);
    for cli in [Cli::Agy, Cli::Codex] {
        assert_eq!(
            status.resources[0]
                .statuses
                .iter()
                .find(|item| item.cli == cli)
                .unwrap()
                .state,
            "conflict"
        );
        let error = status
            .targets
            .iter()
            .find(|target| target.cli == cli)
            .unwrap()
            .error
            .as_ref()
            .unwrap();
        assert!(error.contains("environment variable expansion"));
        assert!(!error.contains("REVIEW_TOKEN"));
    }
    assert!(preview(&loc, &pending).is_err());
    set_targets(&loc, &id, 3, vec![Cli::Claude]).unwrap();
    deploy(&loc, &pending);
    for cli in [Cli::Agy, Cli::Codex] {
        let entries =
            mcp::Document::parse(cli, read_file(&loc.target(cli).mcp).unwrap().as_deref())
                .unwrap()
                .entries()
                .unwrap();
        assert!(!entries.contains_key("docs"));
    }
    let entries = mcp::Document::parse(
        Cli::Claude,
        read_file(&loc.target(Cli::Claude).mcp).unwrap().as_deref(),
    )
    .unwrap()
    .entries()
    .unwrap();
    assert_eq!(
        entries["docs"]["headers"]["Authorization"],
        "Bearer ${REVIEW_TOKEN}"
    );
}

#[test]
fn replacing_claude_variable_credentials_with_static_values_allows_sharing() {
    let temp = TempDir::new().unwrap();
    let loc = locations(&temp);
    atomic_write(
        &loc.target(Cli::Claude).mcp,
        br#"{"mcpServers":{"docs":{"type":"http","url":"https://example.com/mcp","headers":{"Authorization":"Bearer ${REVIEW_TOKEN}"}}}}"#,
    )
    .unwrap();
    let id = import_existing(&loc, Cli::Claude, ResourceKind::Mcp, "docs").unwrap();
    let pending = ControlDeploymentState::default();
    deploy(&loc, &pending);
    let mut request = http("docs");
    request.id = Some(id);
    request.revision = Some(1);
    save_mcp(&loc, request).unwrap();
    deploy(&loc, &pending);
    for cli in CLIS {
        let entries =
            mcp::Document::parse(cli, read_file(&loc.target(cli).mcp).unwrap().as_deref())
                .unwrap()
                .entries()
                .unwrap();
        let headers = if cli == Cli::Codex {
            "http_headers"
        } else {
            "headers"
        };
        assert_eq!(
            entries["docs"][headers]["Authorization"],
            "Bearer test-secret"
        );
    }
}

#[test]
fn mcp_collision_invalid_config_and_reserved_statusline_fail_without_writes() {
    let temp = TempDir::new().unwrap();
    let loc = locations(&temp);
    let bytes = br#"{"mcpServers":{"docs":{"command":"existing"}}}"#;
    atomic_write(&loc.target(Cli::Claude).mcp, bytes).unwrap();
    save_mcp(&loc, http("docs")).unwrap();
    let pending = ControlDeploymentState::default();
    assert!(preview(&loc, &pending).unwrap_err().contains("collision"));
    assert_eq!(
        read_file(&loc.target(Cli::Claude).mcp).unwrap().unwrap(),
        bytes
    );
    assert!(!loc.target(Cli::Agy).mcp.exists());
    assert!(save_mcp(&loc, http("statusline_studio")).is_err());
    for bytes in [b"".as_slice(), b"{", br#"{"mcpServers":[]}"#] {
        assert!(mcp::Document::parse(Cli::Claude, Some(bytes)).is_err());
    }
    assert!(mcp::Document::parse(Cli::Codex, Some(b"mcp_servers = 'bad'")).is_err());
}

#[test]
fn preview_rejects_catalog_and_external_file_changes_and_consumes_plan() {
    let temp = TempDir::new().unwrap();
    let loc = locations(&temp);
    let id = save_mcp(&loc, http("docs")).unwrap();
    let pending = ControlDeploymentState::default();
    let plan = preview(&loc, &pending).unwrap();
    atomic_write(&loc.target(Cli::Codex).mcp, b"model = 'external'\n").unwrap();
    assert!(apply(&loc, plan.id, &pending)
        .unwrap_err()
        .contains("Changed outside"));
    assert!(!loc.target(Cli::Agy).mcp.exists());
    assert!(apply(&loc, plan.id, &pending)
        .unwrap_err()
        .contains("expired"));
    let plan = preview(&loc, &pending).unwrap();
    set_targets(&loc, &id, 1, vec![Cli::Claude]).unwrap();
    assert!(apply(&loc, plan.id, &pending)
        .unwrap_err()
        .contains("Resources"));
    assert!(!loc.target(Cli::Claude).mcp.exists());
}

#[test]
fn disable_removes_only_managed_entries_and_restore_recovers_deployment() {
    let temp = TempDir::new().unwrap();
    let loc = locations(&temp);
    let pending = ControlDeploymentState::default();
    let id = save_mcp(&loc, http("docs")).unwrap();
    deploy(&loc, &pending);
    assert!(delete(&loc, &id, 1).unwrap_err().contains("Unselect"));
    set_targets(&loc, &id, 1, vec![]).unwrap();
    deploy(&loc, &pending);
    for cli in CLIS {
        assert!(
            !mcp::Document::parse(cli, read_file(&loc.target(cli).mcp).unwrap().as_deref())
                .unwrap()
                .entries()
                .unwrap()
                .contains_key("docs")
        );
    }
    let plan = restore_preview(&loc, &pending).unwrap();
    assert!(plan.restoring);
    apply(&loc, plan.id, &pending).unwrap();
    assert_eq!(deployment::state(&loc).unwrap().bindings.len(), 3);
    assert!(inspect(&loc).unwrap().resources[0]
        .statuses
        .iter()
        .all(|s| s.state == "remove_pending"));
}

#[test]
fn skill_full_directory_update_remove_and_restore() {
    let temp = TempDir::new().unwrap();
    let loc = locations(&temp);
    let pending = ControlDeploymentState::default();
    let source = temp.path().join("review-code");
    atomic_write(
        &source.join("SKILL.md"),
        b"---\nname: review-code\ndescription: Review code\n---\nRead references/check.md\n",
    )
    .unwrap();
    atomic_write(&source.join("references/check.md"), b"original checklist").unwrap();
    atomic_write(&source.join("assets/sample.bin"), &[0, 1, 255]).unwrap();
    std::fs::create_dir_all(source.join("empty/nested")).unwrap();
    let id = import_skill(&loc, &source, None, None, CLIS.to_vec()).unwrap();
    deploy(&loc, &pending);
    for cli in CLIS {
        assert_eq!(
            read_file(&loc.target(cli).skills.join("review-code/assets/sample.bin"))
                .unwrap()
                .unwrap(),
            vec![0, 1, 255]
        );
        assert!(loc
            .target(cli)
            .skills
            .join("review-code/empty/nested")
            .is_dir());
    }
    atomic_write(&source.join("references/check.md"), b"updated checklist").unwrap();
    import_skill(&loc, &source, Some(&id), Some(1), CLIS.to_vec()).unwrap();
    deploy(&loc, &pending);
    let restore = restore_preview(&loc, &pending).unwrap();
    apply(&loc, restore.id, &pending).unwrap();
    assert_eq!(
        read_file(
            &loc.target(Cli::Claude)
                .skills
                .join("review-code/references/check.md")
        )
        .unwrap()
        .unwrap(),
        b"original checklist"
    );
    set_targets(&loc, &id, 2, vec![]).unwrap();
    deploy(&loc, &pending);
    for cli in CLIS {
        assert!(!loc.target(cli).skills.join("review-code").exists());
    }
    delete(&loc, &id, 3).unwrap();
    assert!(inspect(&loc).unwrap().resources.is_empty());
}

#[test]
fn skill_drift_and_invalid_import_do_not_overwrite_user_files() {
    let temp = TempDir::new().unwrap();
    let loc = locations(&temp);
    let source = temp.path().join("safe-skill");
    atomic_write(&source.join("SKILL.md"), b"missing frontmatter").unwrap();
    assert!(import_skill(&loc, &source, None, None, CLIS.to_vec()).is_err());
    atomic_write(
        &source.join("SKILL.md"),
        b"---\nname: safe-skill\ndescription: test\n---\nbody",
    )
    .unwrap();
    import_skill(&loc, &source, None, None, CLIS.to_vec()).unwrap();
    let pending = ControlDeploymentState::default();
    deploy(&loc, &pending);
    let changed = loc.target(Cli::Claude).skills.join("safe-skill/local.txt");
    atomic_write(&changed, b"user content").unwrap();
    assert!(preview(&loc, &pending).unwrap_err().contains("changed"));
    assert!(restore_preview(&loc, &pending).is_err());
    assert_eq!(read_file(&changed).unwrap().unwrap(), b"user content");
    assert!(skills::valid_name("../escape").is_err());
    assert!(skills::valid_name("NUL").is_err());
}

#[test]
fn native_stdio_keeps_arguments_as_array_and_rejects_unsafe_transport() {
    let data = McpData {
        config: McpConfig {
            transport: McpTransport::Stdio,
            command: "C:\\Program Files\\node.exe".into(),
            args: vec!["C:\\skill files\\server.js".into(), "--label=a & b".into()],
            url: String::new(),
            oauth: false,
        },
        env: BTreeMap::from([("KEY".into(), "value".into())]),
        headers: BTreeMap::new(),
        native: BTreeMap::new(),
    };
    mcp::validate(&data).unwrap();
    for cli in CLIS {
        let native = mcp::native(&data, cli).unwrap();
        assert_eq!(native["args"][1], "--label=a & b");
        assert_eq!(native["env"]["KEY"], "value");
    }
    assert!(mcp::import(
        Cli::Claude,
        &json!({"type":"sse","url":"https://example.com"})
    )
    .is_err());
    let mut bad = data;
    bad.config.transport = McpTransport::Http;
    bad.config.url = "file:///etc/passwd".into();
    assert!(mcp::validate(&bad).is_err());
}

#[test]
fn native_options_and_disabled_state_are_preserved_and_not_silently_shared() {
    let value = json!({"url":"https://example.com/mcp","enabled":false,"enabled_tools":["read"]});
    let data = mcp::import(Cli::Codex, &value).unwrap();
    assert_eq!(mcp::native(&data, Cli::Codex).unwrap(), value);
    assert!(mcp::native(&data, Cli::Claude)
        .unwrap_err()
        .contains("enabled_tools"));
    let portable = mcp::import(Cli::Codex, &json!({"url":"https://example.com/mcp"})).unwrap();
    assert_eq!(
        mcp::native(&portable, Cli::Agy).unwrap()["serverUrl"],
        "https://example.com/mcp"
    );
}

#[test]
fn revisions_protect_saved_secrets_and_empty_maps_clear_them() {
    let temp = TempDir::new().unwrap();
    let loc = locations(&temp);
    let id = save_mcp(&loc, http("docs")).unwrap();
    let mut request = http("docs");
    request.id = Some(id.clone());
    request.revision = Some(1);
    request.headers = None;
    save_mcp(&loc, request).unwrap();
    assert_eq!(
        edit_mcp(&loc, &id).unwrap().header_names,
        vec!["Authorization"]
    );
    assert!(set_targets(&loc, &id, 1, vec![])
        .unwrap_err()
        .contains("changed"));
    let mut request = http("docs");
    request.id = Some(id.clone());
    request.revision = Some(2);
    request.headers = Some(BTreeMap::new());
    save_mcp(&loc, request).unwrap();
    assert!(edit_mcp(&loc, &id).unwrap().header_names.is_empty());
    let pending = ControlDeploymentState::default();
    deploy(&loc, &pending);
    let bytes = read_file(&loc.target(Cli::Claude).mcp).unwrap().unwrap();
    assert!(
        serde_json::from_slice::<serde_json::Value>(&bytes).unwrap()["mcpServers"]["docs"]
            .get("headers")
            .is_none()
    );
}

#[test]
fn skill_edit_after_preview_prevents_every_client_write() {
    let temp = TempDir::new().unwrap();
    let loc = locations(&temp);
    let source = temp.path().join("example");
    atomic_write(
        &source.join("SKILL.md"),
        b"---\nname: example\ndescription: test\n---\nbody",
    )
    .unwrap();
    import_skill(&loc, &source, None, None, CLIS.to_vec()).unwrap();
    let pending = ControlDeploymentState::default();
    let plan = preview(&loc, &pending).unwrap();
    let external = loc.target(Cli::Codex).skills.join("example/user.txt");
    atomic_write(&external, b"user change").unwrap();
    assert!(apply(&loc, plan.id, &pending)
        .unwrap_err()
        .contains("Changed outside"));
    assert!(!loc.target(Cli::Agy).skills.exists());
    assert_eq!(read_file(&external).unwrap().unwrap(), b"user change");
}

#[test]
fn corrupt_client_config_keeps_library_and_conflict_details_visible() {
    let temp = TempDir::new().unwrap();
    let loc = locations(&temp);
    save_mcp(&loc, http("docs")).unwrap();
    let pending = ControlDeploymentState::default();
    deploy(&loc, &pending);
    atomic_write(&loc.target(Cli::Claude).mcp, b"{").unwrap();
    let status = inspect(&loc).unwrap();
    assert!(status.can_restore);
    assert_eq!(status.resources[0].statuses[1].state, "conflict");
    assert!(status.targets[1]
        .error
        .as_ref()
        .unwrap()
        .contains("Invalid MCP JSON"));
    assert!(preview(&loc, &pending).is_err());
    assert_eq!(
        read_file(&loc.target(Cli::Claude).mcp).unwrap().unwrap(),
        b"{"
    );
}

#[test]
fn discovery_preserves_skills_when_mcp_is_invalid() {
    for cli in CLIS {
        let temp = TempDir::new().unwrap();
        let loc = locations(&temp);
        let target = loc.target(cli);
        atomic_write(&target.mcp, b"{").unwrap();
        let content = b"---\nname: example\ndescription: Example\n---\nInstructions";
        atomic_write(&target.skills.join("example/SKILL.md"), content).unwrap();

        let status = inspect(&loc).unwrap();
        assert!(status
            .targets
            .iter()
            .find(|t| t.cli == cli)
            .unwrap()
            .error
            .as_ref()
            .unwrap()
            .contains("Invalid MCP"));
        let skill = status
            .existing
            .iter()
            .find(|resource| {
                resource.cli == cli
                    && resource.kind == ResourceKind::Skill
                    && resource.name == "example"
            })
            .expect("valid Skill must remain discoverable when MCP is invalid");
        assert_eq!(
            skill.path,
            target.skills.join("example").display().to_string()
        );
        assert!(!skill.managed);
        assert!(skill.problem.is_none());
        let id = import_existing(&loc, cli, skill.kind, &skill.name).unwrap();
        let catalog = store::load(&loc).unwrap();
        assert_eq!(catalog.resources[0].id, id);
        let Payload::Skill { files, .. } = &catalog.resources[0].payload else {
            panic!("Skill expected")
        };
        assert_eq!(files["SKILL.md"].as_deref(), Some(content.as_slice()));
        assert_eq!(read_file(&target.mcp).unwrap().unwrap(), b"{");
    }
}

#[test]
fn discovery_keeps_mcp_visible_and_reports_both_scan_errors() {
    let temp = TempDir::new().unwrap();
    let loc = locations(&temp);
    let target = loc.target(Cli::Claude);
    atomic_write(
        &target.mcp,
        br#"{"mcpServers":{"docs":{"command":"example"}}}"#,
    )
    .unwrap();
    atomic_write(&target.skills, b"not a directory").unwrap();
    let status = inspect(&loc).unwrap();
    assert!(status.existing.iter().any(|resource| {
        resource.cli == Cli::Claude && resource.kind == ResourceKind::Mcp && resource.name == "docs"
    }));
    let error = status.targets[1].error.as_ref().unwrap();
    assert!(error.contains("Skills:"), "{error}");
    assert!(
        error.contains(&target.skills.display().to_string()),
        "{error}"
    );

    atomic_write(&target.mcp, b"{").unwrap();
    let status = inspect(&loc).unwrap();
    let error = status.targets[1].error.as_ref().unwrap();
    assert!(error.contains("MCP: Invalid MCP JSON"), "{error}");
    assert!(error.contains("Skills:"), "{error}");
    assert!(
        error.contains(&target.skills.display().to_string()),
        "{error}"
    );
}

#[test]
fn overlapping_target_roots_are_rejected_before_any_write() {
    let temp = TempDir::new().unwrap();
    let mut loc = locations(&temp);
    loc.targets[1].skills = loc.targets[0].skills.clone();
    save_mcp(&loc, http("docs")).unwrap();
    assert!(preview(&loc, &ControlDeploymentState::default())
        .unwrap_err()
        .contains("overlap"));
    for cli in CLIS {
        assert!(!loc.target(cli).mcp.exists());
    }
}

#[test]
fn junction_import_and_linked_target_are_rejected() {
    let temp = TempDir::new().unwrap();
    let loc = locations(&temp);
    let source = temp.path().join("source");
    atomic_write(
        &source.join("SKILL.md"),
        b"---\nname: source\ndescription: test\n---\nbody",
    )
    .unwrap();
    let junction = temp.path().join("linked");
    let mut command = std::process::Command::new("powershell.exe");
    use std::os::windows::process::CommandExt;
    let result = command.creation_flags(0x08000000)
        .args(["-NoProfile","-NonInteractive","-Command","$ErrorActionPreference='Stop'; New-Item -ItemType Junction -Path $env:STUDIO_TEST_LINK -Target $env:STUDIO_TEST_SOURCE | Out-Null"])
        .env("STUDIO_TEST_LINK", &junction).env("STUDIO_TEST_SOURCE", &source).output().unwrap();
    assert!(
        result.status.success(),
        "{}",
        String::from_utf8_lossy(&result.stderr)
    );
    assert!(import_skill(&loc, &junction, None, None, CLIS.to_vec())
        .unwrap_err()
        .contains("Linked paths"));
    assert!(skills::safe_path(&junction.join("nested/SKILL.md")).is_err());
    assert_eq!(
        read_file(&source.join("SKILL.md")).unwrap().unwrap(),
        b"---\nname: source\ndescription: test\n---\nbody"
    );
}
