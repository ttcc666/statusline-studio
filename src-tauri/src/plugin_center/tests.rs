use super::*;
use serde_json::json;
use std::{process::Command, sync::atomic::AtomicBool, time::Duration};

fn request(cli: Cli, action: PluginAction, target: &str) -> PluginRequest {
    PluginRequest {
        cli,
        action,
        target: target.into(),
    }
}

#[test]
fn native_inventory_preserves_identity_scopes_components_and_unknown_metadata() {
    let agy = inventory::plugins(Cli::Agy, r#"[{"name":"tools","version":"1.2","enabled":true,"source":"official","skills":["debug"]}]"#).unwrap();
    assert_eq!(agy[0].id, "tools");
    assert_eq!(agy[0].components, ["skills: debug"]);
    assert_eq!(agy[0].scope.as_deref(), Some("user"));
    let text = json!({"installed":[
        {"id":"tools@one","scope":"user","enabled":false,"version":"1"},
        {"id":"tools@one","scope":"project","enabled":true,"version":"2"}
    ],"available":[{"pluginId":"tools@one"},{"pluginId":"tools@two","name":"tools","customPolicy":{"trust":"required"}}]}).to_string();
    let claude = inventory::plugins(Cli::Claude, &text).unwrap();
    assert_eq!(claude.len(), 3);
    assert_eq!(claude[0].enabled, Some(false));
    assert_eq!(claude[1].scope.as_deref(), Some("project"));
    assert_eq!(claude[2].id, "tools@two");
    assert!(!claude[2].installed);
    assert!(claude[2].metadata.contains("required"));
    let codex = inventory::plugins(Cli::Codex, r#"{"installed":[{"pluginId":"tools@market","enabled":true,"source":{"path":"fixture"},"installPolicy":"AVAILABLE"}],"available":[]}"#).unwrap();
    assert_eq!(codex[0].marketplace.as_deref(), Some("market"));
    assert_eq!(codex[0].scope, None);
    assert!(codex[0].metadata.contains("AVAILABLE"));
}

#[test]
fn malformed_native_shapes_are_errors_not_empty_inventories() {
    assert!(inventory::plugins(
        Cli::Codex,
        r#"{"installed":[],"available":[],"errors":["marketplace unavailable"]}"#
    )
    .unwrap_err()
    .contains("marketplace unavailable"));
    for text in [
        "{}",
        "[]",
        "not JSON",
        r#"{"installed":[],"available":null}"#,
        r#"{"installed":[{}],"available":[]}"#,
        r#"{"installed":[{"id":"x","enabled":"true"}],"available":[]}"#,
    ] {
        assert!(inventory::plugins(Cli::Claude, text).is_err(), "{text}");
    }
    assert!(inventory::plugins(Cli::Agy, "{}").is_err());
    assert!(inventory::plugins(Cli::Agy, "[]").unwrap().is_empty());
    assert!(
        inventory::plugins(Cli::Codex, r#"{"installed":[],"available":[]}"#)
            .unwrap()
            .is_empty()
    );
    assert!(inventory::marketplaces("{}").is_err());
}

#[test]
fn marketplace_arrays_and_wrappers_keep_source_details() {
    let claude =
        inventory::marketplaces(r#"[{"name":"one","source":"github","repo":"org/plugins"}]"#)
            .unwrap();
    assert_eq!(claude[0].source, "org/plugins");
    assert!(claude[0].metadata.contains("org/plugins"));
    let codex = inventory::marketplaces(r#"{"marketplaces":[{"name":"one","root":"C:/fixture","marketplaceSource":{"sourceType":"git"}},{"name":"two","root":"C:/cache","marketplaceSource":{"sourceType":"git","source":"https://example.com/plugins.git"}}]}"#).unwrap();
    assert_eq!(codex[0].name, "one");
    assert_eq!(codex[0].source, "C:/fixture");
    assert!(codex[0].metadata.contains("sourceType"));
    assert_eq!(codex[1].source, "https://example.com/plugins.git");
}

#[test]
fn claude_marketplaces_preserve_git_urls_and_local_paths() {
    let text = json!([
        {"name":"git-market","source":"git","url":"https://example.com/plugins.git"},
        {"name":"url-market","source":"url","url":"https://example.com/marketplace.json"},
        {"name":"directory-market","source":"directory","path":"C:/plugin sources/本地"},
        {"name":"file-market","source":"file","path":"C:/plugin sources/marketplace.json"}
    ])
    .to_string();
    let marketplaces = inventory::marketplaces(&text).unwrap();
    let sources: Vec<_> = marketplaces
        .iter()
        .map(|market| (market.name.as_str(), market.source.as_str()))
        .collect();
    assert_eq!(
        sources,
        [
            ("git-market", "https://example.com/plugins.git"),
            ("url-market", "https://example.com/marketplace.json"),
            ("directory-market", "C:/plugin sources/本地"),
            ("file-market", "C:/plugin sources/marketplace.json"),
        ]
    );
}

#[test]
fn cli_arguments_use_native_operations_and_explicit_claude_user_scope() {
    use PluginAction::*;
    for (cli, action, expected) in [
        (Cli::Agy, Install, vec!["plugin", "install", "tools@market"]),
        (Cli::Agy, Disable, vec!["plugin", "disable", "tools@market"]),
        (Cli::Agy, Enable, vec!["plugin", "enable", "tools@market"]),
        (
            Cli::Agy,
            Uninstall,
            vec!["plugin", "uninstall", "tools@market"],
        ),
        (
            Cli::Claude,
            Install,
            vec![
                "plugin",
                "install",
                "tools@market",
                "--scope",
                "user",
                "--json",
            ],
        ),
        (
            Cli::Claude,
            Enable,
            vec![
                "plugin",
                "enable",
                "tools@market",
                "--scope",
                "user",
                "--json",
            ],
        ),
        (
            Cli::Claude,
            Disable,
            vec![
                "plugin",
                "disable",
                "tools@market",
                "--scope",
                "user",
                "--json",
            ],
        ),
        (
            Cli::Claude,
            Uninstall,
            vec![
                "plugin",
                "uninstall",
                "tools@market",
                "--scope",
                "user",
                "--json",
            ],
        ),
        (
            Cli::Claude,
            Update,
            vec![
                "plugin",
                "update",
                "tools@market",
                "--scope",
                "user",
                "--json",
            ],
        ),
        (
            Cli::Claude,
            AddMarketplace,
            vec![
                "plugin",
                "marketplace",
                "add",
                "tools@market",
                "--scope",
                "user",
                "--json",
            ],
        ),
        (
            Cli::Claude,
            RemoveMarketplace,
            vec![
                "plugin",
                "marketplace",
                "remove",
                "tools@market",
                "--scope",
                "user",
                "--json",
            ],
        ),
        (
            Cli::Claude,
            RefreshMarketplace,
            vec!["plugin", "marketplace", "update", "tools@market", "--json"],
        ),
        (
            Cli::Codex,
            Install,
            vec!["plugin", "add", "tools@market", "--json"],
        ),
        (
            Cli::Codex,
            Uninstall,
            vec!["plugin", "remove", "tools@market", "--json"],
        ),
        (
            Cli::Codex,
            AddMarketplace,
            vec!["plugin", "marketplace", "add", "tools@market", "--json"],
        ),
        (
            Cli::Codex,
            RemoveMarketplace,
            vec!["plugin", "marketplace", "remove", "tools@market", "--json"],
        ),
        (
            Cli::Codex,
            RefreshMarketplace,
            vec!["plugin", "marketplace", "upgrade", "tools@market", "--json"],
        ),
    ] {
        assert_eq!(
            action_args(&request(cli, action, "tools@market")).unwrap(),
            expected
        );
    }
    for action in [Enable, Disable, Update] {
        assert!(action_args(&request(Cli::Codex, action, "tools"))
            .unwrap_err()
            .contains("/plugins"));
    }
    for action in [
        Update,
        AddMarketplace,
        RemoveMarketplace,
        RefreshMarketplace,
    ] {
        assert!(action_args(&request(Cli::Agy, action, "tools")).is_err());
    }
    for target in ["", "--yes", "a\nb", "\0", "  "] {
        assert!(action_args(&request(Cli::Claude, Install, target)).is_err());
    }
    assert!(action_args(&request(
        Cli::Claude,
        AddMarketplace,
        "https://user:secret@example.com/repo"
    ))
    .is_err());
}

#[test]
fn command_approval_requires_exact_command_and_hash() {
    let hash = "a".repeat(64);
    let text =
        json!({"shownCommand":{"command":"npm run install-tools","sha256":hash}}).to_string();
    assert_eq!(
        inventory::approval(&text).unwrap(),
        Some(("npm run install-tools".into(), "a".repeat(64)))
    );
    assert_eq!(inventory::approval(r#"{"success":true}"#).unwrap(), None);
    assert!(inventory::approval(r#"{"shownCommand":{"command":"x","sha256":"bad"}}"#).is_err());
    assert!(inventory::approval(r#"{"shownCommand":{"sha256":"bad"}}"#).is_err());
}

#[test]
fn operation_exclusion_cancellation_and_expired_plans_fail_closed() {
    let manager = PluginManager::default();
    let operation = manager.begin("read-1").unwrap();
    assert!(manager.begin("read-2").is_err());
    assert!(manager.cancel("read-2").is_err());
    manager.cancel("read-1").unwrap();
    assert!(operation.cancelled.load(Ordering::SeqCst));
    drop(operation);
    assert!(manager.apply(99, "write-1").is_err());
    assert!(manager.cancel("write-1").is_err());
    assert!(manager.begin("bad/id").is_err());
}

#[cfg(windows)]
fn shell(script: &str) -> Command {
    let root = std::env::var_os("SystemRoot").unwrap();
    let mut command = Command::new(
        std::path::PathBuf::from(root).join("System32/WindowsPowerShell/v1.0/powershell.exe"),
    );
    command.args(["-NoProfile", "-NonInteractive", "-Command", script]);
    command
}

#[cfg(windows)]
#[test]
fn process_runner_reports_native_exit_and_separate_stderr() {
    let output = runner::capture(shell("[Console]::Out.Write('fixture output'); [Console]::Error.Write('fixture failure'); exit 7"), &AtomicBool::new(false), Duration::from_secs(10), 4096).unwrap();
    assert_eq!(output.stdout, "fixture output");
    assert!(output.success().unwrap_err().contains("fixture failure"));
}

#[cfg(windows)]
#[test]
fn process_runner_cancels_times_out_and_caps_output() {
    assert!(runner::capture(
        shell("throw 'must not execute'"),
        &AtomicBool::new(true),
        Duration::from_secs(5),
        4096
    )
    .unwrap_err()
    .contains("cancelled"));
    assert!(runner::capture(
        shell("Start-Sleep 30"),
        &AtomicBool::new(false),
        Duration::from_millis(200),
        4096
    )
    .unwrap_err()
    .contains("timed out"));
    assert!(runner::capture(
        shell("[Console]::Out.Write(('x' * 8192)); Start-Sleep 30"),
        &AtomicBool::new(false),
        Duration::from_secs(10),
        4096
    )
    .unwrap_err()
    .contains("output limit"));
}

#[cfg(windows)]
#[test]
fn native_arguments_preserve_spaces_unicode_quotes_and_shell_metacharacters() {
    let expected = [
        "C:/fixture 空格/plugin",
        "x&echo nope",
        "$(throw 'nope')",
        "%USERPROFILE%",
        "a\"b",
        "tools@market",
    ];
    let mut command = Command::new("node.exe");
    command
        .args([
            "-e",
            "process.stdout.write(JSON.stringify(process.argv.slice(1)))",
        ])
        .args(expected);
    let output = runner::capture(
        command,
        &AtomicBool::new(false),
        Duration::from_secs(10),
        4096,
    )
    .unwrap();
    output.success().unwrap();
    let actual: Vec<String> = serde_json::from_str(&output.stdout).unwrap();
    assert_eq!(actual, expected);
}

#[cfg(windows)]
#[test]
fn approval_plans_are_single_use_and_accept_only_the_reported_hash() {
    let program = runner::Program {
        executable: "node.exe".into(),
        prefix: vec!["-e".into(), "const a=process.argv.slice(1); process.stdout.write(JSON.stringify(a.includes('--accept-command') ? {success:true} : {shownCommand:{command:'fixture install',sha256:'a'.repeat(64)}}));".into(), "--".into()],
    };
    let manager = PluginManager::default();
    let request = request(Cli::Claude, PluginAction::Install, "tools@market");
    let args = action_args(&request).unwrap();
    let first = manager.prepare(request, args, None, program).unwrap();
    let PluginOutcome::ApprovalRequired { plan } = manager.apply(first.id, "apply-1").unwrap()
    else {
        panic!("must require command approval")
    };
    assert_eq!(plan.approval_command.as_deref(), Some("fixture install"));
    assert_eq!(
        &plan.args[plan.args.len() - 2..],
        ["--accept-command", &"a".repeat(64)]
    );
    assert!(manager.apply(first.id, "stale").is_err());
    assert!(matches!(
        manager.apply(plan.id, "apply-2").unwrap(),
        PluginOutcome::Completed
    ));
    assert!(manager.apply(plan.id, "replay").is_err());
}

#[cfg(windows)]
#[test]
fn cancellation_stops_a_running_native_child() {
    let root = tempfile::tempdir().unwrap();
    let ready = root.path().join("ready");
    let cancelled = AtomicBool::new(false);
    std::thread::scope(|scope| {
        let flag = &cancelled;
        let marker = &ready;
        let signal = scope.spawn(move || {
            let start = std::time::Instant::now();
            while !marker.exists() {
                assert!(start.elapsed() < Duration::from_secs(10));
                std::thread::sleep(Duration::from_millis(10));
            }
            flag.store(true, Ordering::SeqCst);
        });
        let mut command = Command::new("node.exe");
        command
            .args([
                "-e",
                "require('fs').writeFileSync(process.argv[1],'ready'); setInterval(()=>{},1000)",
            ])
            .arg(&ready);
        let result = runner::capture(command, &cancelled, Duration::from_secs(15), 4096);
        signal.join().unwrap();
        assert!(result.unwrap_err().contains("cancelled"));
    });
}
