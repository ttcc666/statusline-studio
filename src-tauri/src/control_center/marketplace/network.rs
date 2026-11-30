use super::*;
use reqwest::{Client, Url};
use serde::de::DeserializeOwned;
use std::{
    sync::OnceLock,
    time::{Duration, Instant},
};

type Cached = BTreeMap<String, (Instant, Vec<u8>)>;
static CACHE: OnceLock<Mutex<Cached>> = OnceLock::new();

pub(super) struct Http {
    client: Client,
    deadline: Instant,
    cancelled: Arc<AtomicBool>,
    requests: usize,
    pub(super) fresh: bool,
    #[cfg(test)]
    endpoint: Option<std::net::SocketAddr>,
}

impl Http {
    pub(super) fn new(cancelled: Arc<AtomicBool>) -> Result<Self> {
        let client = Client::builder()
            .use_native_tls()
            .redirect(reqwest::redirect::Policy::none())
            .retry(reqwest::retry::never())
            .user_agent("Statusline-Studio/0.1 public-marketplace")
            .connect_timeout(Duration::from_secs(5))
            .build()
            .map_err(|e| e.to_string())?;
        Ok(Self {
            client,
            deadline: Instant::now() + Duration::from_secs(120),
            cancelled,
            requests: 0,
            fresh: false,
            #[cfg(test)]
            endpoint: None,
        })
    }

    pub(super) fn check(&self) -> Result<()> {
        if self.cancelled.load(Ordering::SeqCst) {
            return Err("Download cancelled".into());
        }
        if Instant::now() >= self.deadline {
            return Err("Marketplace request timed out".into());
        }
        Ok(())
    }

    pub(super) async fn json<T: DeserializeOwned>(&mut self, url: Url) -> Result<T> {
        let bytes = self.bytes(url, 8 * 1024 * 1024).await?;
        serde_json::from_slice(&bytes).map_err(|_| "Invalid marketplace response".into())
    }

    pub(super) async fn bytes(&mut self, url: Url, limit: usize) -> Result<Vec<u8>> {
        self.check()?;
        if url.scheme() != "https"
            || !url.username().is_empty()
            || url.password().is_some()
            || url.port().is_some()
            || !matches!(
                url.host_str(),
                Some(
                    "registry.modelcontextprotocol.io"
                        | "skills.sh"
                        | "api.github.com"
                        | "raw.githubusercontent.com"
                )
            )
        {
            return Err("Unsupported marketplace host".into());
        }
        let key = url.as_str().to_owned();
        let cache = CACHE.get_or_init(Mutex::default);
        if let Some((time, bytes)) = cache.lock().map_err(|e| e.to_string())?.get(&key) {
            if !self.fresh && time.elapsed() < Duration::from_secs(300) {
                if bytes.len() > limit {
                    return Err("Marketplace response exceeds size limit".into());
                }
                return Ok(bytes.clone());
            }
        }
        self.requests += 1;
        if self.requests > 256 {
            return Err("Too many requests; select a smaller repository directory".into());
        }
        let timeout = self
            .deadline
            .saturating_duration_since(Instant::now())
            .min(Duration::from_secs(20));
        #[cfg(test)]
        let url = if let Some(endpoint) = self.endpoint {
            let mut fixture_url = url;
            fixture_url.set_scheme("http").expect("fixture scheme");
            fixture_url
                .set_host(Some("127.0.0.1"))
                .expect("fixture host");
            fixture_url
                .set_port(Some(endpoint.port()))
                .expect("fixture port");
            fixture_url
        } else {
            url
        };
        let mut response = self
            .client
            .get(url)
            .timeout(timeout)
            .send()
            .await
            .map_err(|_| "Could not reach the public source; check your network or proxy")?;
        self.check()?;
        if !response.status().is_success() {
            let retry = response
                .headers()
                .get("retry-after")
                .or_else(|| response.headers().get("x-ratelimit-reset"))
                .and_then(|v| v.to_str().ok())
                .unwrap_or("see source site");
            return Err(format!(
                "Public source returned HTTP {}; retry/reset: {retry}",
                response.status().as_u16()
            ));
        }
        if response.content_length().is_some_and(|v| v > limit as u64) {
            return Err("Marketplace response exceeds size limit".into());
        }
        let mut bytes = Vec::new();
        while let Some(chunk) = response
            .chunk()
            .await
            .map_err(|_| "Marketplace download interrupted")?
        {
            self.check()?;
            if bytes.len() + chunk.len() > limit {
                return Err("Marketplace response exceeds size limit".into());
            }
            bytes.extend_from_slice(&chunk);
        }
        if bytes.len() <= 1024 * 1024 {
            let mut cache = cache.lock().map_err(|e| e.to_string())?;
            cache.retain(|_, (time, _)| time.elapsed() < Duration::from_secs(300));
            if cache.len() >= 32 {
                cache.clear();
            }
            cache.insert(key, (Instant::now(), bytes.clone()));
        }
        Ok(bytes)
    }
}

pub(super) fn url(base: &str, segments: &[&str]) -> Result<Url> {
    let mut url = Url::parse(base).map_err(|e| e.to_string())?;
    url.path_segments_mut()
        .map_err(|_| "Invalid source URL")?
        .extend(segments);
    Ok(url)
}

pub(crate) async fn search(request: MarketSearch) -> Result<MarketPage> {
    let mut http = Http::new(Arc::new(AtomicBool::new(false)))?;
    match request {
        MarketSearch::Registry { query, cursor } => {
            registry::search(&mut http, &query, cursor.as_deref()).await
        }
        MarketSearch::SkillsSh { query } => {
            if query.trim().len() < 2 || query.len() > 200 {
                return Err("Enter 2–200 characters to search Skills.sh".into());
            }
            let mut endpoint = url("https://skills.sh", &["api", "search"])?;
            endpoint
                .query_pairs_mut()
                .append_pair("q", query.trim())
                .append_pair("limit", "30");
            #[derive(Deserialize)]
            struct Response {
                skills: Vec<Skill>,
            }
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct Skill {
                id: String,
                name: String,
                source: String,
                skill_id: String,
                installs: u32,
            }
            let response: Response = http.json(endpoint).await?;
            let mut entries = vec![];
            for item in response.skills.into_iter().take(50) {
                let source = GithubSource {
                    repository: item.source.clone(),
                    reference: "HEAD".into(),
                    path: String::new(),
                };
                let reference = validate_source(&source)
                    .ok()
                    .map(|()| MarketReference::SkillsSh {
                        repository: item.source.clone(),
                        skill: item.skill_id,
                    });
                let problem = reference.is_none().then(|| {
                    "Only GitHub downloads are supported; visit the source for this skill".into()
                });
                entries.push(MarketEntry {
                    id: format!("skills.sh:{}", item.id),
                    name: item.name,
                    description: item.source,
                    url: url("https://skills.sh", &item.id.split('/').collect::<Vec<_>>())?.into(),
                    version: String::new(),
                    installs: Some(item.installs),
                    reference,
                    problem,
                });
            }
            Ok(MarketPage {
                entries,
                next_cursor: None,
            })
        }
        MarketSearch::Github { source, query } => github::search(&mut http, source, &query).await,
    }
}

pub(crate) async fn detail(reference: MarketReference) -> Result<MarketDetail> {
    let mut http = Http::new(Arc::new(AtomicBool::new(false)))?;
    read_detail(&mut http, reference).await
}

async fn read_detail(http: &mut Http, reference: MarketReference) -> Result<MarketDetail> {
    match reference {
        MarketReference::Registry { name, version } => {
            registry::detail(http, &name, &version).await
        }
        MarketReference::Github { source } => github::detail(http, source).await,
        MarketReference::SkillsSh { repository, skill } => {
            let source = GithubSource {
                repository,
                reference: "HEAD".into(),
                path: String::new(),
            };
            let mut candidates = github::candidates(http, source, "").await?;
            // Fast path: folder names often match, but SKILL.md names can differ.
            let exact: Vec<_> = candidates
                .iter()
                .filter(|c| c.name == skill)
                .cloned()
                .collect();
            if exact.len() == 1 {
                if let Some(MarketReference::Github { source }) = exact[0].reference.clone() {
                    let content = github::manifest(http, &source).await?;
                    if github::metadata(&content).is_ok_and(|(name, _)| name == skill) {
                        return github::detail(http, source).await;
                    }
                }
            }
            // Large repositories offer directory selection instead of fetching hundreds of manifests.
            // Keep the metadata scan below the network request budget for smaller repositories.
            if candidates.len() <= 200 {
                for candidate in &mut candidates {
                    if let Some(MarketReference::Github { source }) = &candidate.reference {
                        let content = github::manifest(http, source).await?;
                        match github::metadata(&content) {
                            Ok((name, description)) => {
                                candidate.name = name;
                                candidate.description = description;
                            }
                            Err(error) => {
                                candidate.description = error.clone();
                                candidate.problem = Some(error);
                                candidate.reference = None;
                            }
                        }
                    }
                }
                let matches: Vec<_> = candidates
                    .iter()
                    .filter(|c| c.name == skill && c.reference.is_some())
                    .cloned()
                    .collect();
                if matches.len() == 1 {
                    if let Some(MarketReference::Github { source }) = matches[0].reference.clone() {
                        return github::detail(http, source).await;
                    }
                }
            }
            let entry = MarketEntry {
                id: skill.clone(),
                name: skill,
                description: "Choose the exact skill directory".into(),
                url: "https://skills.sh".into(),
                version: String::new(),
                installs: None,
                reference: None,
                problem: None,
            };
            Ok(MarketDetail {
                entry,
                choices: vec![],
                candidates,
                skill: None,
            })
        }
    }
}

pub(crate) async fn prepare(
    request: &MarketInstall,
    cancelled: Arc<AtomicBool>,
) -> Result<PreparedInstall> {
    skills::valid_name(&request.name)?;
    store::validate_targets(&request.targets)?;
    if request.discovery_id.len() > 2048 {
        return Err("Invalid source identity".into());
    }
    let mut http = Http::new(cancelled)?;
    match &request.reference {
        MarketReference::Registry { name, version } => {
            registry::prepare(&mut http, name, version, request).await
        }
        MarketReference::Github { source } => {
            github::prepare(&mut http, source.clone(), &request.discovery_id).await
        }
        MarketReference::SkillsSh { .. } => {
            Err("Choose a resolved GitHub skill before downloading".into())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};

    fn fixture(responses: Vec<(u16, Vec<u8>)>) -> (Http, std::thread::JoinHandle<Vec<String>>) {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let address = listener.local_addr().unwrap();
        let thread = std::thread::spawn(move || {
            let mut requests = vec![];
            for (status, body) in responses {
                let deadline = Instant::now() + Duration::from_secs(10);
                let mut stream = loop {
                    match listener.accept() {
                        Ok((stream, _)) => break stream,
                        Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                            assert!(Instant::now() < deadline, "fixture request did not arrive");
                            std::thread::sleep(Duration::from_millis(5));
                        }
                        Err(error) => panic!("{error}"),
                    }
                };
                stream.set_nonblocking(false).unwrap();
                stream
                    .set_read_timeout(Some(Duration::from_secs(5)))
                    .unwrap();
                let mut request = Vec::new();
                let mut buffer = [0; 4096];
                while !request.windows(4).any(|w| w == b"\r\n\r\n") {
                    let read = stream.read(&mut buffer).unwrap();
                    assert!(read > 0);
                    request.extend_from_slice(&buffer[..read]);
                }
                requests.push(String::from_utf8(request).unwrap());
                write!(stream,"HTTP/1.1 {status} Test\r\nContent-Length: {}\r\nConnection: close\r\nRetry-After: 60\r\n\r\n",body.len()).unwrap();
                stream.write_all(&body).unwrap();
            }
            requests
        });
        let mut http = Http::new(Arc::new(AtomicBool::new(false))).unwrap();
        http.client = Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .unwrap();
        http.endpoint = Some(address);
        (http, thread)
    }

    #[test]
    fn upstream_check_refreshes_head_and_previews_the_exact_directory() {
        let temp = tempfile::tempdir().unwrap();
        let loc = crate::control_center::tests::locations(&temp);
        let mut catalog = store::load(&loc).unwrap();
        let old_content = b"---\nname: example\ndescription: Old\n---\nOld instructions";
        let id = store::add(
            &mut catalog,
            "example".into(),
            vec![Cli::Codex],
            Payload::Skill {
                source: temp.path().join("unused"),
                files: Files::from([
                    ("SKILL.md".into(), Some(old_content.to_vec())),
                    ("old.txt".into(), Some(b"old".to_vec())),
                ]),
            },
        )
        .unwrap();
        catalog.resources[0].origin = Some(ResourceOrigin {
            id: "github:fixture/update-check/skills/example".into(),
            discovery_id: "skills.sh:fixture/update-check/example".into(),
            url: "https://github.com/fixture/update-check".into(),
            version: "a".repeat(40),
        });
        store::persist(&loc, &catalog).unwrap();
        let before = std::fs::read(loc.data.join("catalog.bin")).unwrap();
        let tree = serde_json::json!({"truncated":false,"tree":[
            {"path":"SKILL.md","mode":"100644","type":"blob","size":60},
            {"path":"asset.png","mode":"100644","type":"blob","size":4}
        ]});
        let content = b"---\nname: example\ndescription: New\n---\nNew instructions";
        let (mut http, thread) = fixture(vec![
            (
                200,
                serde_json::to_vec(&serde_json::json!({"sha":"a".repeat(40)})).unwrap(),
            ),
            (
                200,
                serde_json::to_vec(&serde_json::json!({"sha":"b".repeat(40)})).unwrap(),
            ),
            (200, serde_json::to_vec(&tree).unwrap()),
            (200, content.to_vec()),
        ]);
        assert!(tauri::async_runtime::block_on(updates::check_with(
            &mut http,
            updates::installed(&loc, &id, 1).unwrap()
        ))
        .unwrap()
        .is_none());
        let update = tauri::async_runtime::block_on(updates::check_with(
            &mut http,
            updates::installed(&loc, &id, 1).unwrap(),
        ))
        .unwrap()
        .unwrap();
        assert_eq!(update.detail.entry.version, "b".repeat(40));
        assert_eq!(
            update.detail.entry.id,
            "github:fixture/update-check/skills/example"
        );
        assert_eq!(update.current_content.as_bytes(), old_content);
        assert_eq!(update.detail.skill.unwrap().content.as_bytes(), content);
        assert_eq!(update.added, ["asset.png"]);
        assert_eq!(update.removed, ["old.txt"]);
        let requests = thread.join().unwrap();
        assert!(requests[0].starts_with("GET /repos/fixture/update-check/commits/HEAD "));
        assert!(requests[1].starts_with("GET /repos/fixture/update-check/commits/HEAD "));
        assert!(requests[2].contains(&format!("{}:skills%2Fexample", "b".repeat(40))));
        assert!(requests[3].starts_with(&format!(
            "GET /fixture/update-check/{}/skills/example/SKILL.md ",
            "b".repeat(40)
        )));
        assert_eq!(std::fs::read(loc.data.join("catalog.bin")).unwrap(), before);
        for (responses, expected) in [
            (vec![(429, b"rate limited".to_vec())], "429"),
            (
                vec![
                    (
                        200,
                        serde_json::to_vec(&serde_json::json!({"sha":"c".repeat(40)})).unwrap(),
                    ),
                    (404, b"directory removed".to_vec()),
                ],
                "404",
            ),
        ] {
            let (mut http, thread) = fixture(responses);
            let error = tauri::async_runtime::block_on(updates::check_with(
                &mut http,
                updates::installed(&loc, &id, 1).unwrap(),
            ))
            .err()
            .expect("upstream error");
            assert!(error.contains(expected), "{error}");
            thread.join().unwrap();
            assert_eq!(std::fs::read(loc.data.join("catalog.bin")).unwrap(), before);
        }
    }

    #[test]
    fn downloads_pinned_complete_skill_including_binary_assets() {
        let tree = serde_json::json!({"truncated":false,"tree":[
            {"path":"SKILL.md","mode":"100644","type":"blob","size":62},
            {"path":"logo.png","mode":"100644","type":"blob","size":4}
        ]});
        let (mut http, thread) = fixture(vec![
            (200, serde_json::to_vec(&tree).unwrap()),
            (
                200,
                b"---\nname: example\ndescription: Example skill\n---\nInstructions".to_vec(),
            ),
            (200, vec![0, 255, 128, 17]),
        ]);
        let source = GithubSource {
            repository: "fixture/download".into(),
            reference: "a".repeat(40),
            path: "skills/example".into(),
        };
        let prepared = tauri::async_runtime::block_on(github::prepare(
            &mut http,
            source,
            "skills.sh:fixture/download/example",
        ))
        .unwrap();
        let Payload::Skill { source, files } = &prepared.payload else {
            panic!("skill expected")
        };
        assert_eq!(files["logo.png"], Some(vec![0, 255, 128, 17]));
        assert_eq!(
            std::fs::read(source.join("logo.png")).unwrap(),
            vec![0, 255, 128, 17]
        );
        assert_eq!(prepared.origin.version, "a".repeat(40));
        let requests = thread.join().unwrap();
        assert!(requests[0]
            .contains("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa:skills%2Fexample?recursive=1"));
        assert!(requests[1].contains(
            "/fixture/download/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/skills/example/SKILL.md"
        ));
    }

    #[test]
    fn network_errors_limits_and_cancellation_are_explicit() {
        let (mut http, thread) = fixture(vec![(429, b"limited".to_vec())]);
        let error = tauri::async_runtime::block_on(http.bytes(
            url("https://skills.sh", &["fixture-rate-limit"]).unwrap(),
            100,
        ))
        .unwrap_err();
        assert!(error.contains("429") && error.contains("60"));
        thread.join().unwrap();
        let (mut http, thread) = fixture(vec![(200, vec![1; 101])]);
        assert!(tauri::async_runtime::block_on(
            http.bytes(url("https://skills.sh", &["fixture-limit"]).unwrap(), 100)
        )
        .unwrap_err()
        .contains("size limit"));
        thread.join().unwrap();
        http.cancelled.store(true, Ordering::SeqCst);
        assert!(tauri::async_runtime::block_on(
            http.bytes(url("https://skills.sh", &["fixture-cancel"]).unwrap(), 100)
        )
        .unwrap_err()
        .contains("cancelled"));
        http.cancelled.store(false, Ordering::SeqCst);
        assert!(tauri::async_runtime::block_on(http.bytes(
            reqwest::Url::parse("https://example.org/arbitrary").unwrap(),
            100
        ))
        .unwrap_err()
        .contains("host"));
    }

    #[test]
    fn registry_search_preserves_cursor_and_excludes_inactive_entries() {
        let row = |name: &str, status: &str| serde_json::json!({"server":{"name":name,"description":"Example","version":"1.0"},"_meta":{"io.modelcontextprotocol.registry/official":{"status":status}}});
        let response = serde_json::json!({"servers":[row("example/active","active"),row("example/deleted","deleted")],"metadata":{"nextCursor":"example/next:1.0"}});
        let (mut http, thread) = fixture(vec![(200, serde_json::to_vec(&response).unwrap())]);
        let page = tauri::async_runtime::block_on(registry::search(
            &mut http,
            "fixture-page",
            Some("example/previous:1.0"),
        ))
        .unwrap();
        assert_eq!(page.entries.len(), 1);
        assert_eq!(page.entries[0].id, "registry:example/active");
        assert_eq!(page.next_cursor.as_deref(), Some("example/next:1.0"));
        let requests = thread.join().unwrap();
        assert!(requests[0].contains("cursor=example%2Fprevious%3A1.0"));
    }

    #[test]
    fn registry_validates_oauth_after_applying_install_options() {
        let response = serde_json::json!({
            "server": {
                "name": "org.test/oauth-validation", "description": "Example", "version": "1.0.0",
                "packages": [{"registryType": "npm", "identifier": "@test/example", "version": "1.0.0", "transport": {"type": "stdio"}}],
                "remotes": [{"type": "streamable-http", "url": "https://example.com/mcp"}]
            },
            "_meta": {"io.modelcontextprotocol.registry/official": {"status": "active"}}
        });
        let (mut http, thread) = fixture(vec![(200, serde_json::to_vec(&response).unwrap()); 4]);
        http.fresh = true;
        for (choice, oauth) in [
            ("package:0", false),
            ("package:0", true),
            ("remote:0", false),
            ("remote:0", true),
        ] {
            let request = MarketInstall {
                reference: MarketReference::Registry {
                    name: "org.test/oauth-validation".into(),
                    version: "1.0.0".into(),
                },
                discovery_id: "registry:org.test/oauth-validation".into(),
                name: "example".into(),
                targets: CLIS.to_vec(),
                choice: choice.into(),
                values: BTreeMap::new(),
                oauth,
                download_id: "oauth-validation".into(),
            };
            let prepared = tauri::async_runtime::block_on(registry::prepare(
                &mut http,
                "org.test/oauth-validation",
                "1.0.0",
                &request,
            ));
            if choice == "package:0" && oauth {
                assert!(
                    matches!(prepared, Err(ref error) if error == "Stdio MCP cannot have HTTP settings")
                );
                continue;
            }
            let temp = tempfile::tempdir().unwrap();
            let loc = crate::control_center::tests::locations(&temp);
            let id = install(&loc, request, prepared.unwrap(), &AtomicBool::new(false)).unwrap();
            let editor = store::edit_mcp(&loc, &id).unwrap();
            assert_eq!(editor.config.oauth, oauth);
            assert_eq!(
                editor.config.transport,
                if choice == "package:0" {
                    McpTransport::Stdio
                } else {
                    McpTransport::Http
                }
            );
            store::save_mcp(
                &loc,
                SaveMcp {
                    id: Some(id),
                    revision: Some(1),
                    name: "example".into(),
                    targets: CLIS.to_vec(),
                    config: editor.config,
                    env: None,
                    headers: None,
                },
            )
            .unwrap();
            assert!(loc
                .targets
                .iter()
                .all(|target| !target.mcp.exists() && !target.skills.exists()));
        }
        assert_eq!(thread.join().unwrap().len(), 4);
    }

    #[test]
    fn opens_single_skill_beyond_the_repository_listing_limit() {
        let sha = "d".repeat(40);
        let manifest =
            b"---\nname: dotnet-best-practices\ndescription: .NET guidance\n---\nInstructions";
        let mut nodes: Vec<_> = (0..300)
            .map(|i| {
                serde_json::json!({
                    "path": format!("skills/other-{i}/SKILL.md"),
                    "mode": "100644", "type": "blob", "size": 100
                })
            })
            .collect();
        nodes.push(serde_json::json!({
            "path":"skills/dotnet-best-practices/SKILL.md",
            "mode":"100644", "type":"blob", "size":manifest.len()
        }));
        let tree = serde_json::json!({"truncated":false,"tree":nodes});
        let subtree = serde_json::json!({"truncated":false,"tree":[
            {"path":"SKILL.md","mode":"100644","type":"blob","size":manifest.len()},
            {"path":"references/rules.md","mode":"100644","type":"blob","size":12}
        ]});
        let (mut http, thread) = fixture(vec![
            (
                200,
                serde_json::to_vec(&serde_json::json!({"sha":sha})).unwrap(),
            ),
            (200, serde_json::to_vec(&tree).unwrap()),
            (200, manifest.to_vec()),
            (200, serde_json::to_vec(&subtree).unwrap()),
        ]);
        let detail = tauri::async_runtime::block_on(read_detail(
            &mut http,
            MarketReference::SkillsSh {
                repository: "fixture/large-repository".into(),
                skill: "dotnet-best-practices".into(),
            },
        ))
        .unwrap();
        assert_eq!(detail.entry.name, "dotnet-best-practices");
        assert_eq!(detail.entry.version, sha);
        let Some(MarketReference::Github { source }) = detail.entry.reference else {
            panic!("GitHub reference expected")
        };
        assert_eq!(source.repository, "fixture/large-repository");
        assert_eq!(source.path, "skills/dotnet-best-practices");
        assert_eq!(source.reference, sha);
        let preview = detail.skill.unwrap();
        assert_eq!(preview.content.as_bytes(), manifest);
        assert_eq!(preview.files, ["SKILL.md", "references/rules.md"]);
        let requests = thread.join().unwrap();
        assert_eq!(requests.len(), 4);
        assert!(requests[2].starts_with(&format!(
            "GET /fixture/large-repository/{sha}/skills/dotnet-best-practices/SKILL.md "
        )));
        assert!(requests[3].contains(&format!(
            "/git/trees/{sha}:skills%2Fdotnet-best-practices?recursive=1"
        )));
        assert!(requests.iter().all(|request| !request.contains("/other-")));
    }

    #[test]
    fn large_repository_requires_directory_selection_when_identity_is_uncertain() {
        for case in ["ambiguous", "metadata-mismatch", "different-folder"] {
            let sha = "e".repeat(40);
            let mut nodes: Vec<_> = (0..201)
                .map(|i| {
                    serde_json::json!({
                        "path": format!("skills/other-{i}/SKILL.md"),
                        "mode":"100644", "type":"blob", "size":100
                    })
                })
                .collect();
            let paths = match case {
                "ambiguous" => vec!["first/example", "second/example"],
                "metadata-mismatch" => vec!["skills/example"],
                _ => vec!["skills/actual-folder"],
            };
            for path in &paths {
                nodes.push(serde_json::json!({
                    "path":format!("{path}/SKILL.md"),
                    "mode":"100644", "type":"blob", "size":100
                }));
            }
            let mut responses = vec![
                (
                    200,
                    serde_json::to_vec(&serde_json::json!({"sha":sha})).unwrap(),
                ),
                (
                    200,
                    serde_json::to_vec(&serde_json::json!({"truncated":false,"tree":nodes}))
                        .unwrap(),
                ),
            ];
            if case == "metadata-mismatch" {
                responses.push((
                    200,
                    b"---\nname: another-skill\ndescription: Another skill\n---\nInstructions"
                        .to_vec(),
                ));
            }
            let expected_requests = responses.len();
            let (mut http, thread) = fixture(responses);
            let detail = tauri::async_runtime::block_on(read_detail(
                &mut http,
                MarketReference::SkillsSh {
                    repository: format!("fixture/large-{case}"),
                    skill: "example".into(),
                },
            ))
            .unwrap();
            assert!(detail.skill.is_none(), "{case}");
            assert!(detail.entry.reference.is_none(), "{case}");
            assert_eq!(detail.candidates.len(), 201 + paths.len(), "{case}");
            let candidate_paths: Vec<_> = detail
                .candidates
                .iter()
                .map(|candidate| {
                    let Some(MarketReference::Github { source }) = &candidate.reference else {
                        panic!("selectable GitHub directory expected")
                    };
                    assert_eq!(source.reference, sha);
                    source.path.as_str()
                })
                .collect();
            for path in paths {
                assert!(candidate_paths.contains(&path), "{case}: {path}");
            }
            let requests = thread.join().unwrap();
            assert_eq!(requests.len(), expected_requests, "{case}");
            assert!(requests.iter().all(|request| !request.contains("/other-")));
        }
    }

    #[test]
    fn repository_search_keeps_its_limit_and_can_filter_beyond_it() {
        let mut nodes: Vec<_> = (0..201)
            .map(|i| {
                serde_json::json!({
                    "path":format!("skills/other-{i}/SKILL.md"),
                    "mode":"100644", "type":"blob", "size":100
                })
            })
            .collect();
        nodes.push(serde_json::json!({
            "path":"skills/dotnet-best-practices/SKILL.md",
            "mode":"100644", "type":"blob", "size":100
        }));
        let (mut http, thread) = fixture(vec![(
            200,
            serde_json::to_vec(&serde_json::json!({"truncated":false,"tree":nodes})).unwrap(),
        )]);
        let source = GithubSource {
            repository: "fixture/large-search".into(),
            reference: "f".repeat(40),
            path: String::new(),
        };
        let error = tauri::async_runtime::block_on(github::search(&mut http, source.clone(), ""))
            .err()
            .expect("unfiltered listing must stay bounded");
        assert!(error.contains("More than 200 skills"));
        let page =
            tauri::async_runtime::block_on(github::search(&mut http, source, "dotnet")).unwrap();
        assert_eq!(page.entries.len(), 1);
        assert_eq!(
            page.entries[0].id,
            "github:fixture/large-search/skills/dotnet-best-practices"
        );
        assert_eq!(thread.join().unwrap().len(), 1);
    }

    #[test]
    fn resolves_skill_name_to_a_different_directory_at_a_fixed_commit() {
        let sha = "b".repeat(40);
        let tree = serde_json::json!({"truncated":false,"tree":[
            {"path":"skills/not-a-skill/SKILL.md","mode":"100644","type":"blob","size":20},
            {"path":"skills/react-best-practices/SKILL.md","mode":"100644","type":"blob","size":100}
        ]});
        let subtree = serde_json::json!({"truncated":false,"tree":[
            {"path":"SKILL.md","mode":"100644","type":"blob","size":100}
        ]});
        let (mut http, thread) = fixture(vec![
            (200, serde_json::to_vec(&serde_json::json!({"sha":sha})).unwrap()),
            (200, serde_json::to_vec(&tree).unwrap()),
            (200, b"# Plain documentation".to_vec()),
            (200, b"---\nname: vercel-react-best-practices\ndescription: React guidance\n---\nInstructions".to_vec()),
            (200, serde_json::to_vec(&subtree).unwrap()),
        ]);
        let detail = tauri::async_runtime::block_on(read_detail(
            &mut http,
            MarketReference::SkillsSh {
                repository: "fixture/name-resolution".into(),
                skill: "vercel-react-best-practices".into(),
            },
        ))
        .unwrap();
        assert_eq!(detail.entry.name, "vercel-react-best-practices");
        assert_eq!(detail.entry.version, sha);
        let Some(MarketReference::Github { source }) = detail.entry.reference else {
            panic!("GitHub reference expected")
        };
        assert_eq!(source.path, "skills/react-best-practices");
        assert_eq!(detail.skill.unwrap().files, ["SKILL.md"]);
        let requests = thread.join().unwrap();
        assert_eq!(requests.len(), 5);
        assert!(requests[3].contains(&format!("/{sha}/skills/react-best-practices/SKILL.md")));
    }

    #[test]
    fn rejects_truncated_trees_and_lfs_downloads() {
        let (mut http, thread) = fixture(vec![(200, br#"{"truncated":true,"tree":[]}"#.to_vec())]);
        let mut source = GithubSource {
            repository: "fixture/truncated".into(),
            reference: "c".repeat(40),
            path: "skill".into(),
        };
        assert!(tauri::async_runtime::block_on(github::prepare(
            &mut http,
            source.clone(),
            "fixture"
        ))
        .err()
        .unwrap()
        .contains("truncated"));
        thread.join().unwrap();
        source.repository = "fixture/lfs".into();
        let tree = serde_json::json!({"truncated":false,"tree":[
            {"path":"SKILL.md","mode":"100644","type":"blob","size":100}
        ]});
        let (mut http, thread) = fixture(vec![
            (200, serde_json::to_vec(&tree).unwrap()),
            (
                200,
                b"version https://git-lfs.github.com/spec/v1\noid sha256:abc".to_vec(),
            ),
        ]);
        assert!(
            tauri::async_runtime::block_on(github::prepare(&mut http, source, "fixture"))
                .err()
                .unwrap()
                .contains("Git LFS")
        );
        thread.join().unwrap();
    }

    #[test]
    fn interrupted_response_is_an_error() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let endpoint = listener.local_addr().unwrap();
        let thread = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(5)))
                .unwrap();
            let mut request = [0; 4096];
            assert!(stream.read(&mut request).unwrap() > 0);
            stream
                .write_all(
                    b"HTTP/1.1 200 OK\r\nContent-Length: 100\r\nConnection: close\r\n\r\nshort",
                )
                .unwrap();
        });
        let mut http = Http::new(Arc::new(AtomicBool::new(false))).unwrap();
        http.client = Client::builder().no_proxy().build().unwrap();
        http.endpoint = Some(endpoint);
        let error = tauri::async_runtime::block_on(http.bytes(
            url("https://skills.sh", &["fixture-interrupted"]).unwrap(),
            100,
        ))
        .unwrap_err();
        assert!(error.contains("interrupted"), "{error}");
        thread.join().unwrap();
    }
}
