//! Plugin CLI commands deliberately run outside the file deployment CONFIG_LOCK.
use crate::{
    commands::statusline::Cli,
    plugin_center::{PluginInventory, PluginManager, PluginOutcome, PluginPlan, PluginRequest},
};
use tauri::{AppHandle, Manager};

#[tauri::command]
#[specta::specta]
pub async fn read_plugin_center(
    app: AppHandle,
    cli: Cli,
    operation_id: String,
) -> Result<PluginInventory, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<PluginManager>().inspect(cli, &operation_id)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
#[specta::specta]
pub async fn preview_plugin_action(
    app: AppHandle,
    request: PluginRequest,
) -> Result<PluginPlan, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<PluginManager>().preview(request))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
#[specta::specta]
pub async fn apply_plugin_action(
    app: AppHandle,
    id: u32,
    operation_id: String,
) -> Result<PluginOutcome, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<PluginManager>().apply(id, &operation_id)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
#[specta::specta]
pub async fn cancel_plugin_operation(app: AppHandle, operation_id: String) -> Result<(), String> {
    app.state::<PluginManager>().cancel(&operation_id)
}
