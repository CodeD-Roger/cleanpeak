//! Icône et petite fenêtre (Windows, macOS).

use super::{io, quit, show_main};
use crate::Res;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};

const ID: &str = "cleanpeak";
const MENU: &str = "menu";
const SIZE: (f64, f64) = (348.0, 530.0);
/// Dernière disparition du menu (ms) : cliquer l'icône pour le fermer lui retire d'abord le focus, et
/// ce même clic ne doit pas le rouvrir.
static HIDDEN_AT: AtomicU64 = AtomicU64::new(0);

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

pub fn enabled(app: &AppHandle) -> bool {
    app.tray_by_id(ID).is_some()
}

pub fn hide_menu(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(MENU) {
        HIDDEN_AT.store(now_ms(), Ordering::SeqCst);
        if let Err(e) = w.hide() {
            eprintln!("cleanpeak: menu non masqué : {e}");
        }
    }
}

/// Au-dessus de l'icône (barre des tâches en bas) ou dessous, sans sortir de l'écran.
fn toggle(app: &AppHandle, at: PhysicalPosition<f64>) -> tauri::Result<()> {
    let Some(w) = app.get_webview_window(MENU) else {
        return Ok(());
    };
    if w.is_visible()? {
        hide_menu(app);
        return Ok(());
    }
    if now_ms().saturating_sub(HIDDEN_AT.load(Ordering::SeqCst)) < 300 {
        return Ok(());
    }
    let size = w.outer_size()?;
    let (sw, sh) = (f64::from(size.width), f64::from(size.height));
    let (mut x, mut y) = (at.x - sw / 2.0, at.y - sh - 24.0);
    if let Some(m) = app.monitor_from_point(at.x, at.y)? {
        let area = m.work_area();
        let (left, top) = (f64::from(area.position.x), f64::from(area.position.y));
        let (right, bottom) = (
            left + f64::from(area.size.width),
            top + f64::from(area.size.height),
        );
        if at.y < (top + bottom) / 2.0 {
            y = at.y + 24.0;
        }
        x = x.min(right - sw - 8.0).max(left + 8.0);
        y = y.min(bottom - sh - 8.0).max(top + 8.0);
    }
    w.set_position(PhysicalPosition::new(x, y))?;
    w.show()?;
    w.set_focus()?;
    app.emit_to(MENU, "menu-shown", ())
}

fn create(app: &AppHandle, icon: Image<'static>) -> tauri::Result<()> {
    if app.get_webview_window(MENU).is_none() {
        let w = WebviewWindowBuilder::new(app, MENU, WebviewUrl::App("index.html".into()))
            .title("CleanMyMac")
            .inner_size(SIZE.0, SIZE.1)
            .resizable(false)
            .maximizable(false)
            .minimizable(false)
            .decorations(false)
            .skip_taskbar(true)
            .always_on_top(true)
            .visible(false)
            .focused(false)
            .build()?;
        let handle = app.clone();
        w.on_window_event(move |e| {
            if let WindowEvent::Focused(false) = e {
                hide_menu(&handle);
            }
        });
    }
    // Clic droit : menu natif, toujours utilisable même si la petite fenêtre ne s'ouvre pas.
    let menu = Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, "open", "Ouvrir CleanMyMac", true, None::<&str>)?,
            &MenuItem::with_id(app, "quit", "Quitter", true, None::<&str>)?,
        ],
    )?;
    TrayIconBuilder::with_id(ID)
        .icon(icon)
        .tooltip("CleanMyMac")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, e| match e.id().as_ref() {
            "open" => show_main(app),
            "quit" => {
                if let Err(e) = quit(app) {
                    // Opération en cours : on montre l'application au lieu de la couper.
                    eprintln!("cleanpeak: {}", e.message);
                    show_main(app);
                }
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, e| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                position,
                ..
            } = e
            {
                if let Err(e) = toggle(tray.app_handle(), position) {
                    eprintln!("cleanpeak: menu non ouvert : {e}");
                }
            }
        })
        .build(app)?;
    Ok(())
}

pub fn start(app: &AppHandle) -> Res<()> {
    if enabled(app) {
        return Ok(());
    }
    let icon = app
        .default_window_icon()
        .ok_or_else(|| io("icône introuvable"))?
        .clone()
        .to_owned();
    create(app, icon).map_err(|e| {
        stop(app);
        io(e)
    })
}

pub fn stop(app: &AppHandle) {
    drop(app.remove_tray_by_id(ID));
    if let Some(w) = app.get_webview_window(MENU) {
        if let Err(e) = w.destroy() {
            eprintln!("cleanpeak: menu non fermé : {e}");
        }
    }
}
