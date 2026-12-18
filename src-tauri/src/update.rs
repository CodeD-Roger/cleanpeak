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

/// Libère la réservation d'installation à la sortie de la commande (échec).
struct Reservation<'a>(&'a AtomicBool);
impl Drop for Reservation<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

/// Dégèle le moteur que cette installation a gelé (échec).
struct Frozen<'a>(&'a cleanpeak_core::Engine);
impl Drop for Frozen<'_> {
    fn drop(&mut self) {
        self.0.unfreeze();
    }
}

/// Télécharge, vérifie la signature, installe puis relance. Sous Windows, l'installateur NSIS
/// (mode passif) ferme l'application et la relance lui-même : cette commande ne revient pas.
#[tauri::command]
pub async fn update_install(
    app: AppHandle,
    pending: State<'_, Pending>,
    state: State<'_, crate::AppState>,
) -> Res<()> {
    // Une seule installation : réservée AVANT de toucher au moteur ou à la mise à jour trouvée, et
    // libérée par celle qui l'a réservée, quelle que soit la sortie (revue Codex E17).
    if pending.installing.swap(true, Ordering::SeqCst) {
        return Err(err("busy", "installation déjà en cours"));
    }
    let _reservation = Reservation(&pending.installing);
    // Une autre fenêtre tient le moteur : elle peut être en plein nettoyage, on ne peut pas la geler.
    if state.0.other_instance {
        return Err(err(
            "busy",
            "l'application est déjà ouverte dans une autre fenêtre : fermez-la avant d'installer",
        ));
    }
    // Jamais pendant un nettoyage ou une restauration (audit Codex E10) : le moteur refuse s'il
    // travaille, puis n'accepte plus aucune opération jusqu'au redémarrage (ou à l'échec). Moteur
    // indisponible pour une autre raison : aucune opération possible, et la mise à jour est
    // peut-être justement le correctif.
    let _freeze = match state.0.engine() {
        Ok(eng) => {
            eng.freeze().map_err(|_| {
                err(
                    "busy",
                    "une analyse, un nettoyage ou une restauration est en cours : réessayez à la fin",
                )
            })?;
            Some(Frozen(eng))
        }
        Err(_) => None,
    };
    let update = pending
        .update
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .take()
        .ok_or_else(|| err("no_update", "aucune mise à jour vérifiée à installer"))?;
    let mut downloaded: u64 = 0;
    let emitter = app.clone();
    update
        .download_and_install(
            move |chunk, total| {
                downloaded += chunk as u64;
                let _ = emitter.emit("update-progress", Progress { downloaded, total });
            },
            || {},
        )
        .await
        .map_err(|e| err("update_install", e))?;
    app.restart();
}
