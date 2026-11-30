//! Tauri command handlers organized by domain.
//!
//! Each submodule contains related commands and their helper functions.
//! Import specific commands via their submodule (e.g., `commands::preferences::greet`).

pub mod control_center;
pub mod notifications;
pub mod plugin_center;
pub mod preferences;
pub mod providers;
pub mod quick_pane;
pub mod recovery;
pub mod statusline;
pub mod statusline_diagnostics;
