//! Registered project identities and scope-specific paths. No client files are written here.
use super::*;
use std::{fs, path::Path};

fn path_key(path: &Path) -> PathBuf {
    PathBuf::from(display_path(path).to_string_lossy().to_lowercase())
}

fn display_path(path: &Path) -> PathBuf {
    let text = path.to_string_lossy();
    if let Some(unc) = text.strip_prefix(r"\\?\UNC\") {
        PathBuf::from(format!(r"\\{unc}"))
    } else {
        PathBuf::from(text.strip_prefix(r"\\?\").unwrap_or(&text))
    }
}

fn project_locations(global: &Locations, project: &ControlProject) -> Locations {
    let root = &project.path;
    Locations {
        data: global.data.clone(),
        project: Some(project.clone()),
        targets: vec![
            Target {
                cli: Cli::Agy,
                mcp: root.join(".agents/mcp_config.json"),
                skills: root.join(".agents/skills"),
            },
            Target {
                cli: Cli::Claude,
                mcp: root.join(".mcp.json"),
                skills: root.join(".claude/skills"),
            },
            Target {
                cli: Cli::Codex,
                mcp: root.join(".codex/config.toml"),
                skills: root.join(".agents/skills"),
            },
        ],
    }
}

pub(crate) fn scoped(global: &Locations, id: Option<&str>) -> Result<Locations> {
    let catalog = store::load(global)?;
    let Some(id) = id else {
        validate_paths(global, global, &catalog)?;
        return Ok(global.clone());
    };
    let project = catalog
        .projects
        .iter()
        .find(|p| p.id == id)
        .ok_or("Project no longer registered")?;
    skills::safe_path(&project.path)?;
    if !project.path.is_dir() {
        return Err(format!(
            "Project directory is missing: {}",
            project.path.display()
        ));
    }
    let loc = project_locations(global, project);
    validate_paths(global, &loc, &catalog)?;
    Ok(loc)
}

fn validate_paths(global: &Locations, proposed: &Locations, catalog: &Catalog) -> Result<()> {
    proposed.validate_layout()?;
    for other in std::iter::once(global.clone())
        .filter(|_| proposed.project.is_some())
        .chain(
            catalog
                .projects
                .iter()
                .filter(|p| {
                    proposed
                        .project
                        .as_ref()
                        .is_none_or(|current| p.id != current.id)
                })
                .map(|p| project_locations(global, p)),
        )
    {
        for a in proposed.targets.iter().flat_map(|t| [&t.mcp, &t.skills]) {
            for b in other.targets.iter().flat_map(|t| [&t.mcp, &t.skills]) {
                let (a, b) = (path_key(a), path_key(b));
                if a.starts_with(&b) || b.starts_with(&a) {
                    return Err("Project configuration paths overlap an existing scope".into());
                }
            }
        }
    }
    Ok(())
}

pub(super) fn all(global: &Locations, catalog: &Catalog) -> Vec<Locations> {
    let mut loc = global.clone();
    loc.project = None;
    // Only state_dir is used for the global entry when called from a project scope.
    std::iter::once(loc)
        .chain(
            catalog
                .projects
                .iter()
                .map(|p| project_locations(global, p)),
        )
        .collect()
}

pub(super) fn recovery_scopes(loc: &Locations, catalog: &Catalog) -> Result<Vec<Option<String>>> {
    let mut pending = vec![];
    for scope in all(loc, catalog) {
        let path = scope.state_dir().join("pending.bin");
        skills::safe_path(&path)?;
        if path.try_exists().map_err(|e| e.to_string())? {
            pending.push(scope.project.map(|p| p.id));
        }
    }
    Ok(pending)
}

pub(crate) fn list(loc: &Locations) -> Result<ControlScopes> {
    let catalog = store::load(loc)?;
    Ok(ControlScopes {
        recovery_scopes: recovery_scopes(loc, &catalog)?,
        projects: catalog.projects,
    })
}

pub(crate) fn register(global: &Locations, path: &Path) -> Result<ControlProject> {
    skills::safe_path(path)?;
    if !path.is_dir() {
        return Err("Choose an existing project directory".into());
    }
    let canonical = fs::canonicalize(path).map_err(|e| e.to_string())?;
    let path = display_path(&canonical);
    let key = path_key(&path);
    let mut catalog = store::load(global)?;
    if let Some(project) = catalog.projects.iter().find(|p| path_key(&p.path) == key) {
        return Ok(project.clone());
    }
    if catalog.projects.len() >= 128 {
        return Err("Project limit reached (128)".into());
    }
    // Codex's global skills path is always under the user's home, independently of CODEX_HOME.
    let home = path_key(
        global
            .target(Cli::Codex)
            .skills
            .parent()
            .and_then(Path::parent)
            .expect("global skill root"),
    );
    for protected in
        std::iter::once(global.data.as_path()).chain(global.targets.iter().flat_map(|t| {
            [
                t.mcp.parent().expect("config parent"),
                t.skills.parent().expect("skills parent"),
            ]
        }))
    {
        let protected = path_key(protected);
        if key == protected || (protected != home && key.starts_with(&protected)) {
            return Err("Choose a project outside application data and global client configuration directories".into());
        }
    }
    let project = ControlProject {
        id: format!("project_{}", catalog.next_project_id),
        name: path
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or("Project directory has no valid name")?
            .into(),
        path,
    };
    let proposed = project_locations(global, &project);
    validate_paths(global, &proposed, &catalog)?;
    catalog.next_project_id = catalog
        .next_project_id
        .checked_add(1)
        .ok_or("Project ID limit reached")?;
    catalog.projects.push(project.clone());
    store::persist(global, &catalog)?;
    Ok(project)
}

#[cfg(all(test, windows))]
#[path = "project_tests.rs"]
mod tests;

pub(crate) fn remove(global: &Locations, id: &str) -> Result<()> {
    let mut catalog = store::load(global)?;
    let project = catalog
        .projects
        .iter()
        .find(|p| p.id == id)
        .ok_or("Project no longer registered")?;
    if catalog
        .resources
        .iter()
        .any(|r| r.project_targets.get(id).is_some_and(|t| !t.is_empty()))
        || !deployment::state(&project_locations(global, project))?
            .bindings
            .is_empty()
    {
        return Err(
            "Unselect project resources and synchronize before removing the project".into(),
        );
    }
    // Check before removing the registry entry so its recovery journal cannot be hidden.
    if !recovery_scopes(global, &catalog)?.is_empty() {
        return Err("Recover interrupted deployments before removing projects".into());
    }
    catalog.projects.retain(|p| p.id != id);
    store::persist(global, &catalog)
}
