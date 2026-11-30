use super::{
    network::{url, Http},
    *,
};

#[derive(Deserialize)]
struct Tree {
    tree: Vec<Node>,
    truncated: bool,
}
#[derive(Deserialize)]
struct Node {
    path: String,
    mode: String,
    #[serde(rename = "type")]
    kind: String,
    size: Option<u64>,
}

pub(super) async fn resolve(http: &mut Http, mut source: GithubSource) -> Result<GithubSource> {
    validate_source(&source)?;
    if source.reference.len() != 40 || !source.reference.bytes().all(|c| c.is_ascii_hexdigit()) {
        #[derive(Deserialize)]
        struct Commit {
            sha: String,
        }
        let result: Commit = http
            .json(url(
                "https://api.github.com",
                &[
                    "repos",
                    source
                        .repository
                        .split('/')
                        .next()
                        .expect("validated owner"),
                    source.repository.split('/').nth(1).expect("validated repo"),
                    "commits",
                    &source.reference,
                ],
            )?)
            .await?;
        if result.sha.len() != 40 || !result.sha.bytes().all(|c| c.is_ascii_hexdigit()) {
            return Err("Invalid GitHub commit".into());
        }
        source.reference = result.sha;
    }
    Ok(source)
}

async fn tree(http: &mut Http, source: &GithubSource) -> Result<Vec<Node>> {
    let parts: Vec<_> = source.repository.split('/').collect();
    let tree_ref = if source.path.is_empty() {
        source.reference.clone()
    } else {
        format!("{}:{}", source.reference, source.path)
    };
    let mut endpoint = url(
        "https://api.github.com",
        &["repos", parts[0], parts[1], "git", "trees", &tree_ref],
    )?;
    endpoint.query_pairs_mut().append_pair("recursive", "1");
    let result: Tree = http.json(endpoint).await?;
    if result.truncated {
        return Err("GitHub returned a truncated tree; this repository is too large".into());
    }
    Ok(result
        .tree
        .into_iter()
        .map(|mut node| {
            if !source.path.is_empty() {
                node.path = format!("{}/{}", source.path, node.path);
            }
            node
        })
        .collect())
}

fn raw(source: &GithubSource, path: &str) -> Result<reqwest::Url> {
    let mut segments: Vec<_> = source.repository.split('/').collect();
    segments.push(&source.reference);
    segments.extend(path.split('/'));
    url("https://raw.githubusercontent.com", &segments)
}

fn identity(source: &GithubSource) -> String {
    format!(
        "github:{}/{}",
        source.repository.to_lowercase(),
        source.path
    )
}

fn entry(source: GithubSource, name: String, description: String) -> Result<MarketEntry> {
    let mut segments: Vec<_> = source.repository.split('/').collect();
    segments.extend(["tree", &source.reference]);
    segments.extend(source.path.split('/').filter(|p| !p.is_empty()));
    Ok(MarketEntry {
        id: identity(&source),
        name,
        description,
        url: url("https://github.com", &segments)?.into(),
        version: source.reference.clone(),
        installs: None,
        reference: Some(MarketReference::Github { source }),
        problem: None,
    })
}

pub(super) async fn search(
    http: &mut Http,
    source: GithubSource,
    query: &str,
) -> Result<MarketPage> {
    let entries = candidates(http, source, query).await?;
    if entries.len() > 200 {
        return Err("More than 200 skills; narrow the directory or search".into());
    }
    Ok(MarketPage {
        entries,
        next_cursor: None,
    })
}

// Detail resolution must see the full tree before choosing a skill directory.
pub(super) async fn candidates(
    http: &mut Http,
    source: GithubSource,
    query: &str,
) -> Result<Vec<MarketEntry>> {
    if query.len() > 200 {
        return Err("Search query is too long".into());
    }
    let source = resolve(http, source).await?;
    let query = query.to_lowercase();
    let mut entries = vec![];
    for node in tree(http, &source).await? {
        if node.path != "SKILL.md" && !node.path.ends_with("/SKILL.md") {
            continue;
        }
        let path = node.path.strip_suffix("/SKILL.md").unwrap_or("");
        if !source.path.is_empty()
            && path != source.path
            && !path.starts_with(&format!("{}/", source.path))
        {
            continue;
        }
        if node.mode != "100644" && node.mode != "100755" {
            continue;
        }
        if !path.to_lowercase().contains(&query) {
            continue;
        }
        github_path(&node.path)?;
        let name = if path.is_empty() {
            source
                .repository
                .split('/')
                .next_back()
                .expect("repo")
                .to_string()
        } else {
            path.rsplit('/').next().expect("folder").to_string()
        };
        entries.push(entry(
            GithubSource {
                path: path.into(),
                ..source.clone()
            },
            name,
            node.path,
        )?);
    }
    Ok(entries)
}

pub(super) async fn manifest(http: &mut Http, source: &GithubSource) -> Result<String> {
    let path = if source.path.is_empty() {
        "SKILL.md".into()
    } else {
        format!("{}/SKILL.md", source.path)
    };
    let bytes = http.bytes(raw(source, &path)?, 512 * 1024).await?;
    String::from_utf8(bytes).map_err(|_| "SKILL.md must use UTF-8".into())
}

pub(super) fn metadata(content: &str) -> Result<(String, String)> {
    skills::validate(&BTreeMap::from([(
        "SKILL.md".into(),
        Some(content.as_bytes().to_vec()),
    )]))?;
    let lines: Vec<_> = content
        .trim_start_matches('\u{feff}')
        .lines()
        .skip(1)
        .take_while(|line| *line != "---")
        .collect();
    let value = |key: &str| -> Result<String> {
        let (index, text) = lines
            .iter()
            .enumerate()
            .find_map(|(i, line)| line.strip_prefix(key).map(|s| (i, s.trim())))
            .ok_or("Missing skill metadata")?;
        if matches!(text, "|" | ">" | "|-" | ">-") {
            Ok(lines[index + 1..]
                .iter()
                .take_while(|l| l.starts_with(' ') || l.is_empty())
                .map(|l| l.trim())
                .collect::<Vec<_>>()
                .join(" "))
        } else {
            Ok(text.trim_matches(['\'', '"']).to_string())
        }
    };
    Ok((value("name:")?, value("description:")?))
}

fn selected(nodes: Vec<Node>, source: &GithubSource) -> Result<Vec<(String, Node)>> {
    let prefix = if source.path.is_empty() {
        String::new()
    } else {
        format!("{}/", source.path)
    };
    let mut result: Vec<(String, Node)> = vec![];
    let mut bytes = 0u64;
    for node in nodes {
        let Some(relative) = node.path.strip_prefix(&prefix) else {
            continue;
        };
        if relative.is_empty() {
            continue;
        }
        github_path(relative)?;
        if !matches!(
            (node.kind.as_str(), node.mode.as_str()),
            ("tree", "040000") | ("blob", "100644" | "100755")
        ) {
            return Err("Skills containing symlinks or submodules cannot be downloaded".into());
        }
        if result
            .iter()
            .any(|(p, _)| p.to_lowercase() == relative.to_lowercase())
        {
            return Err("Duplicate case-insensitive skill path".into());
        }
        bytes += node.size.unwrap_or(0);
        if bytes > 16 * 1024 * 1024 || result.len() >= skills::MAX_FILES {
            return Err("Skill exceeds 16 MiB or 2048 entries".into());
        }
        result.push((relative.into(), node));
    }
    if !result
        .iter()
        .any(|(p, n)| p == "SKILL.md" && n.kind == "blob")
    {
        return Err("Select a folder containing SKILL.md".into());
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn source() -> GithubSource {
        GithubSource {
            repository: "example/repo".into(),
            reference: "a".repeat(40),
            path: "skills/example".into(),
        }
    }
    fn file(path: &str, mode: &str, size: u64) -> Node {
        Node {
            path: format!("skills/example/{path}"),
            mode: mode.into(),
            kind: "blob".into(),
            size: Some(size),
        }
    }

    #[test]
    fn validates_complete_skill_tree() {
        let nodes = vec![
            file("SKILL.md", "100644", 30),
            file("assets/logo.png", "100644", 256),
            file("scripts/run.py", "100755", 15),
        ];
        let selected = selected(nodes, &source()).unwrap();
        assert_eq!(
            selected.iter().map(|(p, _)| p.as_str()).collect::<Vec<_>>(),
            ["SKILL.md", "assets/logo.png", "scripts/run.py"]
        );
        assert_eq!(
            raw(&source(), "skills/example/assets/logo.png")
                .unwrap()
                .as_str(),
            format!(
                "https://raw.githubusercontent.com/example/repo/{}/skills/example/assets/logo.png",
                "a".repeat(40)
            )
        );
    }

    #[test]
    fn rejects_unsafe_tree_entries_and_limits() {
        for node in [
            file("../escape", "100644", 1),
            file("link", "120000", 1),
            file("SKILL.MD", "100644", 1),
            file("large", "100644", 16 * 1024 * 1024),
        ] {
            assert!(selected(vec![file("SKILL.md", "100644", 30), node], &source()).is_err());
        }
        assert!(selected(vec![file("other.txt", "100644", 1)], &source()).is_err());
        assert!(selected(
            vec![
                file("SKILL.md", "100644", 30),
                file("Ä.txt", "100644", 1),
                file("ä.txt", "100644", 1)
            ],
            &source()
        )
        .is_err());
        let mut nodes = vec![file("SKILL.md", "100644", 1)];
        nodes.extend((0..2048).map(|i| file(&format!("file-{i}"), "100644", 1)));
        assert!(selected(nodes, &source()).is_err());
    }

    #[test]
    fn reads_frontmatter_names_independent_of_paths() {
        let (name,description)=metadata("---\nname: vercel-react-best-practices\ndescription: >-\n  React guidelines\n  for applications\n---\n# Body").unwrap();
        assert_eq!(name, "vercel-react-best-practices");
        assert_eq!(description, "React guidelines for applications");
    }
}

pub(super) async fn detail(http: &mut Http, source: GithubSource) -> Result<MarketDetail> {
    let source = resolve(http, source).await?;
    let nodes = selected(tree(http, &source).await?, &source)?;
    let content = manifest(http, &source).await?;
    let (name, description) = metadata(&content)?;
    let bytes = nodes.iter().map(|(_, n)| n.size.unwrap_or(0)).sum::<u64>() as u32;
    Ok(MarketDetail {
        entry: entry(source, name, description)?,
        choices: vec![],
        candidates: vec![],
        skill: Some(SkillPreview {
            content,
            files: nodes.into_iter().map(|(p, _)| p).collect(),
            bytes,
        }),
    })
}

pub(super) async fn prepare(
    http: &mut Http,
    source: GithubSource,
    discovery_id: &str,
) -> Result<PreparedInstall> {
    validate_source(&source)?;
    if source.reference.len() != 40 || !source.reference.bytes().all(|c| c.is_ascii_hexdigit()) {
        return Err("Preview a fixed GitHub commit before installing".into());
    }
    let nodes = selected(tree(http, &source).await?, &source)?;
    let mut files = Files::new();
    let mut total = 0usize;
    for (relative, node) in nodes {
        http.check()?;
        let value = if node.kind == "tree" {
            None
        } else {
            let bytes = http
                .bytes(raw(&source, &node.path)?, 16 * 1024 * 1024 - total)
                .await?;
            if bytes.starts_with(b"version https://git-lfs.github.com/spec/v1") {
                return Err(
                    "Git LFS assets are unsupported; import a complete local download instead"
                        .into(),
                );
            }
            total += bytes.len();
            Some(bytes)
        };
        files.insert(relative, value);
    }
    skills::validate(&files)?;
    let staging = tempfile::tempdir().map_err(|e| e.to_string())?;
    let path = staging.path().join("skill");
    skills::replace(&path, Some(&files))?;
    // Use the same filesystem validation as local imports before committing a catalog entry.
    let snapshot = skills::snapshot(&path)?.ok_or("Downloaded skill disappeared")?;
    if snapshot != files {
        return Err("Downloaded paths or content changed when written to disk".into());
    }
    let entry = entry(source, String::new(), String::new())?;
    Ok(PreparedInstall {
        origin: ResourceOrigin {
            id: entry.id,
            discovery_id: discovery_id.into(),
            url: entry.url,
            version: entry.version,
        },
        payload: Payload::Skill {
            source: path,
            files,
        },
        staging: Some(staging),
    })
}
