//! Linux : pas de menu près de l'horloge (il demanderait une bibliothèque système de plus).

use crate::{err, Res};
use tauri::AppHandle;

pub fn enabled(_: &AppHandle) -> bool {
    false
}

pub fn start(_: &AppHandle) -> Res<()> {
    Err(err(
        "unsupported",
        "menu près de l'horloge indisponible sur ce système",
    ))
}

pub fn stop(_: &AppHandle) {}

pub fn hide_menu(_: &AppHandle) {}
