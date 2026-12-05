use super::*;
use crate::providers::{
    shell,
    store::{KeyChange, ProviderAuth, ProviderConfig, SaveProvider},
};
use std::{fs, process::Command};
use tempfile::TempDir;

mod connection;

fn fixture(cli: Cli) -> (TempDir, Locations) {
    let root = tempfile::tempdir().unwrap();
    let loc = Locations {
        cli,
        home: root.path().join("home 空间's"),
        config: root.path().join("cli").join(if cli == Cli::Codex {
            "config.toml"
        } else {
            "settings.json"
        }),
        data: root.path().join("data 空间's"),
    };
    fs::create_dir_all(&loc.home).unwrap();
    (root, loc)
}

fn request(cli: Cli, name: &str) -> SaveProvider {
    SaveProvider {
        cli,
        id: None,
        revision: None,
        config: ProviderConfig {
            name: name.into(),
            base_url: "https://gateway.example/v1".into(),
            model: "fixture-model".into(),
            auth: ProviderAuth::Bearer,
            opus_model: String::new(),
            sonnet_model: String::new(),
            haiku_model: String::new(),
            codex_connection: None,
        },
        key: KeyChange::Replace {
            value: "fixture-secret-alpha".into(),
        },
    }
}

fn switch(loc: &Locations, id: Option<String>, pending: &ProviderDeploymentState) -> ProviderPlan {
    prepare(loc, SwitchProvider { cli: loc.cli, id }, pending).unwrap()
}

#[test]
fn provider_catalog_crud_revisions_and_keys_remain_encrypted() {
    let (_root, loc) = fixture(Cli::Claude);
    assert!(store::load(&loc).unwrap().providers.is_empty());
    let first = store::save(&loc, request(loc.cli, "First")).unwrap();
    let second = store::duplicate(&loc, &first.id, "Second".into()).unwrap();
    assert_ne!(first.id, second.id);
    let persisted = fs::read(loc.data.join("providers.bin")).unwrap();
    assert!(!persisted.windows(20).any(|w| w == b"fixture-secret-alpha"));
    let catalog = store::load(&loc).unwrap();
    assert_eq!(catalog.providers.len(), 2);
    assert_eq!(
        catalog.providers[1].key.as_deref(),
        Some("fixture-secret-alpha")
    );
    let mut edit = request(loc.cli, "Renamed");
    edit.id = Some(first.id.clone());
    edit.revision = Some(first.revision);
    edit.key = KeyChange::Keep;
    let edited = store::save(&loc, edit).unwrap();
    assert_eq!(edited.revision, 2);
    assert_eq!(
        store::load(&loc).unwrap().providers[0].key.as_deref(),
        Some("fixture-secret-alpha")
    );
    let mut stale = request(loc.cli, "Stale");
    stale.id = Some(first.id.clone());
    stale.revision = Some(1);
    assert!(store::save(&loc, stale).err().unwrap().contains("changed"));
    let mut clear = request(loc.cli, "Renamed");
    clear.id = Some(first.id.clone());
    clear.revision = Some(2);
    clear.key = KeyChange::Clear;
    assert!(!store::save(&loc, clear).unwrap().has_key);
    store::delete(&loc, &second.id, second.revision).unwrap();
    assert_eq!(store::load(&loc).unwrap().providers.len(), 1);
    assert!(!serde_json::to_string(&edited)
        .unwrap()
        .contains("fixture-secret"));
}

#[test]
fn provider_boundary_validation_rejects_unsafe_inputs() {
    let (_root, loc) = fixture(Cli::Codex);
    for url in [
        "ftp://example.com",
        "https://user:secret@example.com",
        "https://example.com?key=secret",
        "https://example.com/#fragment",
        "https://example.com\nBAD=1",
    ] {
        let mut req = request(loc.cli, "Gateway");
        req.config.base_url = url.into();
        let error = store::save(&loc, req).err().unwrap();
        assert!(!error.contains("secret"));
    }
    for key in ["", " leading", "a\nb", "a\0b"] {
        let mut req = request(loc.cli, "Gateway");
        req.key = KeyChange::Replace { value: key.into() };
        assert!(store::save(&loc, req).is_err());
    }
    let mut req = request(loc.cli, "Gateway");
    req.config.model.clear();
    assert!(store::save(&loc, req).is_err());
    let mut req = request(loc.cli, "Gateway");
    req.config.opus_model = "opus".into();
    assert!(store::save(&loc, req).is_err());
    assert!(read_file(&loc.data.join("providers.bin"))
        .unwrap()
        .is_none());
}

#[test]
fn providers_switch_all_platforms_preserve_settings_and_restore() {
    for cli in [Cli::Agy, Cli::Claude, Cli::Codex] {
        let (_root, loc) = fixture(cli);
        let original = if cli == Cli::Codex {
            b"# keep comment\nmodel = 'original-model'\n[tui]\nstatus_line = ['model-name']\n[mcp_servers.custom]\ncommand = 'server'\n".to_vec()
        } else {
            br#"{"statusLine":{"type":"command","command":"keep"},"env":{"UNRELATED":"yes"},"title":{"enabled":true}}"#.to_vec()
        };
        atomic_write(&loc.config, &original).unwrap();
        let a = store::save(&loc, request(cli, "A")).unwrap();
        let mut req = request(cli, "B");
        req.config.model = "model-b".into();
        req.key = KeyChange::Replace {
            value: "fixture-secret-beta".into(),
        };
        let b = store::save(&loc, req).unwrap();
        let pending = ProviderDeploymentState::default();
        let plan = switch(&loc, Some(a.id.clone()), &pending);
        assert!(!serde_json::to_string(&plan)
            .unwrap()
            .contains("fixture-secret"));
        assert_eq!(fs::read(&loc.config).unwrap(), original);
        apply(&loc, plan.id, &pending).unwrap();
        let config_a = fs::read(&loc.config).unwrap();
        assert_eq!(read_state(&loc).unwrap().active.unwrap().id, a.id);
        assert!(store::delete(&loc, &a.id, a.revision).is_err());
        if cli == Cli::Codex {
            let text = String::from_utf8(config_a.clone()).unwrap();
            assert!(text.contains("# keep comment"));
            assert!(text.contains("mcp_servers.custom"));
            assert!(text.contains("status_line"));
            assert!(!text.contains("fixture-secret"));
            let doc: toml_edit::DocumentMut = text.parse().unwrap();
            assert_eq!(doc["model_provider"].as_str(), Some("custom"));
            assert_eq!(doc["model"].as_str(), Some("fixture-model"));
            assert_eq!(
                doc["model_providers"]["custom"]["base_url"].as_str(),
                Some("https://gateway.example/v1")
            );
            assert_eq!(
                doc["model_providers"]["custom"]["wire_api"].as_str(),
                Some("responses")
            );
            assert_eq!(
                doc["model_providers"]["custom"]["auth"]["command"].as_str(),
                Some(shell::powershell().to_string_lossy().as_ref())
            );
            for field in [
                "env_key",
                "requires_openai_auth",
                "experimental_bearer_token",
            ] {
                assert!(doc["model_providers"]["custom"].get(field).is_none());
            }
        } else {
            let json: serde_json::Value = serde_json::from_slice(&config_a).unwrap();
            assert_eq!(json["statusLine"]["command"], "keep");
            assert_eq!(json["env"]["UNRELATED"], "yes");
            assert_eq!(json["title"]["enabled"], true);
            if cli == Cli::Agy {
                assert_eq!(json["modelProvider"], "gemini");
                assert!(fs::read_to_string(loc.home.join(".agy_env"))
                    .unwrap()
                    .contains("GEMINI_API_KEY=\"fixture-secret-alpha\""));
            } else {
                assert_eq!(json["env"]["ANTHROPIC_AUTH_TOKEN"], "fixture-secret-alpha");
                assert_eq!(
                    json["env"]["ANTHROPIC_BASE_URL"],
                    "https://gateway.example/v1"
                );
                assert_eq!(json["model"], "fixture-model");
            }
        }
        let plan = switch(&loc, Some(b.id.clone()), &pending);
        apply(&loc, plan.id, &pending).unwrap();
        assert_eq!(read_state(&loc).unwrap().active.unwrap().id, b.id);
        if cli == Cli::Agy {
            assert!(fs::read_to_string(loc.home.join(".agy_env"))
                .unwrap()
                .contains("fixture-secret-beta"));
        } else if cli == Cli::Claude {
            let doc: serde_json::Value =
                serde_json::from_slice(&fs::read(&loc.config).unwrap()).unwrap();
            assert_eq!(doc["env"]["ANTHROPIC_AUTH_TOKEN"], "fixture-secret-beta");
            assert_eq!(doc["model"], "model-b");
        } else {
            let doc: toml_edit::DocumentMut =
                fs::read_to_string(&loc.config).unwrap().parse().unwrap();
            assert_eq!(doc["model_provider"].as_str(), Some("custom"));
            assert_eq!(doc["model"].as_str(), Some("model-b"));
            assert!(!loc.config.with_file_name("auth.json").exists());
        }
        let backup = fs::read(
            loc.data
                .join(read_state(&loc).unwrap().last_backup.unwrap()),
        )
        .unwrap();
        assert!(backup.starts_with(protected_storage::MAGIC));
        let restore = restore_preview(&loc, &pending).unwrap();
        apply(&loc, restore.id, &pending).unwrap();
        assert_eq!(fs::read(&loc.config).unwrap(), config_a);
        assert_eq!(read_state(&loc).unwrap().active.unwrap().id, a.id);
        let default = switch(&loc, None, &pending);
        apply(&loc, default.id, &pending).unwrap();
        assert!(read_state(&loc).unwrap().active.is_none());
        if cli == Cli::Agy {
            assert!(!String::from_utf8(fs::read(&loc.config).unwrap())
                .unwrap()
                .contains("modelProvider"));
            assert!(!fs::read_to_string(loc.home.join(".agy_env"))
                .unwrap()
                .contains("GEMINI_API_KEY"));
            assert!(!loc.home.join("profile.ps1").exists());
        }
        if cli == Cli::Claude {
            assert!(!String::from_utf8(fs::read(&loc.config).unwrap())
                .unwrap()
                .contains("ANTHROPIC_AUTH_TOKEN"));
        }
        if cli == Cli::Codex {
            let text = fs::read_to_string(&loc.config).unwrap();
            assert!(text.contains("model_provider = \"openai\""));
            assert!(text.contains("original-model"));
        }
    }
}

#[test]
fn codex_switch_keeps_custom_id_and_preserves_provider_options() {
    let (_root, loc) = fixture(Cli::Codex);
    let original = br#"model_provider = 'studio_1'
model = 'old-model'
[model_providers.studio_1]
name = 'Legacy provider'
base_url = 'https://legacy.example/v1'
[model_providers.custom]
name = 'Existing custom'
base_url = 'https://old.example/v1'
env_key = 'OLD_KEY'
requires_openai_auth = true
experimental_bearer_token = 'old-fixture-key'
request_max_retries = 2 # keep retry policy
[model_providers.custom.http_headers]
X-Client = 'keep-client'
[model_providers.custom.auth]
command = 'old-helper'
args = ['old-argument']
timeout_ms = 8000
refresh_interval_ms = 90000
"#;
    atomic_write(&loc.config, original).unwrap();
    let a = store::save(&loc, request(loc.cli, "A")).unwrap();
    let mut req = request(loc.cli, "B");
    req.config.base_url = "https://second.example/v1".into();
    req.config.model = "model-b".into();
    req.key = KeyChange::Replace {
        value: "fixture-secret-beta".into(),
    };
    let b = store::save(&loc, req).unwrap();
    let pending = ProviderDeploymentState::default();
    let mut config_a = Vec::new();
    for (provider, endpoint, model, key) in [
        (
            &a,
            "https://gateway.example/v1",
            "fixture-model",
            "fixture-secret-alpha",
        ),
        (
            &b,
            "https://second.example/v1",
            "model-b",
            "fixture-secret-beta",
        ),
    ] {
        let plan = switch(&loc, Some(provider.id.clone()), &pending);
        apply(&loc, plan.id, &pending).unwrap();
        let text = fs::read_to_string(&loc.config).unwrap();
        let doc: toml_edit::DocumentMut = text.parse().unwrap();
        assert_eq!(doc["model_provider"].as_str(), Some("custom"));
        assert_eq!(doc["model"].as_str(), Some(model));
        let entry = &doc["model_providers"]["custom"];
        assert_eq!(entry["name"].as_str(), Some(provider.config.name.as_str()));
        assert_eq!(entry["base_url"].as_str(), Some(endpoint));
        assert_eq!(entry["request_max_retries"].as_integer(), Some(2));
        assert_eq!(
            entry["http_headers"]["X-Client"].as_str(),
            Some("keep-client")
        );
        assert_eq!(entry["auth"]["timeout_ms"].as_integer(), Some(8000));
        assert_eq!(
            entry["auth"]["refresh_interval_ms"].as_integer(),
            Some(90000)
        );
        for field in [
            "env_key",
            "requires_openai_auth",
            "experimental_bearer_token",
        ] {
            assert!(entry.get(field).is_none());
        }
        let credential = loc.data.join(format!("key-{}.bin", provider.id));
        let args = entry["auth"]["args"].as_array().unwrap();
        assert_eq!(args.len(), 8);
        assert_eq!(
            args.get(7).unwrap().as_str(),
            Some(credential.to_string_lossy().as_ref())
        );
        assert_eq!(
            protected_storage::unprotect(&fs::read(credential).unwrap()).unwrap(),
            key.as_bytes()
        );
        assert_eq!(
            doc["model_providers"]["studio_1"]["name"].as_str(),
            Some("Legacy provider")
        );
        assert_eq!(
            doc["model_providers"]["studio_1"]["base_url"].as_str(),
            Some("https://legacy.example/v1")
        );
        assert_eq!(doc["model_providers"].as_table().unwrap().len(), 2);
        assert!(text.contains("# keep retry policy"));
        assert!(!text.contains("fixture-secret"));
        assert_eq!(
            inspect(&loc).unwrap().active_id.as_deref(),
            Some(provider.id.as_str())
        );
        if provider.id == a.id {
            config_a = text.into_bytes();
        }
    }
    let restore = restore_preview(&loc, &pending).unwrap();
    apply(&loc, restore.id, &pending).unwrap();
    assert_eq!(fs::read(&loc.config).unwrap(), config_a);
    assert_eq!(
        inspect(&loc).unwrap().active_id.as_deref(),
        Some(a.id.as_str())
    );
}

#[test]
fn config_snapshots_reject_changes_during_preparation() {
    for cli in [Cli::Agy, Cli::Claude, Cli::Codex] {
        let (_root, loc) = fixture(cli);
        let (original, external) = if cli == Cli::Codex {
            (
                b"approval_policy = 'on-request'\n".as_slice(),
                b"approval_policy = 'never'\n".as_slice(),
            )
        } else {
            (
                br#"{"permissions":{"allow":["Read"]}}"#.as_slice(),
                br#"{"permissions":{"allow":["Read","Edit"]}}"#.as_slice(),
            )
        };
        atomic_write(&loc.config, original).unwrap();
        store::save(&loc, request(cli, "Gateway")).unwrap();
        let catalog = store::load(&loc).unwrap();
        let before = read_file(&loc.config).unwrap();
        let after = adapters::configuration(
            &loc,
            before.as_deref(),
            None,
            Some(&catalog.providers[0]),
            None,
        )
        .unwrap();
        let fields = adapters::changed_keys(cli, before.as_deref(), &after).unwrap();
        // A CLI save happens after rendering but before recording the transaction.
        atomic_write(&loc.config, external).unwrap();
        let mut files = Vec::new();
        let mut changes = Vec::new();
        file(
            &mut files,
            &mut changes,
            loc.config.clone(),
            before,
            after,
            fields,
        );
        let refs: Vec<_> = files.iter().collect();
        let error = commit_files(&refs, true, &loc.data.join("backup.bin"), || Ok(())).unwrap_err();
        assert!(error.contains("File changed since the snapshot"));
        assert_eq!(fs::read(&loc.config).unwrap(), external);
    }
}

#[test]
fn agy_env_snapshots_reject_changes_during_preparation() {
    let original = b"GEMINI_API_KEY=old\nKEEP=original\n".as_slice();
    let external = b"GEMINI_API_KEY=old\nKEEP=external\n".as_slice();
    for (initial, concurrent) in [
        (Some(original), Some(external)),
        (None, Some(external)),
        (Some(original), None),
    ] {
        let (_root, loc) = fixture(Cli::Agy);
        let path = loc.home.join(".agy_env");
        if let Some(bytes) = initial {
            atomic_write(&path, bytes).unwrap();
        }
        let before = read_file(&path).unwrap();
        let after = shell::env_file(
            before.as_deref().unwrap_or_default(),
            Some("new-key"),
            "https://gateway.example",
        )
        .unwrap();
        // Cover edits, creation and deletion while preparing the merged env file.
        if let Some(bytes) = concurrent {
            atomic_write(&path, bytes).unwrap();
        } else {
            fs::remove_file(&path).unwrap();
        }
        let mut files = Vec::new();
        let mut changes = Vec::new();
        file(
            &mut files,
            &mut changes,
            path.clone(),
            before,
            after,
            vec!["GEMINI_API_KEY / GOOGLE_GEMINI_BASE_URL".into()],
        );
        let refs: Vec<_> = files.iter().collect();
        let error = commit_files(&refs, true, &loc.data.join("backup.bin"), || Ok(())).unwrap_err();
        assert!(error.contains("File changed since the snapshot"));
        assert_eq!(read_file(&path).unwrap().as_deref(), concurrent);
    }
}

#[test]
fn provider_previews_reject_file_catalog_and_destination_drift() {
    let (_root, mut loc) = fixture(Cli::Claude);
    let a = store::save(&loc, request(loc.cli, "A")).unwrap();
    let pending = ProviderDeploymentState::default();
    let plan = switch(&loc, Some(a.id.clone()), &pending);
    atomic_write(&loc.config, b"{\"external\":true}").unwrap();
    assert!(apply(&loc, plan.id, &pending)
        .unwrap_err()
        .contains("changed"));
    let plan = switch(&loc, Some(a.id.clone()), &pending);
    store::save(&loc, request(loc.cli, "B")).unwrap();
    assert!(apply(&loc, plan.id, &pending)
        .unwrap_err()
        .contains("changed"));
    let plan = switch(&loc, Some(a.id), &pending);
    loc.config = loc.home.join("different.json");
    assert!(apply(&loc, plan.id, &pending).is_err());
    assert!(read_state(&loc).unwrap().active.is_none());
}

#[test]
fn saving_active_provider_does_not_change_deployed_key_and_restore_rejects_external_edits() {
    let (_root, loc) = fixture(Cli::Codex);
    let a = store::save(&loc, request(loc.cli, "A")).unwrap();
    let pending = ProviderDeploymentState::default();
    let plan = switch(&loc, Some(a.id.clone()), &pending);
    apply(&loc, plan.id, &pending).unwrap();
    let path = loc.data.join(format!("key-{}.bin", a.id));
    let deployed = fs::read(&path).unwrap();
    let configuration = fs::read(&loc.config).unwrap();
    let mut edit = request(loc.cli, "A edited");
    edit.id = Some(a.id);
    edit.revision = Some(1);
    edit.config.base_url = "https://different.example/v1".into();
    edit.config.model = "different-model".into();
    edit.key = KeyChange::Replace {
        value: "new-secret".into(),
    };
    store::save(&loc, edit).unwrap();
    assert_eq!(fs::read(path).unwrap(), deployed);
    assert_eq!(fs::read(&loc.config).unwrap(), configuration);
    assert!(inspect(&loc).unwrap().pending_changes);
    atomic_write(&loc.config, b"# user edited after deployment\n").unwrap();
    assert!(restore_preview(&loc, &pending)
        .err()
        .unwrap()
        .contains("changed"));
    assert!(inspect(&loc).unwrap().drifted);
}

#[test]
fn claude_auth_switch_removes_conflicts_and_preserves_unrelated_env() {
    let (_root, loc) = fixture(Cli::Claude);
    atomic_write(&loc.config, br#"{"apiKeyHelper":"old helper","env":{"ANTHROPIC_AUTH_TOKEN":"old-secret","CLAUDE_CODE_USE_BEDROCK":"1","KEEP":"yes"}}"#).unwrap();
    let mut req = request(loc.cli, "API key");
    req.config.auth = ProviderAuth::ApiKey;
    req.config.opus_model = "my-opus".into();
    let provider = store::save(&loc, req).unwrap();
    let pending = ProviderDeploymentState::default();
    let plan = switch(&loc, Some(provider.id), &pending);
    let fields = &plan.changes[0].fields;
    assert!(fields.contains(&"apiKeyHelper".into()));
    assert!(fields.contains(&"env.CLAUDE_CODE_USE_BEDROCK".into()));
    apply(&loc, plan.id, &pending).unwrap();
    let doc: serde_json::Value = serde_json::from_slice(&fs::read(&loc.config).unwrap()).unwrap();
    assert_eq!(doc["env"]["ANTHROPIC_API_KEY"], "fixture-secret-alpha");
    assert!(doc["env"].get("ANTHROPIC_AUTH_TOKEN").is_none());
    assert_eq!(doc["env"]["ANTHROPIC_DEFAULT_OPUS_MODEL"], "my-opus");
    assert_eq!(doc["env"]["KEEP"], "yes");
}

#[test]
fn agy_env_edits_only_connection_fields_and_preserves_layout() {
    for prefix in [b"".as_slice(), b"\xef\xbb\xbf".as_slice()] {
        for newline in ["\n", "\r\n"] {
            let original = format!("# header{newline}GEMINI_API_KEY=old{newline}# middle{newline}KEEP=value{newline} GOOGLE_GEMINI_BASE_URL=https://old.example");
            let bytes = [prefix, original.as_bytes()].concat();
            let updated = shell::env_file(&bytes, Some("new"), "https://new.example").unwrap();
            let expected = format!("# header{newline}GEMINI_API_KEY=\"new\"{newline}# middle{newline}KEEP=value{newline} GOOGLE_GEMINI_BASE_URL=https://new.example");
            assert_eq!(updated, [prefix, expected.as_bytes()].concat());
            assert_eq!(
                shell::env_file(&updated, Some("new"), "https://new.example").unwrap(),
                updated
            );
            let cleared = format!("# header{newline}# middle{newline}KEEP=value{newline}");
            assert_eq!(
                shell::env_file(&updated, None, "").unwrap(),
                [prefix, cleared.as_bytes()].concat()
            );
        }
    }
    assert_eq!(
        shell::env_file(b"# comment", Some("key"), "").unwrap(),
        b"# comment\nGEMINI_API_KEY=\"key\"\nGOOGLE_GEMINI_BASE_URL=\n"
    );
    assert_eq!(
        shell::env_file(
            b"GEMINI_API_KEY=\"key\"\nGOOGLE_GEMINI_BASE_URL=https://old.example",
            Some("key"),
            ""
        )
        .unwrap(),
        b"GEMINI_API_KEY=\"key\"\nGOOGLE_GEMINI_BASE_URL="
    );
    assert_eq!(
        shell::env_file(b"", Some("key"), "").unwrap(),
        b"\xef\xbb\xbfGEMINI_API_KEY=\"key\"\r\nGOOGLE_GEMINI_BASE_URL=\r\n"
    );
    assert!(shell::env_file(b"GEMINI_API_KEY=a\nGEMINI_API_KEY=b", Some("key"), "").is_err());
    assert!(shell::env_file(
        b"GOOGLE_GEMINI_BASE_URL=a\nGOOGLE_GEMINI_BASE_URL=b",
        Some("key"),
        ""
    )
    .is_err());
    assert!(shell::env_file(b"\xff", Some("key"), "").is_err());
}

#[test]
fn agy_switch_and_restore_preserve_model_profiles_and_unrelated_settings() {
    let (_root, loc) = fixture(Cli::Agy);
    let original = br#"{ "modelProvider": "gemini", "model": "Chosen label", "statusLine": {"command":"keep"}, "permissions": {"allow":["read"]} }"#;
    atomic_write(&loc.config, original).unwrap();
    let profile = loc.home.join("profile.ps1");
    let user_function = b"# theme\nfunction agy { & agy.exe @args }\n";
    atomic_write(&profile, user_function).unwrap();
    let a = store::save(&loc, request(loc.cli, "A")).unwrap();
    let mut req = request(loc.cli, "B");
    req.config.base_url = "https://second.example".into();
    req.config.model = "must-not-override".into();
    req.key = KeyChange::Replace {
        value: "second-key".into(),
    };
    let b = store::save(&loc, req).unwrap();
    let pending = ProviderDeploymentState::default();
    let plan = switch(&loc, Some(a.id), &pending);
    assert_eq!(plan.changes.len(), 1);
    assert_eq!(
        plan.changes[0].path,
        loc.home.join(".agy_env").display().to_string()
    );
    apply(&loc, plan.id, &pending).unwrap();
    let env_a = fs::read(loc.home.join(".agy_env")).unwrap();
    let plan = switch(&loc, Some(b.id), &pending);
    apply(&loc, plan.id, &pending).unwrap();
    assert_eq!(fs::read(&loc.config).unwrap(), original);
    assert_eq!(fs::read(&profile).unwrap(), user_function);
    assert!(!loc.data.join("agy-runtime.json").exists());
    let env_b = fs::read_to_string(loc.home.join(".agy_env")).unwrap();
    assert!(env_b.contains("second-key"));
    assert!(env_b.contains("https://second.example"));
    assert_eq!(
        read_state(&loc)
            .unwrap()
            .files
            .iter()
            .map(|f| f.path.clone())
            .collect::<Vec<_>>(),
        [loc.config.clone(), loc.home.join(".agy_env")]
    );

    // User edits to the launcher are outside the switch/restore transaction.
    atomic_write(&profile, b"# user changed launcher").unwrap();
    assert!(!inspect(&loc).unwrap().drifted);
    let restore = restore_preview(&loc, &pending).unwrap();
    apply(&loc, restore.id, &pending).unwrap();
    assert_eq!(fs::read(loc.home.join(".agy_env")).unwrap(), env_a);
    assert_eq!(fs::read(&loc.config).unwrap(), original);
    assert_eq!(fs::read(&profile).unwrap(), b"# user changed launcher");
}

#[test]
fn agy_legacy_profile_snapshots_cannot_be_restored_or_block_switching() {
    let (_root, loc) = fixture(Cli::Agy);
    let provider = store::save(&loc, request(loc.cli, "A")).unwrap();
    let original = br#"{ "modelProvider": "gemini", "model": "Keep" }"#;
    atomic_write(&loc.config, original).unwrap();
    let state = State {
        active: Some(ActiveProvider {
            id: provider.id.clone(),
            revision: provider.revision,
        }),
        last_backup: Some("backup-legacy.bin".into()),
        baseline: None,
        codex_connection_baseline: None,
        files: vec![
            FileChange {
                path: loc.config.clone(),
                before: None,
                after: original.to_vec(),
            },
            FileChange {
                path: loc.home.join("profile.ps1"),
                before: None,
                after: b"old launcher".to_vec(),
            },
            FileChange {
                path: loc.data.join("agy-runtime.json"),
                before: None,
                after: b"old runtime".to_vec(),
            },
        ],
    };
    atomic_write(
        &loc.data.join("state.bin"),
        &protected_json(&state).unwrap(),
    )
    .unwrap();
    let status = inspect(&loc).unwrap();
    assert!(!status.drifted);
    assert!(!status.can_restore);
    let pending = ProviderDeploymentState::default();
    assert!(restore_preview(&loc, &pending)
        .err()
        .unwrap()
        .contains("No provider backup"));
    let plan = switch(&loc, Some(provider.id), &pending);
    apply(&loc, plan.id, &pending).unwrap();
    assert!(inspect(&loc).unwrap().can_restore);
    assert!(!loc.home.join("profile.ps1").exists());
    assert!(!loc.data.join("agy-runtime.json").exists());
    let restore = restore_preview(&loc, &pending).unwrap();
    apply(&loc, restore.id, &pending).unwrap();
    assert!(!inspect(&loc).unwrap().can_restore);
    assert_eq!(fs::read(&loc.config).unwrap(), original);
}

#[test]
fn codex_credential_helper_decrypts_and_rejects_invalid_cipher() {
    let (root, _) = fixture(Cli::Codex);
    let helper = root.path().join("helper.ps1");
    let credential = root.path().join("token.bin");
    fs::write(
        &credential,
        protected_storage::protect(b"only-fixture-token").unwrap(),
    )
    .unwrap();
    fs::write(&helper, include_bytes!("../credential.ps1")).unwrap();
    let result = Command::new(shell::powershell())
        .args(["-NoProfile", "-NonInteractive", "-File"])
        .arg(&helper)
        .arg("-CredentialFile")
        .arg(&credential)
        .output()
        .unwrap();
    assert!(
        result.status.success(),
        "{}",
        String::from_utf8_lossy(&result.stderr)
    );
    assert_eq!(result.stdout, b"only-fixture-token");
    assert!(result.stderr.is_empty());
    fs::write(&credential, b"broken").unwrap();
    let result = Command::new(shell::powershell())
        .args(["-NoProfile", "-NonInteractive", "-File"])
        .arg(helper)
        .arg("-CredentialFile")
        .arg(credential)
        .output()
        .unwrap();
    assert!(!result.status.success());
    assert!(result.stdout.is_empty());
}

#[test]
fn codex_version_gate_rejects_old_unknown_and_accepts_supported_versions() {
    for version in [
        "codex-cli 0.171.9",
        "codex-cli 0.172",
        "codex-cli 0.172.0-beta",
        "unknown 99.0.0",
        "",
    ] {
        assert!(shell::check_codex_version(version).is_err(), "{version}");
    }
    for version in ["codex-cli 0.172.0", "codex-cli 0.173.0", "codex-cli 1.0.0"] {
        shell::check_codex_version(version).unwrap();
    }
}

#[test]
fn missing_keys_invalid_documents_and_invalid_provider_tables_never_write_configuration() {
    for cli in [Cli::Agy, Cli::Claude, Cli::Codex] {
        let (_root, loc) = fixture(cli);
        let mut req = request(cli, "No key");
        req.key = KeyChange::Keep;
        let provider = store::save(&loc, req).unwrap();
        let pending = ProviderDeploymentState::default();
        let switch = || SwitchProvider {
            cli,
            id: Some(provider.id.clone()),
        };
        assert!(prepare(&loc, switch(), &pending)
            .err()
            .unwrap()
            .contains("API key"));
        assert!(!loc.config.exists());
        let mut req = request(cli, "With key");
        req.id = Some(provider.id.clone());
        req.revision = Some(provider.revision);
        store::save(&loc, req).unwrap();
        atomic_write(&loc.config, b"invalid fixture-secret").unwrap();
        let error = prepare(&loc, switch(), &pending).err().unwrap();
        assert!(error.contains("Invalid CLI"));
        assert!(!error.contains("fixture-secret"));
        assert_eq!(fs::read(&loc.config).unwrap(), b"invalid fixture-secret");
        assert!(read_state(&loc).unwrap().active.is_none());
    }
    let (_root, loc) = fixture(Cli::Codex);
    let provider = store::save(&loc, request(loc.cli, "Invalid table")).unwrap();
    for (original, field) in [
        ("[model_providers]\ncustom = 'not a table'\n", "custom"),
        ("[model_providers.custom]\nauth = 'not a table'\n", "auth"),
    ] {
        atomic_write(&loc.config, original.as_bytes()).unwrap();
        assert_eq!(
            prepare(
                &loc,
                SwitchProvider {
                    cli: loc.cli,
                    id: Some(provider.id.clone()),
                },
                &ProviderDeploymentState::default()
            )
            .err()
            .unwrap(),
            format!("Expected TOML table: {field}")
        );
        assert_eq!(fs::read(&loc.config).unwrap(), original.as_bytes());
        assert!(!loc.data.join("state.bin").exists());
        assert!(!loc.data.join(format!("key-{}.bin", provider.id)).exists());
    }
}

#[test]
fn failed_provider_transaction_restores_configuration_and_active_record() {
    let (_root, loc) = fixture(Cli::Codex);
    atomic_write(&loc.config, b"# original\n").unwrap();
    let provider = store::save(&loc, request(loc.cli, "Gateway")).unwrap();
    let pending = ProviderDeploymentState::default();
    switch(&loc, Some(provider.id), &pending);
    let prepared = pending.0.lock().unwrap().1.take().unwrap();
    let files: Vec<_> = prepared.files.iter().collect();
    assert_eq!(
        commit_files(&files, true, &prepared.backup, || Err(
            "injected final write failure".into()
        ))
        .unwrap_err(),
        "injected final write failure"
    );
    assert_eq!(fs::read(&loc.config).unwrap(), b"# original\n");
    assert!(!loc.data.join("state.bin").exists());
    assert!(!loc.data.join("key-studio_1.bin").exists());
    assert!(!loc.data.join("statusline-studio-credential.ps1").exists());
    assert!(read_state(&loc).unwrap().active.is_none());
}

#[test]
fn deleted_previous_provider_blocks_restore_and_corrupt_catalog_fails_loudly() {
    let (_root, loc) = fixture(Cli::Claude);
    let a = store::save(&loc, request(loc.cli, "A")).unwrap();
    let b = store::save(&loc, request(loc.cli, "B")).unwrap();
    let pending = ProviderDeploymentState::default();
    let plan = switch(&loc, Some(a.id.clone()), &pending);
    apply(&loc, plan.id, &pending).unwrap();
    let plan = switch(&loc, Some(b.id.clone()), &pending);
    apply(&loc, plan.id, &pending).unwrap();
    store::delete(&loc, &a.id, a.revision).unwrap();
    assert!(restore_preview(&loc, &pending)
        .err()
        .unwrap()
        .contains("deleted"));
    assert_eq!(read_state(&loc).unwrap().active.unwrap().id, b.id);
    atomic_write(&loc.data.join("providers.bin"), b"broken cipher").unwrap();
    assert!(store::load(&loc).is_err());
    assert!(inspect(&loc).is_err());
}
