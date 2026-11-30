//! Explicit updates of installed public skills; deployment remains a separate action.
use super::*;

#[derive(Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SkillUpdate {
    pub detail: MarketDetail,
    pub current_content: String,
    pub added: Vec<String>,
    pub removed: Vec<String>,
}

pub(crate) struct InstalledSkill {
    source: GithubSource,
    origin: ResourceOrigin,
    files: Files,
}

pub(crate) fn installed(loc: &Locations, id: &str, revision: u32) -> Result<InstalledSkill> {
    let resource = store::load(loc)?
        .resources
        .into_iter()
        .find(|item| item.id == id)
        .ok_or("Resource no longer exists")?;
    if resource.revision != revision {
        return Err("Resource changed; reload before updating".into());
    }
    let Payload::Skill { files, .. } = resource.payload else {
        return Err("Only skills support upstream updates".into());
    };
    let origin = resource
        .origin
        .ok_or("This skill has no upstream source; update from a folder")?;
    let identity = origin
        .id
        .strip_prefix("github:")
        .ok_or("Expected a GitHub skill source")?;
    let parts: Vec<_> = identity.splitn(3, '/').collect();
    if parts.len() != 3 {
        return Err("Invalid GitHub skill identity".into());
    }
    let source = GithubSource {
        repository: format!("{}/{}", parts[0], parts[1]),
        reference: "HEAD".into(),
        path: parts[2].into(),
    };
    validate_source(&source)?;
    Ok(InstalledSkill {
        source,
        origin,
        files,
    })
}

#[cfg(windows)]
pub(crate) async fn check(skill: InstalledSkill) -> Result<Option<SkillUpdate>> {
    let mut http = network::Http::new(Arc::new(AtomicBool::new(false)))?;
    check_with(&mut http, skill).await
}

#[cfg(windows)]
pub(super) async fn check_with(
    http: &mut network::Http,
    skill: InstalledSkill,
) -> Result<Option<SkillUpdate>> {
    // An explicit update check must not reuse a cached default-branch commit.
    http.fresh = true;
    let source = github::resolve(http, skill.source).await?;
    if source.reference == skill.origin.version {
        return Ok(None);
    }
    let detail = github::detail(http, source).await?;
    let preview = detail.skill.as_ref().expect("GitHub skill detail");
    let current = skill
        .files
        .get("SKILL.md")
        .and_then(Option::as_ref)
        .ok_or("Installed skill is missing SKILL.md")?;
    let current_content =
        String::from_utf8(current.clone()).map_err(|_| "Installed SKILL.md must use UTF-8")?;
    let added = preview
        .files
        .iter()
        .filter(|path| !skill.files.contains_key(*path))
        .cloned()
        .collect();
    let removed = skill
        .files
        .keys()
        .filter(|path| !preview.files.contains(path))
        .cloned()
        .collect();
    Ok(Some(SkillUpdate {
        detail,
        current_content,
        added,
        removed,
    }))
}

#[cfg(windows)]
pub(crate) async fn prepare(
    mut skill: InstalledSkill,
    version: String,
    cancelled: Arc<AtomicBool>,
) -> Result<PreparedInstall> {
    skill.source.reference = version;
    let mut http = network::Http::new(cancelled)?;
    github::prepare(&mut http, skill.source, &skill.origin.discovery_id).await
}

pub(crate) fn apply(
    loc: &Locations,
    id: &str,
    revision: u32,
    prepared: PreparedInstall,
    cancelled: &AtomicBool,
) -> Result<()> {
    let skill = installed(loc, id, revision)?;
    if prepared.origin.id != skill.origin.id || !matches!(prepared.payload, Payload::Skill { .. }) {
        return Err("The update does not match the installed skill source".into());
    }
    if cancelled.load(Ordering::SeqCst) {
        return Err("Download cancelled".into());
    }
    let mut catalog = store::load(loc)?;
    let index = catalog
        .resources
        .iter()
        .position(|resource| resource.id == id)
        .expect("installed resource checked under CONFIG_LOCK");
    let resource = &mut catalog.resources[index];
    resource.revision = resource
        .revision
        .checked_add(1)
        .ok_or("Resource revision limit reached")?;
    publish(loc, &mut catalog, index, prepared, cancelled)
}

#[cfg(not(windows))]
pub(crate) async fn check(_: InstalledSkill) -> Result<Option<SkillUpdate>> {
    Err("Marketplace currently supports Windows only".into())
}

#[cfg(not(windows))]
pub(crate) async fn prepare(
    _: InstalledSkill,
    _: String,
    _: Arc<AtomicBool>,
) -> Result<PreparedInstall> {
    Err("Marketplace currently supports Windows only".into())
}
