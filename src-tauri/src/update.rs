//! Mise à jour intégrée (tauri-plugin-updater), pilotée depuis Rust uniquement.
//!
//! L'interface n'a AUCUNE permission du plugin : elle appelle `update_check` puis
//! `update_install`, sans jamais fournir d'URL ni de version. La mise à jour installée est
//! exactement celle trouvée par la dernière vérification, et sa signature est vérifiée par le
//! plugin avec la clé publique de `tauri.conf.json` (l'archive est refusée sinon).
//! Source : `https://github.com/CodeD-Roger/cleanpeak-releases/releases/latest/download/latest.json`.

use cleanpeak_core::model::IpcError;
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_updater::{Update, UpdaterExt};

type Res<T> = Result<T, IpcError>;

fn err(code: &str, message: impl std::fmt::Display) -> IpcError {
    IpcError {
        code: code.into(),
        message: message.to_string(),
    }
}

#[derive(Default)]
pub struct Pending {
    update: Mutex<Option<Update>>,
    installing: AtomicBool,
}

#[derive(Serialize)]
pub struct UpdateCheck {
    current: String,
    /// `None` : l'application est à jour.
    available: Option<AvailableUpdate>,
}

#[derive(Serialize)]
pub struct AvailableUpdate {
    version: String,
    notes: Option<String>,
    /// Date de publication (texte lisible).
    date: Option<String>,
}

#[derive(Serialize, Clone)]
struct Progress {
    downloaded: u64,
    /// `None` si le serveur ne donne pas la taille : l'interface reste indéterminée.
    total: Option<u64>,
}

#[tauri::command]
pub async fn update_check(app: AppHandle, pending: State<'_, Pending>) -> Res<UpdateCheck> {
    if pending.installing.load(Ordering::SeqCst) {
        return Err(err("busy", "installation déjà en cours"));
    }
    let current = app.package_info().version.to_string();
    let updater = app.updater().map_err(|e| err("update_unavailable", e))?;
    let found = updater.check().await.map_err(|e| err("update_check", e))?;
    let available = found.as_ref().map(|u| AvailableUpdate {
        version: u.version.clone(),
        notes: u.body.clone(),
        date: u.date.map(|d| d.to_string()),
    });
    *pending.update.lock().unwrap_or_else(|e| e.into_inner()) = found;
    Ok(UpdateCheck { current, available })
}

/// Télécharge, vérifie la signature, installe puis relance. Sous Windows, l'installateur NSIS
/// (mode passif) ferme l'application et la relance lui-même : cette commande ne revient pas.
#[tauri::command]
pub async fn update_install(
    app: AppHandle,
    pending: State<'_, Pending>,
    state: State<'_, crate::AppState>,
) -> Res<()> {
    // Jamais pendant un nettoyage ou une restauration (audit Codex E10) : le moteur refuse s'il
    // travaille, puis n'accepte plus aucune opération jusqu'au redémarrage (ou à l'échec).
    let engine = state.0.engine().ok();
    if let Some(eng) = engine {
        eng.freeze().map_err(|_| {
            err(
                "busy",
                "une analyse, un nettoyage ou une restauration est en cours : réessayez à la fin",
            )
        })?;
    }
    let unfreeze = || {
        if let Some(eng) = engine {
            eng.unfreeze();
        }
    };
    let update = match pending
        .update
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .take()
    {
        Some(u) => u,
        None => {
            unfreeze();
            return Err(err("no_update", "aucune mise à jour vérifiée à installer"));
        }
    };
    if pending.installing.swap(true, Ordering::SeqCst) {
        // Une autre installation tient déjà le moteur gelé : ne pas le dégeler ici.
        return Err(err("busy", "installation déjà en cours"));
    }
    let mut downloaded: u64 = 0;
    let emitter = app.clone();
    let result = update
        .download_and_install(
            move |chunk, total| {
                downloaded += chunk as u64;
                let _ = emitter.emit("update-progress", Progress { downloaded, total });
            },
            || {},
        )
        .await;
    if let Err(e) = result {
        pending.installing.store(false, Ordering::SeqCst);
        unfreeze();
        return Err(err("update_install", e));
    }
    app.restart();
}
