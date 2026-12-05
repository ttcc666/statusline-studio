use super::*;
use crate::providers::store::CodexConnection;

fn overrides() -> CodexConnection {
    CodexConnection {
        supports_websockets: true,
        websocket_connect_timeout_ms: Some(40000),
        stream_idle_timeout_ms: Some(60000),
        request_max_retries: Some(0),
        stream_max_retries: Some(100),
    }
}

fn document(loc: &Locations) -> toml_edit::DocumentMut {
    fs::read_to_string(&loc.config).unwrap().parse().unwrap()
}

const CONNECTION_BASELINE: &[u8] = br#"[model_providers.custom]
supports_websockets = true
websocket_connect_timeout_ms = 17000
stream_idle_timeout_ms = 88000
request_max_retries = 2
stream_max_retries = 3
"#;

#[test]
fn codex_connection_empty_overrides_remove_nonempty_baseline_values() {
    let (_root, loc) = fixture(Cli::Codex);
    atomic_write(&loc.config, CONNECTION_BASELINE).unwrap();
    let ordinary = store::save(&loc, request(loc.cli, "Ordinary")).unwrap();
    let mut req = request(loc.cli, "HTTP defaults");
    req.config.codex_connection = Some(CodexConnection {
        supports_websockets: false,
        websocket_connect_timeout_ms: None,
        stream_idle_timeout_ms: None,
        request_max_retries: None,
        stream_max_retries: None,
    });
    let http = store::save(&loc, req).unwrap();
    let pending = ProviderDeploymentState::default();
    let plan = switch(&loc, Some(http.id), &pending);
    apply(&loc, plan.id, &pending).unwrap();
    let doc = document(&loc);
    let custom = &doc["model_providers"]["custom"];
    assert_eq!(custom["supports_websockets"].as_bool(), Some(false));
    for key in [
        "websocket_connect_timeout_ms",
        "stream_idle_timeout_ms",
        "request_max_retries",
        "stream_max_retries",
    ] {
        assert!(custom.get(key).is_none(), "{key} must use the CLI default");
    }
    assert_eq!(
        read_state(&loc).unwrap().codex_connection_baseline,
        Some(CONNECTION_BASELINE.to_vec())
    );
    let plan = switch(&loc, Some(ordinary.id), &pending);
    apply(&loc, plan.id, &pending).unwrap();
    let doc = document(&loc);
    let custom = &doc["model_providers"]["custom"];
    assert_eq!(custom["supports_websockets"].as_bool(), Some(true));
    for (key, expected) in [
        ("websocket_connect_timeout_ms", 17000),
        ("stream_idle_timeout_ms", 88000),
        ("request_max_retries", 2),
        ("stream_max_retries", 3),
    ] {
        assert_eq!(custom[key].as_integer(), Some(expected), "{key}");
    }
    assert!(read_state(&loc)
        .unwrap()
        .codex_connection_baseline
        .is_none());
}

#[test]
fn codex_connection_custom_provider_round_trip_preserves_original_baseline() {
    let (_root, loc) = fixture(Cli::Codex);
    atomic_write(&loc.config, CONNECTION_BASELINE).unwrap();
    let ordinary = store::save(&loc, request(loc.cli, "Ordinary")).unwrap();
    let mut req = request(loc.cli, "WebSocket A");
    req.config.codex_connection = Some(overrides());
    let a = store::save(&loc, req).unwrap();
    let mut req = request(loc.cli, "HTTP B");
    req.config.codex_connection = Some(CodexConnection {
        supports_websockets: false,
        websocket_connect_timeout_ms: None,
        stream_idle_timeout_ms: Some(91000),
        request_max_retries: Some(7),
        stream_max_retries: None,
    });
    let b = store::save(&loc, req).unwrap();
    let pending = ProviderDeploymentState::default();
    for (provider, websocket, timeout, idle, requests, streams) in [
        (&a, true, Some(40000), Some(60000), Some(0), Some(100)),
        (&b, false, None, Some(91000), Some(7), None),
        (&a, true, Some(40000), Some(60000), Some(0), Some(100)),
    ] {
        let plan = switch(&loc, Some(provider.id.clone()), &pending);
        apply(&loc, plan.id, &pending).unwrap();
        let doc = document(&loc);
        let custom = &doc["model_providers"]["custom"];
        assert_eq!(custom["supports_websockets"].as_bool(), Some(websocket));
        for (key, expected) in [
            ("websocket_connect_timeout_ms", timeout),
            ("stream_idle_timeout_ms", idle),
            ("request_max_retries", requests),
            ("stream_max_retries", streams),
        ] {
            match expected {
                Some(expected) => assert_eq!(custom[key].as_integer(), Some(expected), "{key}"),
                None => assert!(custom.get(key).is_none(), "{key}"),
            }
        }
        let state = read_state(&loc).unwrap();
        assert_eq!(state.active.unwrap().id, provider.id);
        assert_eq!(
            state.codex_connection_baseline,
            Some(CONNECTION_BASELINE.to_vec())
        );
    }
    let plan = switch(&loc, Some(ordinary.id), &pending);
    apply(&loc, plan.id, &pending).unwrap();
    let doc = document(&loc);
    let custom = &doc["model_providers"]["custom"];
    assert_eq!(custom["supports_websockets"].as_bool(), Some(true));
    for (key, expected) in [
        ("websocket_connect_timeout_ms", 17000),
        ("stream_idle_timeout_ms", 88000),
        ("request_max_retries", 2),
        ("stream_max_retries", 3),
    ] {
        assert_eq!(custom[key].as_integer(), Some(expected), "{key}");
    }
    assert!(read_state(&loc)
        .unwrap()
        .codex_connection_baseline
        .is_none());
}

#[test]
fn codex_connection_failed_disable_rolls_back_baseline_and_allows_retry() {
    let (_root, loc) = fixture(Cli::Codex);
    atomic_write(&loc.config, CONNECTION_BASELINE).unwrap();
    let ordinary = store::save(&loc, request(loc.cli, "Ordinary")).unwrap();
    let mut req = request(loc.cli, "Special");
    req.config.codex_connection = Some(overrides());
    let special = store::save(&loc, req).unwrap();
    let pending = ProviderDeploymentState::default();
    let plan = switch(&loc, Some(special.id.clone()), &pending);
    apply(&loc, plan.id, &pending).unwrap();
    let config_before = fs::read(&loc.config).unwrap();
    let state_path = loc.data.join("state.bin");
    let state_before = fs::read(&state_path).unwrap();
    let helper_path = loc.data.join("statusline-studio-credential.ps1");
    let helper_before = fs::read(&helper_path).unwrap();
    let key_path = loc.data.join(format!("key-{}.bin", special.id));
    let key_before = fs::read(&key_path).unwrap();

    switch(&loc, Some(ordinary.id.clone()), &pending);
    let prepared = pending.0.lock().unwrap().1.take().unwrap();
    let files: Vec<_> = prepared.files.iter().collect();
    assert_eq!(
        commit_files(&files, true, &prepared.backup, || {
            // Prove the baseline was cleared on disk before the injected failure.
            let state = read_state(&loc).unwrap();
            assert!(state.codex_connection_baseline.is_none());
            assert_eq!(state.active.unwrap().id, ordinary.id);
            Err("injected final write failure".into())
        })
        .unwrap_err(),
        "injected final write failure"
    );
    assert_eq!(fs::read(&loc.config).unwrap(), config_before);
    assert_eq!(fs::read(&state_path).unwrap(), state_before);
    assert_eq!(fs::read(&helper_path).unwrap(), helper_before);
    assert_eq!(fs::read(&key_path).unwrap(), key_before);
    assert!(!loc.data.join(format!("key-{}.bin", ordinary.id)).exists());
    let state = read_state(&loc).unwrap();
    assert_eq!(state.active.unwrap().id, special.id);
    assert_eq!(
        state.codex_connection_baseline,
        Some(CONNECTION_BASELINE.to_vec())
    );

    let plan = switch(&loc, Some(ordinary.id.clone()), &pending);
    apply(&loc, plan.id, &pending).unwrap();
    let doc = document(&loc);
    let custom = &doc["model_providers"]["custom"];
    assert_eq!(custom["supports_websockets"].as_bool(), Some(true));
    for (key, expected) in [
        ("websocket_connect_timeout_ms", 17000),
        ("stream_idle_timeout_ms", 88000),
        ("request_max_retries", 2),
        ("stream_max_retries", 3),
    ] {
        assert_eq!(custom[key].as_integer(), Some(expected), "{key}");
    }
    let state = read_state(&loc).unwrap();
    assert_eq!(state.active.unwrap().id, ordinary.id);
    assert!(state.codex_connection_baseline.is_none());
}

#[test]
fn codex_connection_defaults_preserve_existing_configuration() {
    let (_root, loc) = fixture(Cli::Codex);
    let original = br#"model_provider = 'custom'
[model_providers.custom]
name = 'Manual'
supports_websockets = true # manually enabled
websocket_connect_timeout_ms = 17000
stream_idle_timeout_ms = 88000
request_max_retries = 2
stream_max_retries = 3
[tui]
status_line = ['model-name']
"#;
    atomic_write(&loc.config, original).unwrap();
    // A catalog written before this feature has no codexConnection field.
    let mut old = serde_json::to_value(request(loc.cli, "Ordinary").config).unwrap();
    old.as_object_mut().unwrap().remove("codexConnection");
    let mut req = request(loc.cli, "Ordinary");
    req.config = serde_json::from_value(old).unwrap();
    assert!(req.config.codex_connection.is_none());
    let saved = store::save(&loc, req).unwrap();
    assert!(saved.config.codex_connection.is_none());
    let copied = store::duplicate(&loc, &saved.id, "Ordinary copy".into()).unwrap();
    assert!(copied.config.codex_connection.is_none());
    assert_eq!(fs::read(&loc.config).unwrap(), original);
    let pending = ProviderDeploymentState::default();
    for id in [saved.id, copied.id] {
        let plan = switch(&loc, Some(id), &pending);
        apply(&loc, plan.id, &pending).unwrap();
        let doc = document(&loc);
        let custom = &doc["model_providers"]["custom"];
        assert_eq!(custom["supports_websockets"].as_bool(), Some(true));
        assert_eq!(
            custom["websocket_connect_timeout_ms"].as_integer(),
            Some(17000)
        );
        assert_eq!(custom["stream_idle_timeout_ms"].as_integer(), Some(88000));
        assert_eq!(custom["request_max_retries"].as_integer(), Some(2));
        assert_eq!(custom["stream_max_retries"].as_integer(), Some(3));
        assert!(doc.to_string().contains("# manually enabled"));
        assert_eq!(doc["tui"]["status_line"][0].as_str(), Some("model-name"));
        assert!(read_state(&loc)
            .unwrap()
            .codex_connection_baseline
            .is_none());
    }
}

#[test]
fn codex_connection_overrides_restore_defaults_between_providers() {
    let (_root, loc) = fixture(Cli::Codex);
    atomic_write(
        &loc.config,
        br#"model = 'original'
[model_providers.custom]
supports_websockets = false
request_max_retries = 2 # preserve retry policy
"#,
    )
    .unwrap();
    let ordinary = store::save(&loc, request(loc.cli, "Ordinary")).unwrap();
    let mut req = request(loc.cli, "Special");
    req.config.codex_connection = Some(overrides());
    let special = store::save(&loc, req).unwrap();
    let pending = ProviderDeploymentState::default();
    let plan = switch(&loc, Some(ordinary.id.clone()), &pending);
    apply(&loc, plan.id, &pending).unwrap();
    // The baseline must be captured at opt-in, including edits since the first switch.
    let mut doc = document(&loc);
    doc["model_providers"]["custom"]["stream_idle_timeout_ms"] = toml_edit::value(77000);
    atomic_write(&loc.config, doc.to_string().as_bytes()).unwrap();
    let baseline = fs::read(&loc.config).unwrap();
    for _ in 0..2 {
        let plan = switch(&loc, Some(special.id.clone()), &pending);
        apply(&loc, plan.id, &pending).unwrap();
        let doc = document(&loc);
        let custom = &doc["model_providers"]["custom"];
        assert_eq!(custom["supports_websockets"].as_bool(), Some(true));
        assert_eq!(
            custom["websocket_connect_timeout_ms"].as_integer(),
            Some(40000)
        );
        assert_eq!(custom["stream_idle_timeout_ms"].as_integer(), Some(60000));
        assert_eq!(custom["request_max_retries"].as_integer(), Some(0));
        assert_eq!(custom["stream_max_retries"].as_integer(), Some(100));
        assert_eq!(
            read_state(&loc).unwrap().codex_connection_baseline,
            Some(baseline.clone())
        );
    }
    let special_bytes = fs::read(&loc.config).unwrap();
    let plan = switch(&loc, Some(ordinary.id.clone()), &pending);
    apply(&loc, plan.id, &pending).unwrap();
    let doc = document(&loc);
    let custom = &doc["model_providers"]["custom"];
    assert_eq!(custom["supports_websockets"].as_bool(), Some(false));
    assert_eq!(custom["request_max_retries"].as_integer(), Some(2));
    assert_eq!(custom["stream_idle_timeout_ms"].as_integer(), Some(77000));
    assert!(custom.get("websocket_connect_timeout_ms").is_none());
    assert!(custom.get("stream_max_retries").is_none());
    assert!(doc.to_string().contains("# preserve retry policy"));
    assert!(read_state(&loc)
        .unwrap()
        .codex_connection_baseline
        .is_none());
    // Restore recovers both the deployed custom settings and their original baseline.
    let restore = restore_preview(&loc, &pending).unwrap();
    apply(&loc, restore.id, &pending).unwrap();
    assert_eq!(fs::read(&loc.config).unwrap(), special_bytes);
    assert_eq!(
        read_state(&loc).unwrap().codex_connection_baseline,
        Some(baseline)
    );
    let plan = switch(&loc, None, &pending);
    apply(&loc, plan.id, &pending).unwrap();
    let doc = document(&loc);
    assert_eq!(doc["model_provider"].as_str(), Some("openai"));
    assert_eq!(
        doc["model_providers"]["custom"]["supports_websockets"].as_bool(),
        Some(false)
    );
    assert_eq!(
        doc["model_providers"]["custom"]["stream_idle_timeout_ms"].as_integer(),
        Some(77000)
    );
    assert!(read_state(&loc)
        .unwrap()
        .codex_connection_baseline
        .is_none());
    let plan = switch(&loc, Some(special.id), &pending);
    apply(&loc, plan.id, &pending).unwrap();
    assert_eq!(
        document(&loc)["model_providers"]["custom"]["supports_websockets"].as_bool(),
        Some(true)
    );
}

#[test]
fn codex_connection_overrides_handle_missing_config_and_zero_values() {
    let (_root, loc) = fixture(Cli::Codex);
    let mut req = request(loc.cli, "Zero");
    req.config.codex_connection = Some(CodexConnection {
        websocket_connect_timeout_ms: Some(0),
        stream_idle_timeout_ms: Some(0),
        stream_max_retries: Some(0),
        ..overrides()
    });
    let zero = store::save(&loc, req).unwrap();
    let mut req = request(loc.cli, "HTTP defaults");
    req.config.codex_connection = Some(CodexConnection {
        supports_websockets: false,
        websocket_connect_timeout_ms: None,
        stream_idle_timeout_ms: None,
        request_max_retries: None,
        stream_max_retries: None,
    });
    let http = store::save(&loc, req).unwrap();
    let ordinary = store::save(&loc, request(loc.cli, "Ordinary")).unwrap();
    let pending = ProviderDeploymentState::default();
    let plan = switch(&loc, Some(zero.id), &pending);
    apply(&loc, plan.id, &pending).unwrap();
    let doc = document(&loc);
    for key in [
        "websocket_connect_timeout_ms",
        "stream_idle_timeout_ms",
        "request_max_retries",
        "stream_max_retries",
    ] {
        assert_eq!(doc["model_providers"]["custom"][key].as_integer(), Some(0));
    }
    assert_eq!(
        read_state(&loc).unwrap().codex_connection_baseline,
        Some(vec![])
    );
    let plan = switch(&loc, Some(http.id), &pending);
    apply(&loc, plan.id, &pending).unwrap();
    let doc = document(&loc);
    assert_eq!(
        doc["model_providers"]["custom"]["supports_websockets"].as_bool(),
        Some(false)
    );
    for key in [
        "websocket_connect_timeout_ms",
        "stream_idle_timeout_ms",
        "request_max_retries",
        "stream_max_retries",
    ] {
        assert!(doc["model_providers"]["custom"].get(key).is_none());
    }
    assert_eq!(
        read_state(&loc).unwrap().codex_connection_baseline,
        Some(vec![])
    );
    let plan = switch(&loc, Some(ordinary.id), &pending);
    apply(&loc, plan.id, &pending).unwrap();
    assert!(document(&loc)["model_providers"]["custom"]
        .get("supports_websockets")
        .is_none());
    assert!(read_state(&loc)
        .unwrap()
        .codex_connection_baseline
        .is_none());
}

#[test]
fn codex_connection_override_disable_and_conflicts() {
    let (_root, loc) = fixture(Cli::Codex);
    let mut req = request(loc.cli, "Special");
    req.config.codex_connection = Some(overrides());
    let saved = store::save(&loc, req).unwrap();
    let copied = store::duplicate(&loc, &saved.id, "Copy".into()).unwrap();
    assert_eq!(copied.config.codex_connection, Some(overrides()));
    let pending = ProviderDeploymentState::default();
    let plan = switch(&loc, Some(saved.id.clone()), &pending);
    apply(&loc, plan.id, &pending).unwrap();
    let before_disable = fs::read(&loc.config).unwrap();
    let mut req = request(loc.cli, "Special");
    req.id = Some(saved.id.clone());
    req.revision = Some(saved.revision);
    req.key = KeyChange::Keep;
    store::save(&loc, req).unwrap();
    assert_eq!(fs::read(&loc.config).unwrap(), before_disable);
    let plan = switch(&loc, Some(saved.id.clone()), &pending);
    let mut external = before_disable;
    external.extend_from_slice(b"\n[tui]\nstatus_line = ['model-name']\n");
    atomic_write(&loc.config, &external).unwrap();
    assert!(apply(&loc, plan.id, &pending).is_err());
    assert_eq!(fs::read(&loc.config).unwrap(), external);
    assert_eq!(
        read_state(&loc).unwrap().codex_connection_baseline,
        Some(vec![])
    );
    let plan = switch(&loc, Some(saved.id), &pending);
    apply(&loc, plan.id, &pending).unwrap();
    let doc = document(&loc);
    assert!(doc["model_providers"]["custom"]
        .get("supports_websockets")
        .is_none());
    assert_eq!(doc["tui"]["status_line"][0].as_str(), Some("model-name"));
    assert!(read_state(&loc)
        .unwrap()
        .codex_connection_baseline
        .is_none());
}

#[test]
fn codex_connection_validation_rejects_invalid_values() {
    for cli in [Cli::Claude, Cli::Agy] {
        let (_root, loc) = fixture(cli);
        let mut req = request(cli, "Invalid");
        req.config.codex_connection = Some(overrides());
        assert!(store::save(&loc, req)
            .err()
            .unwrap()
            .contains("only supported by Codex"));
        assert!(!loc.data.join("providers.bin").exists());
    }
    let (_root, loc) = fixture(Cli::Codex);
    for field in ["requestMaxRetries", "streamMaxRetries"] {
        let mut config = serde_json::to_value(overrides()).unwrap();
        config[field] = serde_json::json!(101);
        let mut req = request(loc.cli, "Invalid");
        req.config.codex_connection = Some(serde_json::from_value(config).unwrap());
        assert!(store::save(&loc, req)
            .err()
            .unwrap()
            .contains("between 0 and 100"));
    }
    for field in [
        "websocketConnectTimeoutMs",
        "streamIdleTimeoutMs",
        "requestMaxRetries",
        "streamMaxRetries",
    ] {
        for invalid in [
            serde_json::json!(-1),
            serde_json::json!(1.5),
            serde_json::json!(4294967296_u64),
            serde_json::json!("15"),
        ] {
            let mut config = serde_json::to_value(overrides()).unwrap();
            config[field] = invalid;
            assert!(serde_json::from_value::<CodexConnection>(config).is_err());
        }
    }
    let mut req = request(loc.cli, "Boundaries");
    req.config.codex_connection = Some(CodexConnection {
        websocket_connect_timeout_ms: Some(u32::MAX),
        stream_idle_timeout_ms: Some(u32::MAX),
        request_max_retries: Some(100),
        stream_max_retries: Some(0),
        ..overrides()
    });
    assert_eq!(
        store::save(&loc, req)
            .unwrap()
            .config
            .codex_connection
            .unwrap()
            .websocket_connect_timeout_ms,
        Some(u32::MAX)
    );
}

#[test]
fn codex_connection_preview_reports_fields_and_removed_features() {
    let (_root, loc) = fixture(Cli::Codex);
    let original = br#"[features]
responses_websockets = true
responses_websockets_v2 = false
[model_providers.custom.http_headers]
Authorization = 'secret-header-value'
"#;
    atomic_write(&loc.config, original).unwrap();
    let mut req = request(loc.cli, "Special");
    req.config.codex_connection = Some(overrides());
    let saved = store::save(&loc, req).unwrap();
    let pending = ProviderDeploymentState::default();
    let plan = switch(&loc, Some(saved.id), &pending);
    assert_eq!(
        plan.warnings,
        vec![
            ProviderWarning::RemovedResponsesWebsockets,
            ProviderWarning::RemovedResponsesWebsocketsV2
        ]
    );
    let fields = &plan
        .changes
        .iter()
        .find(|c| c.path == loc.config.to_string_lossy())
        .unwrap()
        .fields;
    for key in [
        "supports_websockets",
        "websocket_connect_timeout_ms",
        "stream_idle_timeout_ms",
        "request_max_retries",
        "stream_max_retries",
    ] {
        assert!(fields.contains(&format!("model_providers.custom.{key}")));
    }
    let json = serde_json::to_string(&plan).unwrap();
    assert!(!json.contains("secret-header-value"));
    assert!(!json.contains("fixture-secret-alpha"));
    assert_eq!(fs::read(&loc.config).unwrap(), original);
    apply(&loc, plan.id, &pending).unwrap();
    let doc = document(&loc);
    assert_eq!(
        doc["features"]["responses_websockets"].as_bool(),
        Some(true)
    );
    assert_eq!(
        doc["features"]["responses_websockets_v2"].as_bool(),
        Some(false)
    );
    assert_eq!(
        doc["model_providers"]["custom"]["http_headers"]["Authorization"].as_str(),
        Some("secret-header-value")
    );
}
