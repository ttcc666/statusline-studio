use super::*;
use crate::{
    config_deployment::{atomic_write, io_at, read_file},
    protected_storage,
};
use std::{fs, path::Path};

pub(super) fn encode(value: &impl Serialize) -> Result<Vec<u8>> {
    let bytes = serde_json::to_vec(value).map_err(|_| "Cannot serialize control center data")?;
    if bytes.len() > 128 * 1024 * 1024 {
        return Err("Control center data exceeds 128 MiB".into());
    }
    protected_storage::protect(&bytes)
}

pub(super) fn read<T: serde::de::DeserializeOwned>(path: &Path) -> Result<Option<T>> {
    skills::safe_path(path)?;
    read_file(path)?
        .map(|bytes| {
            serde_json::from_slice(&protected_storage::unprotect(&bytes)?)
                .map_err(|_| format!("Invalid control center data: {}", path.display()))
        })
        .transpose()
}

pub(super) fn load(loc: &Locations) -> Result<Catalog> {
    let catalog = read::<Catalog>(&loc.data.join("catalog.bin"))?.unwrap_or(Catalog {
        version: 1,
        next_id: 1,
        resources: vec![],
        projects: vec![],
        next_project_id: 1,
    });
    if !matches!(catalog.version, 1 | 2) {
        return Err("Unsupported control center catalog version".into());
    }
    Ok(catalog)
}

pub(super) fn persist(loc: &Locations, catalog: &Catalog) -> Result<()> {
    let previous = load(loc)?;
    if !projects::recovery_scopes(loc, &previous)?.is_empty() {
        return Err("Recover the interrupted deployment before editing resources".into());
    }
    skills::safe_path(&loc.data)?;
    let mut catalog = catalog.clone();
    catalog.version = 2;
    let bytes = encode(&catalog)?;
    let path = loc.data.join("catalog.bin");
    let backup = loc.data.join("catalog-v1.bin");
    if previous.version == 1 && !backup.try_exists().map_err(|e| e.to_string())? {
        if let Some(original) = read_file(&path)? {
            atomic_write(&backup, &original)?;
        }
    }
    atomic_write(&path, &bytes)
}

pub(super) fn validate_targets(targets: &[Cli]) -> Result<()> {
    if targets.len() > 3
        || targets
            .iter()
            .enumerate()
            .any(|(i, t)| targets[..i].contains(t))
    {
        return Err("Duplicate target client".into());
    }
    Ok(())
}

fn resource_mut<'a>(catalog: &'a mut Catalog, id: &str, revision: u32) -> Result<&'a mut Resource> {
    let resource = catalog
        .resources
        .iter_mut()
        .find(|r| r.id == id)
        .ok_or("Resource no longer exists")?;
    if resource.revision != revision {
        return Err("Resource changed; reload before saving".into());
    }
    Ok(resource)
}

pub(super) fn add(
    catalog: &mut Catalog,
    name: String,
    targets: Vec<Cli>,
    payload: Payload,
) -> Result<String> {
    skills::valid_name(&name)?;
    let kind = match payload {
        Payload::Mcp { .. } => ResourceKind::Mcp,
        Payload::Skill { .. } => ResourceKind::Skill,
    };
    if catalog
        .resources
        .iter()
        .any(|r| r.kind() == kind && r.name.eq_ignore_ascii_case(&name))
    {
        return Err("A resource with this name already exists in the library".into());
    }
    if catalog.resources.len() >= 256 {
        return Err("Resource library is limited to 256 entries".into());
    }
    let id = format!("resource_{}", catalog.next_id);
    catalog.next_id = catalog
        .next_id
        .checked_add(1)
        .ok_or("Resource ID limit reached")?;
    catalog.resources.push(Resource {
        id: id.clone(),
        name,
        revision: 1,
        targets,
        project_targets: BTreeMap::new(),
        payload,
        origin: None,
    });
    Ok(id)
}

pub(crate) fn save_mcp(loc: &Locations, request: SaveMcp) -> Result<String> {
    mcp::validate_name(&request.name, &request.targets)?;
    if request.name.eq_ignore_ascii_case("statusline_studio") {
        return Err("statusline_studio is managed by the statusline workspace".into());
    }
    validate_targets(&request.targets)?;
    let mut catalog = load(loc)?;
    let id = if let Some(id) = request.id {
        let resource = resource_mut(
            &mut catalog,
            &id,
            request.revision.ok_or("Missing resource revision")?,
        )?;
        if resource.name != request.name {
            return Err("Resource identifier cannot be renamed; create a new entry".into());
        }
        let Payload::Mcp { data } = &mut resource.payload else {
            return Err("Expected an MCP resource".into());
        };
        if data.config.transport != request.config.transport && !data.native.is_empty() {
            return Err("Imported transport cannot change; create a new MCP entry".into());
        }
        data.config = request.config;
        if let Some(env) = request.env {
            data.env = env;
        }
        if let Some(headers) = request.headers {
            data.headers = headers;
        }
        mcp::validate(data)?;
        resource.set_targets_for(loc, request.targets);
        resource.revision = resource
            .revision
            .checked_add(1)
            .ok_or("Resource revision limit reached")?;
        id
    } else {
        let data = McpData {
            config: request.config,
            env: request.env.unwrap_or_default(),
            headers: request.headers.unwrap_or_default(),
            native: BTreeMap::new(),
        };
        mcp::validate(&data)?;
        let id = add(&mut catalog, request.name, vec![], Payload::Mcp { data })?;
        catalog
            .resources
            .last_mut()
            .expect("new resource")
            .set_targets_for(loc, request.targets);
        id
    };
    persist(loc, &catalog)?;
    Ok(id)
}

pub(crate) fn edit_mcp(loc: &Locations, id: &str) -> Result<McpEditor> {
    let catalog = load(loc)?;
    let resource = catalog
        .resources
        .iter()
        .find(|r| r.id == id)
        .ok_or("Resource no longer exists")?;
    let Payload::Mcp { data } = &resource.payload else {
        return Err("Expected an MCP resource".into());
    };
    Ok(McpEditor {
        config: data.config.clone(),
        env_names: data.env.keys().cloned().collect(),
        header_names: data.headers.keys().cloned().collect(),
    })
}

pub(crate) fn set_targets(
    loc: &Locations,
    id: &str,
    revision: u32,
    targets: Vec<Cli>,
) -> Result<()> {
    let mut catalog = load(loc)?;
    let resource = resource_mut(&mut catalog, id, revision)?;
    loc.validate_targets(resource.kind(), &targets)?;
    if resource.kind() == ResourceKind::Mcp {
        mcp::validate_name(&resource.name, &targets)?;
    }
    resource.set_targets_for(loc, targets);
    resource.revision = resource
        .revision
        .checked_add(1)
        .ok_or("Resource revision limit reached")?;
    persist(loc, &catalog)
}

pub(crate) fn delete(loc: &Locations, id: &str, revision: u32) -> Result<()> {
    let mut catalog = load(loc)?;
    let resource = resource_mut(&mut catalog, id, revision)?;
    if !resource.targets.is_empty() || resource.project_targets.values().any(|t| !t.is_empty()) {
        return Err("Unselect all clients in every scope before deleting this resource".into());
    }
    for scope in projects::all(loc, &catalog) {
        if deployment::state(&scope)?
            .bindings
            .iter()
            .any(|b| b.resource_id == id)
        {
            return Err(
                "Unselect all clients and synchronize every scope before deleting this resource"
                    .into(),
            );
        }
    }
    catalog.resources.retain(|r| r.id != id);
    persist(loc, &catalog)
}

pub(crate) fn import_skill(
    loc: &Locations,
    path: &Path,
    id: Option<&str>,
    revision: Option<u32>,
    targets: Vec<Cli>,
) -> Result<String> {
    loc.validate_targets(ResourceKind::Skill, &targets)?;
    let files = skills::snapshot(path)?.ok_or("Skill folder does not exist")?;
    skills::validate(&files)?;
    let mut catalog = load(loc)?;
    let name = path
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or("Skill folder has no valid name")?
        .to_string();
    let result = if let Some(id) = id {
        let resource = resource_mut(
            &mut catalog,
            id,
            revision.ok_or("Missing resource revision")?,
        )?;
        if resource.kind() != ResourceKind::Skill {
            return Err("Expected a skill resource".into());
        }
        if let Payload::Skill {
            files: previous, ..
        } = &resource.payload
        {
            if previous != &files {
                resource.origin = None;
            }
        }
        resource.payload = Payload::Skill {
            source: path.to_path_buf(),
            files,
        };
        resource.set_targets_for(loc, targets);
        resource.revision = resource
            .revision
            .checked_add(1)
            .ok_or("Resource revision limit reached")?;
        id.to_string()
    } else if let Some(resource) = catalog
        .resources
        .iter_mut()
        .find(|r| r.kind() == ResourceKind::Skill && r.name.eq_ignore_ascii_case(&name))
    {
        let Payload::Skill {
            files: previous, ..
        } = &resource.payload
        else {
            unreachable!()
        };
        if previous != &files {
            return Err("A skill with this name has different contents in the library; rename the folder before importing".into());
        }
        let mut selected = resource.targets_for(loc).to_vec();
        for cli in targets {
            if !selected.contains(&cli) {
                selected.push(cli);
            }
        }
        resource.set_targets_for(loc, selected);
        resource.revision = resource
            .revision
            .checked_add(1)
            .ok_or("Resource revision limit reached")?;
        resource.id.clone()
    } else {
        let result = add(
            &mut catalog,
            name,
            vec![],
            Payload::Skill {
                source: path.to_path_buf(),
                files,
            },
        )?;
        catalog
            .resources
            .last_mut()
            .expect("new skill")
            .set_targets_for(loc, targets);
        result
    };
    persist(loc, &catalog)?;
    Ok(result)
}

pub(crate) fn import_existing(
    loc: &Locations,
    cli: Cli,
    kind: ResourceKind,
    name: &str,
) -> Result<String> {
    if kind == ResourceKind::Mcp {
        mcp::validate_name(name, &[cli])?;
    } else {
        skills::valid_name(name)?;
    }
    let target = loc.target(cli);
    if kind == ResourceKind::Skill {
        let targets = if loc.project.is_some() && matches!(cli, Cli::Agy | Cli::Codex) {
            vec![Cli::Agy, Cli::Codex]
        } else {
            vec![cli]
        };
        return import_skill(loc, &target.skills.join(name), None, None, targets);
    }
    if name.eq_ignore_ascii_case("statusline_studio") {
        return Err("Statusline MCP is managed by the statusline workspace".into());
    }
    skills::safe_path(&target.mcp)?;
    let doc = mcp::Document::parse(cli, read_file(&target.mcp)?.as_deref())?;
    let entries = doc.entries()?;
    let data = mcp::import(cli, entries.get(name).ok_or("MCP entry no longer exists")?)?;
    let mut catalog = load(loc)?;
    if let Some(resource) = catalog
        .resources
        .iter_mut()
        .find(|r| r.kind() == ResourceKind::Mcp && r.name.eq_ignore_ascii_case(name))
    {
        let Payload::Mcp { data: previous } = &resource.payload else {
            unreachable!()
        };
        if mcp::native(previous, cli)? != mcp::native(&data, cli)? {
            return Err("An MCP with this name has different configuration in the library; create a separate resource".into());
        }
        let mut targets = resource.targets_for(loc).to_vec();
        if !targets.contains(&cli) {
            targets.push(cli);
        }
        resource.set_targets_for(loc, targets);
        resource.revision = resource
            .revision
            .checked_add(1)
            .ok_or("Resource revision limit reached")?;
        let id = resource.id.clone();
        persist(loc, &catalog)?;
        return Ok(id);
    }
    let id = add(
        &mut catalog,
        name.to_string(),
        vec![],
        Payload::Mcp { data },
    )?;
    catalog
        .resources
        .last_mut()
        .expect("new MCP")
        .set_targets_for(loc, vec![cli]);
    persist(loc, &catalog)?;
    Ok(id)
}

pub(crate) fn inspect(loc: &Locations) -> Result<ControlStatus> {
    let catalog = load(loc)?;
    let state = deployment::state(loc)?;
    let mut existing = vec![];
    let mut targets = vec![];
    for target in &loc.targets {
        let mcp_discovered = (|| -> Result<()> {
            skills::safe_path(&target.mcp)?;
            let entries =
                mcp::Document::parse(target.cli, read_file(&target.mcp)?.as_deref())?.entries()?;
            for (name, value) in entries {
                let managed = state.bindings.iter().any(|b| {
                    b.cli == target.cli && b.name == name && b.kind() == ResourceKind::Mcp
                });
                let problem = if name.eq_ignore_ascii_case("statusline_studio") {
                    Some("Managed by Statusline Studio statusline".into())
                } else {
                    mcp::validate_name(&name, &[target.cli])
                        .and_then(|()| mcp::import(target.cli, &value))
                        .err()
                };
                existing.push(ExistingResource {
                    cli: target.cli,
                    name,
                    kind: ResourceKind::Mcp,
                    path: target.mcp.display().to_string(),
                    managed,
                    problem,
                });
            }
            Ok(())
        })();
        let skills_discovered = (|| -> Result<()> {
            skills::safe_path(&target.skills)?;
            if target.skills.try_exists().map_err(|e| e.to_string())? {
                for entry in io_at(&target.skills, fs::read_dir(&target.skills))? {
                    let entry = io_at(&target.skills, entry)?;
                    let path = entry.path();
                    if !path.join("SKILL.md").is_file() {
                        continue;
                    }
                    let name = entry.file_name().to_string_lossy().to_string();
                    let managed = state.bindings.iter().any(|b| {
                        b.cli == target.cli && b.name == name && b.kind() == ResourceKind::Skill
                    });
                    let problem = skills::safe_path(&path)
                        .and_then(|()| skills::valid_name(&name))
                        .err();
                    existing.push(ExistingResource {
                        cli: target.cli,
                        name,
                        kind: ResourceKind::Skill,
                        path: path.display().to_string(),
                        managed,
                        problem,
                    });
                }
            }
            Ok(())
        })();
        let errors: Vec<_> = [("MCP", mcp_discovered), ("Skills", skills_discovered)]
            .into_iter()
            .filter_map(|(kind, result)| result.err().map(|error| format!("{kind}: {error}")))
            .collect();
        targets.push(TargetStatus {
            cli: target.cli,
            mcp_path: target.mcp.display().to_string(),
            skills_path: target.skills.display().to_string(),
            error: (!errors.is_empty()).then(|| errors.join("\n")),
        });
    }
    existing.sort_by(|a, b| a.name.cmp(&b.name));
    let resources = catalog
        .resources
        .iter()
        .map(|resource| -> Result<ResourceSummary> {
            let statuses = CLIS
                .iter()
                .map(|&cli| -> Result<ResourceTargetStatus> {
                    let binding = state
                        .bindings
                        .iter()
                        .find(|b| b.resource_id == resource.id && b.cli == cli);
                    let wanted = resource.targets_for(loc).contains(&cli);
                    let matches = match binding
                        .map(|b| deployment::matches_binding(loc, b))
                        .transpose()
                    {
                        Ok(matches) => matches,
                        Err(error) => {
                            targets
                                .iter_mut()
                                .find(|target| target.cli == cli)
                                .expect("three target statuses")
                                .error
                                .get_or_insert(error);
                            Some(false)
                        }
                    };
                    let status = match binding {
                        Some(_) if matches == Some(false) => "conflict",
                        Some(_) if !wanted => "remove_pending",
                        Some(binding) => match deployment::matches_resource(binding, resource) {
                            Ok(true) => "deployed",
                            Ok(false) => "update_pending",
                            Err(error) => {
                                targets
                                    .iter_mut()
                                    .find(|target| target.cli == cli)
                                    .expect("three target statuses")
                                    .error
                                    .get_or_insert(error);
                                "conflict"
                            }
                        },
                        None if wanted => "pending",
                        None => "inactive",
                    };
                    Ok(ResourceTargetStatus {
                        cli,
                        state: status.into(),
                    })
                })
                .collect::<Result<_>>()?;
            let (source, files) = match &resource.payload {
                Payload::Skill { source, files } => (
                    Some(source.display().to_string()),
                    files.values().filter(|v| v.is_some()).count() as u32,
                ),
                Payload::Mcp { .. } => (None, 0),
            };
            let oauth = matches!(&resource.payload,Payload::Mcp { data } if data.config.oauth);
            Ok(ResourceSummary {
                id: resource.id.clone(),
                name: resource.name.clone(),
                kind: resource.kind(),
                revision: resource.revision,
                targets: resource.targets_for(loc).to_vec(),
                source,
                origin: resource.origin.clone(),
                files,
                oauth,
                statuses,
            })
        })
        .collect::<Result<_>>()?;
    Ok(ControlStatus {
        resources,
        existing,
        targets,
        can_restore: state.last_backup.is_some(),
        recovery_pending: loc
            .state_dir()
            .join("pending.bin")
            .try_exists()
            .map_err(|e| e.to_string())?,
    })
}
