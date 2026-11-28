//! Provider commands keep filesystem and credentials behind the Rust boundary.
#[cfg(windows)]
use crate::providers::models;
use crate::providers::models::{ListProviderModels, ModelDiscoveryError, ProviderModel};
use crate::{
    commands::statusline::Cli,
    config_deployment::{Result, CONFIG_LOCK},
    providers::{
        self, Locations, ProviderDeploymentState, ProviderPlan, ProviderStatus, ProviderSummary,
        SaveProvider, SwitchProvider,
    },
};
use tauri::{AppHandle, Manager};

#[tauri::command]
#[specta::specta]
pub async fn list_provider_models(
    app: AppHandle,
    request: ListProviderModels,
) -> std::result::Result<Vec<ProviderModel>, ModelDiscoveryError> {
    #[cfg(windows)]
    {
        let prepared = tauri::async_runtime::spawn_blocking(move || {
            let _guard = CONFIG_LOCK
                .lock()
                .map_err(|_| ModelDiscoveryError::Storage)?;
            let loc =
                Locations::resolve(&app, request.cli).map_err(|_| ModelDiscoveryError::Storage)?;
            models::prepare(&loc, request)
        })
        .await
        .map_err(|_| ModelDiscoveryError::Storage)??;
        models::fetch(prepared).await
    }
    #[cfg(not(windows))]
    {
        let _ = (app, request);
        Err(ModelDiscoveryError::UnsupportedPlatform)
    }
}

#[tauri::command]
#[specta::specta]
pub async fn read_providers(app: AppHandle, cli: Cli) -> Result<ProviderStatus> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = CONFIG_LOCK.lock().map_err(|e| e.to_string())?;
        providers::inspect(&Locations::resolve(&app, cli)?)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
#[specta::specta]
pub async fn save_provider(app: AppHandle, request: SaveProvider) -> Result<ProviderSummary> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = CONFIG_LOCK.lock().map_err(|e| e.to_string())?;
        providers::save(&Locations::resolve(&app, request.cli)?, request)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
#[specta::specta]
pub async fn duplicate_provider(
    app: AppHandle,
    cli: Cli,
    id: String,
    name: String,
) -> Result<ProviderSummary> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = CONFIG_LOCK.lock().map_err(|e| e.to_string())?;
        providers::duplicate(&Locations::resolve(&app, cli)?, &id, name)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
#[specta::specta]
pub async fn delete_provider(app: AppHandle, cli: Cli, id: String, revision: u32) -> Result<()> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = CONFIG_LOCK.lock().map_err(|e| e.to_string())?;
        providers::delete(&Locations::resolve(&app, cli)?, &id, revision)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
#[specta::specta]
pub async fn plan_provider(app: AppHandle, request: SwitchProvider) -> Result<ProviderPlan> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = CONFIG_LOCK.lock().map_err(|e| e.to_string())?;
        providers::preview(
            &Locations::resolve(&app, request.cli)?,
            request,
            &app.state::<ProviderDeploymentState>(),
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
#[specta::specta]
pub async fn plan_provider_restore(app: AppHandle, cli: Cli) -> Result<ProviderPlan> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = CONFIG_LOCK.lock().map_err(|e| e.to_string())?;
        providers::restore_preview(
            &Locations::resolve(&app, cli)?,
            &app.state::<ProviderDeploymentState>(),
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
#[specta::specta]
pub async fn apply_provider(app: AppHandle, cli: Cli, id: u32) -> Result<()> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = CONFIG_LOCK.lock().map_err(|e| e.to_string())?;
        providers::apply(
            &Locations::resolve(&app, cli)?,
            id,
            &app.state::<ProviderDeploymentState>(),
        )
    })
    .await
    .map_err(|e| e.to_string())?
}
