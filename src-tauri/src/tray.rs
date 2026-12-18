//! Menu près de l'horloge (démonstration, 18 min 34 s), facultatif et désactivé par défaut. Une petite
//! fenêtre (`menu`) montre l'état du PC ; fermer la fenêtre principale la range alors dans ce menu.
//! La fenêtre n'existe que si le menu est activé : cachée, elle empêcherait l'application de se fermer.

use crate::{err, AppState, Res};
use tauri::{AppHandle, Emitter, Manager, State};

#[cfg(not(target_os = "linux"))]
#[path = "tray/desktop.rs"]
mod imp;
#[cfg(target_os = "linux")]
#[path = "tray/absent.rs"]
mod imp;

pub use imp::{enabled, start};
use imp::{hide_menu, stop};

/// Écrans que le menu peut ouvrir (routes de l'interface) ; jamais une chaîne libre.
const ROUTES: [&str; 10] = [
    "home",
    "cleanup",
    "security",
    "startup",
    "apps",
    "storage",
    "spacelens",
    "monitor",
    "recovery",
    "settings",
];

fn io(e: impl std::fmt::Display) -> cleanpeak_core::model::IpcError {
    err("io", format!("menu près de l'horloge : {e}"))
}

pub fn show_main(app: &AppHandle) {
    let Some(w) = app.get_webview_window("main") else {
        return;
    };
    for r in [w.show(), w.unminimize(), w.set_focus()] {
        if let Err(e) = r {
            eprintln!("cleanpeak: fenêtre principale : {e}");
        }
    }
}

/// Jamais au milieu d'un nettoyage ou d'une restauration : le moteur refuse d'être gelé s'il travaille.
#[cfg(not(target_os = "linux"))]
fn quit(app: &AppHandle) -> Res<()> {
    let state = app.state::<AppState>();
    if let Ok(engine) = state.0.engine() {
        engine.freeze().map_err(|_| {
            err(
                "busy",
                "une opération est en cours : réessayez quand elle sera finie",
            )
        })?;
    }
    app.exit(0);
    Ok(())
}

// Asynchrones : sous Windows, créer une fenêtre depuis une commande synchrone bloque l'application.

#[tauri::command]
pub async fn tray_set(app: AppHandle, state: State<'_, AppState>, enabled: bool) -> Res<()> {
    let _guard = state
        .0
        .tray_change
        .try_lock()
        .map_err(|_| err("busy", "modification du menu en cours"))?;
    let was_enabled = imp::enabled(&app);
    if enabled {
        start(&app)?;
    }
    if let Err(e) = state.0.update_prefs(|p| {
        p.tray = enabled;
        Ok(())
    }) {
        if enabled && !was_enabled {
            stop(&app);
        }
        return Err(e);
    }
    if !enabled {
        stop(&app);
    }
    Ok(())
}

#[tauri::command]
pub async fn menu_open(app: AppHandle, route: String) -> Res<()> {
    let route = ROUTES
        .iter()
        .find(|r| **r == route)
        .ok_or_else(|| err("invalid", "écran inconnu"))?;
    hide_menu(&app);
    show_main(&app);
    app.emit_to("main", "navigate", route).map_err(io)
}
