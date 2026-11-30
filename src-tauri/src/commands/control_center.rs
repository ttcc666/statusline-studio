//! Control center IO stays behind typed commands and the shared config lock.
use crate::{
    commands::statusline::Cli,
    config_deployment::{Result, CONFIG_LOCK},
    control_center::{
        self as center, ControlDeploymentState, ControlPlan, ControlStatus, Locations, McpEditor,
        ResourceKind, SaveMcp,
    },
};
use center::marketplace::{
    self as market, GithubSource, MarketDetail, MarketDownloads, MarketInstall, MarketPage,
    MarketReference, MarketSearch,
};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

#[tauri::command]
#[specta::specta]
pub async fn read_market_sources(app: AppHandle) -> Result<Vec<GithubSource>> {
    work(app, None, |loc, _| market::sources(&loc)).await
}

#[tauri::command]
#[specta::specta]
pub async fn save_market_source(app: AppHandle, source: GithubSource, remove: bool) -> Result<()> {
    work(app, None, move |loc, _| {
        market::save_source(&loc, source, remove)
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn search_marketplace(request: MarketSearch) -> Result<MarketPage> {
    market::search(request).await
}

#[tauri::command]
#[specta::specta]
pub async fn read_market_detail(reference: MarketReference) -> Result<MarketDetail> {
    market::detail(reference).await
}

#[tauri::command]
#[specta::specta]
pub async fn check_control_skill_update(
    app: AppHandle,
    id: String,
    revision: u32,
) -> Result<Option<market::updates::SkillUpdate>> {
    let skill = work(app, None, move |loc, _| {
        market::updates::installed(&loc, &id, revision)
    })
    .await?;
    market::updates::check(skill).await
}

#[tauri::command]
#[specta::specta]
pub async fn update_control_skill(
    app: AppHandle,
    id: String,
    revision: u32,
    version: String,
    download_id: String,
) -> Result<()> {
    let state = app.state::<MarketDownloads>();
    let guard = state.begin(&download_id)?;
    let resource_id = id.clone();
    let skill = work(app.clone(), None, move |loc, _| {
        market::updates::installed(&loc, &resource_id, revision)
    })
    .await?;
    let prepared = market::updates::prepare(skill, version, guard.cancelled.clone()).await?;
    let cancelled = guard.cancelled.clone();
    work(app.clone(), None, move |loc, _| {
        market::updates::apply(&loc, &id, revision, prepared, &cancelled)
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn install_market_resource(
    app: AppHandle,
    request: MarketInstall,
    scope: Option<String>,
) -> Result<String> {
    let state = app.state::<MarketDownloads>();
    let guard = state.begin(&request.download_id)?;
    let prepared = market::prepare(&request, guard.cancelled.clone()).await?;
    let cancelled = guard.cancelled.clone();
    work(app.clone(), scope, move |loc, _| {
        market::install(&loc, request, prepared, &cancelled)
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn cancel_market_download(app: AppHandle, id: String) -> Result<()> {
    work(app, None, move |_, app| {
        app.state::<MarketDownloads>().cancel(&id)
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn inspect_control_clients() -> Result<Vec<center::discovery::ClientVersion>> {
    tauri::async_runtime::spawn_blocking(center::discovery::versions)
        .await
        .map_err(|e| e.to_string())
}

async fn work<T: Send + 'static>(
    app: AppHandle,
    scope: Option<String>,
    action: impl FnOnce(Locations, AppHandle) -> Result<T> + Send + 'static,
) -> Result<T> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = CONFIG_LOCK.lock().map_err(|e| e.to_string())?;
        let global = Locations::resolve(&app)?;
        action(center::projects::scoped(&global, scope.as_deref())?, app)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
#[specta::specta]
pub async fn read_control_center(app: AppHandle, scope: Option<String>) -> Result<ControlStatus> {
    work(app, scope, |loc, _| center::inspect(&loc)).await
}

#[tauri::command]
#[specta::specta]
pub async fn save_control_mcp(
    app: AppHandle,
    request: SaveMcp,
    scope: Option<String>,
) -> Result<String> {
    work(app, scope, move |loc, _| center::save_mcp(&loc, request)).await
}

#[tauri::command]
#[specta::specta]
pub async fn edit_control_mcp(app: AppHandle, id: String) -> Result<McpEditor> {
    work(app, None, move |loc, _| center::edit_mcp(&loc, &id)).await
}

#[tauri::command]
#[specta::specta]
pub async fn set_control_targets(
    app: AppHandle,
    id: String,
    revision: u32,
    targets: Vec<Cli>,
    scope: Option<String>,
) -> Result<()> {
    work(app, scope, move |loc, _| {
        center::set_targets(&loc, &id, revision, targets)
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn delete_control_resource(app: AppHandle, id: String, revision: u32) -> Result<()> {
    work(app, None, move |loc, _| center::delete(&loc, &id, revision)).await
}

#[tauri::command]
#[specta::specta]
pub async fn import_control_existing(
    app: AppHandle,
    cli: Cli,
    kind: ResourceKind,
    name: String,
    scope: Option<String>,
) -> Result<String> {
    work(app, scope, move |loc, _| {
        center::import_existing(&loc, cli, kind, &name)
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn import_control_skill(
    app: AppHandle,
    id: Option<String>,
    revision: Option<u32>,
    targets: Vec<Cli>,
    scope: Option<String>,
) -> Result<Option<String>> {
    let picker = app.clone();
    let selected =
        tauri::async_runtime::spawn_blocking(move || picker.dialog().file().blocking_pick_folder())
            .await
            .map_err(|e| e.to_string())?;
    let Some(selected) = selected else {
        return Ok(None);
    };
    let path = selected.into_path().map_err(|e| e.to_string())?;
    work(app, scope, move |loc, _| {
        center::import_skill(&loc, &path, id.as_deref(), revision, targets).map(Some)
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn plan_control_sync(app: AppHandle, scope: Option<String>) -> Result<ControlPlan> {
    work(app, scope, |loc, app| {
        center::preview(&loc, &app.state::<ControlDeploymentState>())
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn plan_control_restore(app: AppHandle, scope: Option<String>) -> Result<ControlPlan> {
    work(app, scope, |loc, app| {
        center::restore_preview(&loc, &app.state::<ControlDeploymentState>())
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn apply_control_plan(app: AppHandle, id: u32, scope: Option<String>) -> Result<()> {
    work(app, scope, move |loc, app| {
        center::apply(&loc, id, &app.state::<ControlDeploymentState>())
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn read_control_scopes(app: AppHandle) -> Result<center::ControlScopes> {
    work(app, None, |loc, _| center::projects::list(&loc)).await
}

#[tauri::command]
#[specta::specta]
pub async fn add_control_project(app: AppHandle) -> Result<Option<center::ControlProject>> {
    let picker = app.clone();
    let selected =
        tauri::async_runtime::spawn_blocking(move || picker.dialog().file().blocking_pick_folder())
            .await
            .map_err(|e| e.to_string())?;
    let Some(selected) = selected else {
        return Ok(None);
    };
    let path = selected.into_path().map_err(|e| e.to_string())?;
    work(app, None, move |loc, app| {
        if std::fs::canonicalize(&path).map_err(|e| e.to_string())?
            == std::fs::canonicalize(app.path().home_dir().map_err(|e| e.to_string())?)
                .map_err(|e| e.to_string())?
        {
            return Err("Select a project directory, not your home directory".into());
        }
        center::projects::register(&loc, &path).map(Some)
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn remove_control_project(app: AppHandle, id: String) -> Result<()> {
    work(app, None, move |loc, _| center::projects::remove(&loc, &id)).await
}
