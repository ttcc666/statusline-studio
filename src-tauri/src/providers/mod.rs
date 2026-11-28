//! Saved provider profiles, CLI configuration adapters and transactional activation.
mod adapters;
mod deployment;
pub(crate) mod models;
mod shell;
mod store;

pub(crate) use deployment::{apply, inspect, preview, restore_preview, ProviderDeploymentState};
pub(crate) use deployment::{ProviderPlan, ProviderStatus, SwitchProvider};
pub(crate) use store::{delete, duplicate, save, ProviderSummary, SaveProvider};

use crate::{commands::statusline::Cli, config_deployment::Result};
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

pub(crate) struct Locations {
    pub cli: Cli,
    pub home: PathBuf,
    pub config: PathBuf,
    pub data: PathBuf,
}

impl Locations {
    pub fn resolve(app: &AppHandle, cli: Cli) -> Result<Self> {
        if !cfg!(windows) {
            return Err("Provider configuration is supported on Windows only".into());
        }
        let home = app.path().home_dir().map_err(|e| e.to_string())?;
        let config = cli.config(&home);
        if !config.is_absolute() {
            return Err("CLI configuration directory must be absolute".into());
        }
        let base = app
            .path()
            .app_local_data_dir()
            .map_err(|e| e.to_string())?
            .join("providers")
            .join(cli.key());
        let data = crate::config_deployment::target_directory(&base, &config);
        Ok(Self {
            cli,
            home,
            config,
            data,
        })
    }
}
