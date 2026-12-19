//! Adaptateurs système de CleanPeak. Windows est implémenté ; les autres systèmes renvoient
//! `PlatformError::Unsupported` ou des valeurs `None` explicites.
//!
//! Propriété des fichiers : `types.rs` et `lib.rs` → Claude principal ; les modules
//! d'implémentation → agent plateforme.

pub mod apps;
pub mod battery;
pub mod clamav;
pub mod cleanup;
pub mod closing;
pub mod defender;
pub mod explorer;
pub mod hardening;
pub mod hardware;
pub mod maintenance;
pub mod origin;
pub mod panels;
pub mod privacy;
pub mod recycle;
pub mod registry;
pub mod roots;
pub mod secrets;
pub mod security;
pub mod shortcuts;
pub mod startup;
pub mod store;
pub mod system;
pub mod types;
pub mod uninstall;
pub mod vpn;
pub mod watch;
pub mod winget;

pub use types::*;

pub fn capabilities() -> Capabilities {
    let win = cfg!(windows);
    Capabilities {
        os: std::env::consts::OS.into(),
        cleanup: win,
        apps: win,
        startup: win,
        security: win,
        panels: win,
    }
}
