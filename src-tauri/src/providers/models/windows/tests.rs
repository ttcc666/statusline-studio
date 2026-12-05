use super::*;
use crate::providers::store::{KeyChange, ProviderConfig, SaveProvider};
use std::{
    io::{Read, Write},
    net::TcpListener,
    sync::mpsc,
    thread,
};

struct Server {
    base: String,
    requests: mpsc::Receiver<String>,
    worker: thread::JoinHandle<()>,
}

impl Server {
    fn start(replies: Vec<(u16, String)>, delay: Duration) -> Self {
        Self::respond(replies, delay, false)
    }

    fn respond(replies: Vec<(u16, String)>, delay: Duration, chunked: bool) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let (sender, requests) = mpsc::channel();
        let worker = thread::spawn(move || {
            for (status, body) in replies {
                let deadline = Instant::now() + Duration::from_secs(5);
                let mut stream = loop {
                    match listener.accept() {
                        Ok((stream, _)) => break stream,
                        Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                            assert!(
                                Instant::now() < deadline,
                                "Expected HTTP request did not arrive"
                            );
                            thread::sleep(Duration::from_millis(5));
                        }
                        Err(error) => panic!("{error}"),
                    }
                };
                stream.set_nonblocking(false).unwrap();
                stream
                    .set_read_timeout(Some(Duration::from_secs(2)))
                    .unwrap();
                let mut request = Vec::new();
                while !request.ends_with(b"\r\n\r\n") {
                    let mut byte = [0];
                    stream.read_exact(&mut byte).unwrap();
                    request.push(byte[0]);
                }
                sender.send(String::from_utf8(request).unwrap()).unwrap();
                thread::sleep(delay);
                let content = if chunked {
                    format!(
                        "Transfer-Encoding: chunked\r\n\r\n{:x}\r\n{body}\r\n0\r\n\r\n",
                        body.len()
                    )
                } else {
                    format!("Content-Length: {}\r\n\r\n{body}", body.len())
                };
                let response = format!("HTTP/1.1 {status} Fixture\r\nContent-Type: application/json\r\nConnection: close\r\nLocation: /redirect-target\r\n{content}");
                // The timeout case intentionally closes the client before the response.
                if let Err(error) = stream.write_all(response.as_bytes()) {
                    assert!(
                        !delay.is_zero(),
                        "Unexpected response write failure: {error}"
                    );
                }
            }
        });
        Self {
            base,
            requests,
            worker,
        }
    }

    fn finish(self) -> Vec<String> {
        self.worker.join().unwrap();
        self.requests.try_iter().collect()
    }
}

fn locations(root: &std::path::Path, cli: Cli) -> Locations {
    Locations {
        cli,
        home: root.join("home"),
        config: root.join("config"),
        data: root.join("data"),
    }
}

fn request(cli: Cli, base: &str) -> ListProviderModels {
    ListProviderModels {
        cli,
        id: None,
        revision: None,
        base_url: base.into(),
        auth: ProviderAuth::Bearer,
        key: KeyChange::Replace {
            value: "fixture-token".into(),
        },
    }
}

fn run(
    cli: Cli,
    replies: Vec<(u16, String)>,
    limits: Limits,
) -> (Result<Vec<ProviderModel>>, Vec<String>) {
    let server = Server::start(replies, Duration::ZERO);
    let temp = tempfile::tempdir().unwrap();
    let prepared = prepare(&locations(temp.path(), cli), request(cli, &server.base)).unwrap();
    let result = tauri::async_runtime::block_on(fetch_with_limits(prepared, limits));
    (result, server.finish())
}

#[test]
fn endpoints_preserve_prefixes_and_versions() {
    for (cli, base, expected) in [
        (
            Cli::Agy,
            "",
            "https://generativelanguage.googleapis.com/v1beta/models",
        ),
        (
            Cli::Agy,
            "https://gateway.example/prefix/",
            "https://gateway.example/prefix/v1beta/models",
        ),
        (
            Cli::Agy,
            "https://gateway.example/prefix/v1beta/",
            "https://gateway.example/prefix/v1beta/models",
        ),
        (
            Cli::Agy,
            "https://gateway.example/v1",
            "https://gateway.example/v1/models",
        ),
        (
            Cli::Agy,
            "https://gateway.example/v1alpha",
            "https://gateway.example/v1alpha/models",
        ),
        (
            Cli::Claude,
            "https://gateway.example",
            "https://gateway.example/v1/models",
        ),
        (
            Cli::Claude,
            "https://gateway.example/prefix/",
            "https://gateway.example/prefix/v1/models",
        ),
        (
            Cli::Claude,
            "https://gateway.example/prefix/v1/",
            "https://gateway.example/prefix/v1/models",
        ),
        (
            Cli::Codex,
            "https://gateway.example/prefix/v1/",
            "https://gateway.example/prefix/v1/models",
        ),
        (
            Cli::Codex,
            "https://gateway.example",
            "https://gateway.example/models",
        ),
    ] {
        assert_eq!(endpoint(cli, base).unwrap().as_str(), expected);
    }
}

#[test]
fn gemini_paginates_filters_and_deduplicates_in_server_order() {
    let (result, requests) = run(Cli::Agy, vec![
        (200, r#"{"models":[{"name":"models/zeta","displayName":"Zeta","supportedGenerationMethods":["generateContent"]},{"name":"models/embed","supportedGenerationMethods":["embedContent"]},{"name":"gateway-model"}],"nextPageToken":"next/+="}"#.into()),
        (200, r#"{"models":[{"name":"models/zeta"},{"name":"models/alpha","displayName":"Alpha"}]}"#.into()),
    ], LIMITS);
    assert_eq!(
        result.unwrap(),
        vec![
            ProviderModel {
                id: "zeta".into(),
                name: "Zeta".into()
            },
            ProviderModel {
                id: "gateway-model".into(),
                name: "gateway-model".into()
            },
            ProviderModel {
                id: "alpha".into(),
                name: "Alpha".into()
            },
        ]
    );
    assert!(requests[0].starts_with("GET /v1beta/models?pageSize=1000 HTTP/1.1"));
    assert!(requests[1]
        .starts_with("GET /v1beta/models?pageSize=1000&pageToken=next%2F%2B%3D HTTP/1.1"));
    assert!(requests.iter().all(
        |request| request.contains("x-goog-api-key: fixture-token\r\n")
            && !request.contains("authorization:")
    ));
}

#[test]
fn claude_paginates_with_both_auth_modes() {
    for auth in [ProviderAuth::Bearer, ProviderAuth::ApiKey] {
        let server = Server::start(vec![
            (200, r#"{"data":[{"id":"first","display_name":"First model"}],"has_more":true,"last_id":"first"}"#.into()),
            (200, r#"{"data":[{"id":"second"}],"has_more":false}"#.into()),
        ], Duration::ZERO);
        let temp = tempfile::tempdir().unwrap();
        let mut input = request(Cli::Claude, &format!("{}/gateway/v1", server.base));
        input.auth = auth;
        let models = tauri::async_runtime::block_on(fetch(
            prepare(&locations(temp.path(), Cli::Claude), input).unwrap(),
        ))
        .unwrap();
        assert_eq!(
            models,
            vec![
                ProviderModel {
                    id: "first".into(),
                    name: "First model".into()
                },
                ProviderModel {
                    id: "second".into(),
                    name: "second".into()
                }
            ]
        );
        let requests = server.finish();
        assert!(requests[0].starts_with("GET /gateway/v1/models?limit=1000 HTTP/1.1"));
        assert!(
            requests[1].starts_with("GET /gateway/v1/models?limit=1000&after_id=first HTTP/1.1")
        );
        let (expected, absent) = if auth == ProviderAuth::Bearer {
            ("authorization: Bearer fixture-token\r\n", "x-api-key:")
        } else {
            ("x-api-key: fixture-token\r\n", "authorization:")
        };
        assert!(requests.iter().all(|request| request.contains(expected)
            && !request.contains(absent)
            && request.contains("anthropic-version: 2026-10-21\r\n")));
    }
}

#[test]
fn codex_keeps_custom_model_ids_and_only_requests_models() {
    let (result, requests) = run(
        Cli::Codex,
        vec![(
            200,
            r#"{"data":[{"id":"custom/chat:model"},{"id":"gpt-test"},{"id":"custom/chat:model"}]}"#
                .into(),
        )],
        LIMITS,
    );
    assert_eq!(
        result.unwrap(),
        vec![
            ProviderModel {
                id: "custom/chat:model".into(),
                name: "custom/chat:model".into()
            },
            ProviderModel {
                id: "gpt-test".into(),
                name: "gpt-test".into()
            }
        ]
    );
    assert_eq!(requests.len(), 1);
    assert!(requests[0].starts_with("GET /models HTTP/1.1"));
    assert!(requests[0].contains("authorization: Bearer fixture-token\r\n"));
}

#[test]
fn credentials_use_current_changes_without_writing_catalog_or_config() {
    let temp = tempfile::tempdir().unwrap();
    let loc = locations(temp.path(), Cli::Codex);
    std::fs::create_dir_all(&loc.config).unwrap();
    std::fs::write(loc.config.join("config.toml"), "model = 'original'\n").unwrap();
    let saved = store::save(
        &loc,
        SaveProvider {
            cli: Cli::Codex,
            id: None,
            revision: None,
            config: ProviderConfig {
                name: "Fixture".into(),
                base_url: "https://old.example/v1".into(),
                model: "old-model".into(),
                auth: ProviderAuth::Bearer,
                opus_model: String::new(),
                sonnet_model: String::new(),
                haiku_model: String::new(),
                codex_connection: None,
            },
            key: KeyChange::Replace {
                value: "saved-token".into(),
            },
        },
    )
    .unwrap();
    let original = std::fs::read(loc.data.join("providers.bin")).unwrap();
    for (change, expected) in [
        (KeyChange::Keep, "saved-token"),
        (
            KeyChange::Replace {
                value: "replacement-token".into(),
            },
            "replacement-token",
        ),
    ] {
        let server = Server::start(vec![(200, r#"{"data":[]}"#.into())], Duration::ZERO);
        let input = ListProviderModels {
            id: Some(saved.id.clone()),
            revision: Some(saved.revision),
            key: change,
            ..request(Cli::Codex, &server.base)
        };
        let prepared = prepare(&loc, input).unwrap();
        assert!(prepared.headers["authorization"].is_sensitive());
        assert!(tauri::async_runtime::block_on(fetch(prepared))
            .unwrap()
            .is_empty());
        assert!(server.finish()[0].contains(&format!("authorization: Bearer {expected}\r\n")));
    }
    for (key, revision, expected) in [
        (
            KeyChange::Clear,
            saved.revision,
            ModelDiscoveryError::MissingKey,
        ),
        (
            KeyChange::Keep,
            saved.revision + 1,
            ModelDiscoveryError::StaleProvider,
        ),
    ] {
        let input = ListProviderModels {
            id: Some(saved.id.clone()),
            revision: Some(revision),
            key,
            ..request(Cli::Codex, "https://new.example/v1")
        };
        assert!(matches!(prepare(&loc, input), Err(error) if error == expected));
    }
    assert_eq!(
        std::fs::read(loc.data.join("providers.bin")).unwrap(),
        original
    );
    assert_eq!(
        std::fs::read_to_string(loc.config.join("config.toml")).unwrap(),
        "model = 'original'\n"
    );
    assert!(!loc.home.exists());
    assert_eq!(std::fs::read_dir(&loc.data).unwrap().count(), 1);
}

#[test]
fn invalid_connection_and_credentials_fail_before_networking() {
    let temp = tempfile::tempdir().unwrap();
    let loc = locations(temp.path(), Cli::Codex);
    for base in [
        "",
        "file:///config",
        "https://user:secret@example.com",
        "https://example.com?key=secret",
        "https://example.com#fragment",
        " https://example.com",
        "https://example.com\n",
    ] {
        assert!(matches!(
            prepare(&loc, request(Cli::Codex, base)),
            Err(ModelDiscoveryError::InvalidConnection)
        ));
    }
    for value in [
        "",
        " leading",
        "trailing ",
        "line\nsecret",
        "\rheader: injected",
    ] {
        let input = ListProviderModels {
            key: KeyChange::Replace {
                value: value.into(),
            },
            ..request(Cli::Codex, "https://example.com")
        };
        assert!(matches!(
            prepare(&loc, input),
            Err(ModelDiscoveryError::InvalidKey)
        ));
    }
    let input = ListProviderModels {
        key: KeyChange::Keep,
        ..request(Cli::Codex, "https://example.com")
    };
    assert!(matches!(
        prepare(&loc, input),
        Err(ModelDiscoveryError::MissingKey)
    ));
    let input = ListProviderModels {
        id: Some("missing".into()),
        revision: Some(1),
        ..request(Cli::Codex, "https://example.com")
    };
    assert!(matches!(
        prepare(&loc, input),
        Err(ModelDiscoveryError::StaleProvider)
    ));
    assert!(!loc.data.exists());
}

#[test]
fn http_failures_hide_bodies_and_do_not_follow_redirects() {
    for status in [301, 302, 401, 403, 404, 405, 429, 500] {
        let (result, requests) = run(
            Cli::Codex,
            vec![(status, "fixture-token upstream-secret".into())],
            LIMITS,
        );
        assert_eq!(result, Err(ModelDiscoveryError::Http { status }));
        assert_eq!(requests.len(), 1);
        assert_eq!(
            serde_json::to_value(result.unwrap_err()).unwrap(),
            serde_json::json!({"type":"http", "status":status})
        );
    }
}

#[test]
fn empty_lists_succeed_but_invalid_responses_fail() {
    for (cli, body) in [
        (Cli::Agy, r#"{"models":[]}"#),
        (Cli::Claude, r#"{"data":[],"has_more":false}"#),
        (Cli::Codex, r#"{"data":[]}"#),
    ] {
        assert_eq!(run(cli, vec![(200, body.into())], LIMITS).0, Ok(vec![]));
    }
    for body in [
        "<html>fixture-token</html>",
        "{}",
        r#"{"data":[{}]}"#,
        r#"{"data":[{"id":""}]}"#,
        r#"{"data":[{"id":"bad\nmodel"}]}"#,
        r#"{"data":null}"#,
    ] {
        assert_eq!(
            run(Cli::Codex, vec![(200, body.into())], LIMITS).0,
            Err(ModelDiscoveryError::InvalidResponse)
        );
    }
    assert_eq!(
        run(
            Cli::Claude,
            vec![(200, r#"{"data":[],"has_more":true}"#.into())],
            LIMITS
        )
        .0,
        Err(ModelDiscoveryError::InvalidResponse)
    );
}

#[test]
fn pagination_cycles_and_limits_reject_partial_results() {
    let page = r#"{"models":[{"name":"models/test"}],"nextPageToken":"repeat"}"#.to_string();
    assert_eq!(
        run(
            Cli::Agy,
            vec![(200, page.clone()), (200, page.clone())],
            LIMITS
        )
        .0,
        Err(ModelDiscoveryError::InvalidResponse)
    );
    assert_eq!(
        run(Cli::Agy, vec![(200, page)], Limits { pages: 1, ..LIMITS }).0,
        Err(ModelDiscoveryError::LimitExceeded)
    );
    for (count, expected) in [(2, true), (3, false)] {
        let body = serde_json::json!({"data": (0..count).map(|id| serde_json::json!({"id": format!("model-{id}")})).collect::<Vec<_>>()}).to_string();
        let result = run(
            Cli::Codex,
            vec![(200, body)],
            Limits {
                models: 2,
                ..LIMITS
            },
        )
        .0;
        if expected {
            assert_eq!(result.unwrap().len(), count);
        } else {
            assert_eq!(result, Err(ModelDiscoveryError::LimitExceeded));
        }
    }
}

#[test]
fn response_size_is_bounded_across_pages() {
    let body = r#"{"data":[]}"#;
    assert_eq!(
        run(
            Cli::Codex,
            vec![(200, body.into())],
            Limits {
                bytes: body.len(),
                ..LIMITS
            }
        )
        .0,
        Ok(vec![])
    );
    assert_eq!(
        run(
            Cli::Codex,
            vec![(200, body.into())],
            Limits {
                bytes: body.len() - 1,
                ..LIMITS
            }
        )
        .0,
        Err(ModelDiscoveryError::LimitExceeded)
    );
    let page = r#"{"models":[],"nextPageToken":"next"}"#;
    assert_eq!(
        run(
            Cli::Agy,
            vec![(200, page.into()), (200, r#"{"models":[]}"#.into())],
            Limits {
                bytes: page.len() + 1,
                ..LIMITS
            }
        )
        .0,
        Err(ModelDiscoveryError::LimitExceeded)
    );
}

#[test]
fn timeout_and_connection_failure_are_sanitized() {
    let server = Server::start(
        vec![(200, r#"{"data":[]}"#.into())],
        Duration::from_millis(300),
    );
    let temp = tempfile::tempdir().unwrap();
    let loc = locations(temp.path(), Cli::Codex);
    let prepared = prepare(&loc, request(Cli::Codex, &server.base)).unwrap();
    assert_eq!(
        tauri::async_runtime::block_on(fetch_with_limits(
            prepared,
            Limits {
                timeout: Duration::from_millis(100),
                ..LIMITS
            }
        )),
        Err(ModelDiscoveryError::Timeout)
    );
    server.finish();
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    drop(listener);
    let prepared = prepare(&loc, request(Cli::Codex, &base)).unwrap();
    assert_eq!(
        tauri::async_runtime::block_on(fetch(prepared)),
        Err(ModelDiscoveryError::Network)
    );
}

#[test]
fn chunked_response_limit_and_total_pagination_deadline_are_enforced() {
    let temp = tempfile::tempdir().unwrap();
    let loc = locations(temp.path(), Cli::Codex);
    let server = Server::respond(vec![(200, r#"{"data":[]}"#.into())], Duration::ZERO, true);
    let prepared = prepare(&loc, request(Cli::Codex, &server.base)).unwrap();
    assert_eq!(
        tauri::async_runtime::block_on(fetch_with_limits(
            prepared,
            Limits {
                bytes: 10,
                ..LIMITS
            }
        )),
        Err(ModelDiscoveryError::LimitExceeded)
    );
    server.finish();

    let server = Server::start(
        vec![
            (200, r#"{"models":[],"nextPageToken":"second"}"#.into()),
            (200, r#"{"models":[]}"#.into()),
        ],
        Duration::from_millis(300),
    );
    let prepared = prepare(
        &locations(temp.path(), Cli::Agy),
        request(Cli::Agy, &server.base),
    )
    .unwrap();
    assert_eq!(
        tauri::async_runtime::block_on(fetch_with_limits(
            prepared,
            Limits {
                timeout: Duration::from_millis(500),
                ..LIMITS
            }
        )),
        Err(ModelDiscoveryError::Timeout)
    );
    assert_eq!(server.finish().len(), 2);
}
