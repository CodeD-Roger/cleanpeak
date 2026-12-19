//! Couche IPC de CleanPeak. Règles :
//! - aucune commande n'accepte de chemin de fichier venant de l'interface ;
//! - les dossiers sont choisis par une boîte de dialogue native ouverte côté Rust ;
//! - le travail long tourne hors du thread de l'interface ;
//! - les erreurs sont typées (`IpcError { code, message }`), jamais avalées.

use cleanpeak_core::engine::tools::{Report as ToolReport, Tool};
use cleanpeak_core::history::{HistoryEntry, OpKind, OpStatus};
use cleanpeak_core::leftovers::{Leftover, LeftoverView};
use cleanpeak_core::model::{
    now_secs, CleanupOutcome, DeletionMode, IpcError, PurgeOutcome, RestoreOutcome, ScanReport,
    CONTRACT_VERSION,
};
use cleanpeak_core::personal::{find_duplicates, DuplicateReport, Duplicates};
use cleanpeak_core::quarantine::QuarantineList;
use cleanpeak_core::storage::{FileView, NodeView, StorageSummary, StorageTree};
use cleanpeak_core::{Engine, Settings};
use cleanpeak_platform::battery::{self, Plan};
use cleanpeak_platform::cleanup::{self as disk_cleanup, Action as DiskAction};
use cleanpeak_platform::explorer::{self, Verb};
use cleanpeak_platform::system::Sampler;
use cleanpeak_platform::watch::Alert;
use cleanpeak_platform::{clamav, maintenance, privacy};
use cleanpeak_platform::{
    Capabilities, InstalledApp, PlatformError, RecycleBin, SecurityStatus, StartupEntry,
    SystemPanel, SystemSnapshot,
};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;

mod tray;
mod update;

type Res<T> = Result<T, IpcError>;

fn err(code: &str, message: impl Into<String>) -> IpcError {
    IpcError {
        code: code.into(),
        message: message.into(),
    }
}

fn platform_err(e: PlatformError) -> IpcError {
    match e {
        PlatformError::Unsupported => err("unsupported", e.to_string()),
        PlatformError::Failed(m) => err("platform", m),
    }
}

/// Préférences persistées à côté des données de CleanPeak.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
struct Prefs {
    #[serde(default)]
    engine: Settings,
    /// "fr", "en" ou absent (détection automatique).
    #[serde(default)]
    locale: Option<String>,
    /// "light", "dark" ou absent (système).
    #[serde(default)]
    theme: Option<String>,
    /// Ce que devient un fichier nettoyé (choix de l'utilisateur, 2026-12-18).
    #[serde(default)]
    deletion_mode: DeletionMode,
    /// Purge automatique de la quarantaine après ce nombre de jours ; absent = jamais.
    /// OPT-IN (revue Codex C2/C3) : jamais activée par défaut, ni pour une préférence absente,
    /// illisible ou hors bornes — une mise à jour ne transforme jamais une quarantaine existante
    /// en suppression programmée sans un choix explicite dans Réglages.
    #[serde(default)]
    auto_purge_days: Option<u32>,
    /// Date (s) où l'utilisateur a activé la purge automatique : seules les opérations entrées
    /// en quarantaine depuis cette date peuvent être purgées automatiquement. Absente = aucune
    /// purge automatique, même si une durée est enregistrée (revue Codex 3, C2).
    #[serde(default)]
    auto_purge_since: Option<i64>,
    /// Menu près de l'horloge : choix explicite dans Réglages ou l'Assistant.
    #[serde(default)]
    tray: bool,
    /// Alertes de Windows quand l'application est rangée près de l'horloge.
    #[serde(default = "yes")]
    notifications: bool,
    #[serde(default)]
    muted: Vec<Alert>,
    /// Anciennes préférences ASUS, lues uniquement pour la migration.
    #[serde(default)]
    charge_limit: Option<u8>,
    #[serde(default)]
    charge_full_once: bool,
    #[serde(default)]
    charge_plan: Option<Plan>,
}

fn yes() -> bool {
    true
}

/// Bornes de la purge automatique (jours). 0 n'est JAMAIS « tout » : c'est refusé.
const AUTO_PURGE_RANGE: std::ops::RangeInclusive<u32> = 1..=365;

impl Default for Prefs {
    fn default() -> Self {
        Self {
            engine: Settings::default(),
            locale: None,
            theme: None,
            deletion_mode: DeletionMode::Quarantine,
            auto_purge_days: None,
            auto_purge_since: None,
            tray: false,
            notifications: true,
            muted: vec![],
            charge_limit: None,
            charge_full_once: false,
            charge_plan: None,
        }
    }
}

/// Dernière recherche de restes : identifiant, dossiers trouvés, clés de registre trouvées.
type LeftoverSearch = (String, std::time::Instant, Vec<Leftover>, Vec<String>);
const LEFTOVER_SEARCHES: usize = 100;

struct Inner {
    engine: Result<Engine, String>,
    /// Une autre fenêtre de l'application tient déjà le moteur.
    other_instance: bool,
    data_dir: Option<PathBuf>,
    prefs: Mutex<Prefs>,
    /// Dernier échec de la purge automatique, affiché dans Réglages (jamais avalé).
    auto_purge_error: Mutex<Option<String>>,
    scan_cancel: Arc<AtomicBool>,
    /// « Stop » pendant un nettoyage : le fichier en cours se termine, les suivants restent.
    clean_cancel: Mutex<std::sync::Weak<AtomicBool>>,
    scan_running: AtomicBool,
    sampler: Mutex<Sampler>,
    storage: Mutex<Option<StorageTree>>,
    duplicates: Mutex<Option<Duplicates>>,
    /// Images similaires : même forme de résultat, numéros distincts.
    similar: Mutex<Option<Duplicates>>,
    /// Une recherche par application désinstallée (plusieurs à la suite), les plus récentes.
    leftovers: Mutex<Vec<LeftoverSearch>>,
    /// Dossier choisi pour l'analyse du stockage ; son chemin ne vient jamais de l'interface.
    storage_picked: Mutex<Option<PathBuf>>,
    shell_request: Mutex<Option<(Verb, String)>>,
    shell_root: Mutex<Option<String>>,
    storage_cancel: Arc<AtomicBool>,
    storage_running: AtomicBool,
    uninstalling: AtomicBool,
    /// Applications proposées par la dernière lecture de winget : seules elles peuvent être mises à jour.
    updatable: Mutex<Vec<String>>,
    updating: AtomicBool,
    tray_change: Mutex<()>,
    clam: ClamState,
    /// Une demande à la fois à l'IA locale ; « Arrêter » change le numéro, et seules les demandes
    /// déjà reçues s'arrêtent.
    ai: Mutex<()>,
    /// Une seule écriture de la limite de charge à la fois.
    charge: Mutex<ChargeMonitor>,
    ai_access: cleanpeak_ai::Ai,
    ai_stop: AtomicU64,
    maintenance: Mutex<std::sync::Weak<AtomicBool>>,
    defender_running: AtomicBool,
    defender_cancel: AtomicBool,
}

#[derive(Clone)]
struct AppState(Arc<Inner>);

impl Inner {
    fn copies(&self, similar: bool) -> &Mutex<Option<Duplicates>> {
        if similar {
            &self.similar
        } else {
            &self.duplicates
        }
    }

    fn engine(&self) -> Res<&Engine> {
        self.engine
            .as_ref()
            .map_err(|m| err("engine_unavailable", m.clone()))
    }

    /// Réglages du moteur (exclusions, règles désactivées), copiés.
    fn settings(&self) -> Settings {
        self.prefs
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .engine
            .clone()
    }

    fn prefs_path(&self) -> Option<PathBuf> {
        self.data_dir.as_ref().map(|d| d.join("settings.json"))
    }

    /// Modifie les préférences de façon transactionnelle (audit Codex E5) : la modification est
    /// appliquée à une COPIE, sauvegardée sous le verrou (écritures sérialisées, dans l'ordre),
    /// et publiée en mémoire seulement si la sauvegarde a réussi. Un échec ne change rien.
    fn update_prefs(&self, f: impl FnOnce(&mut Prefs) -> Res<()>) -> Res<()> {
        let mut guard = self.prefs.lock().unwrap_or_else(|e| e.into_inner());
        let mut next = guard.clone();
        f(&mut next)?;
        self.save_prefs(&next)?;
        *guard = next;
        Ok(())
    }

    fn save_prefs(&self, p: &Prefs) -> Res<()> {
        // Sans le verrou d'instance (moteur indisponible), on n'écrit rien.
        self.engine()?;
        let path = self
            .prefs_path()
            .ok_or_else(|| err("io", "dossier de données inconnu"))?;
        let dir = path
            .parent()
            .ok_or_else(|| err("io", "dossier de données inconnu"))?;
        let bytes = serde_json::to_vec_pretty(p).map_err(|e| err("io", e.to_string()))?;
        // Temporaire neuf (create_new) puis renommage atomique.
        cleanpeak_core::quarantine::atomic_write(dir, "settings.json", &bytes)
            .map_err(|e| err("io", e.to_string()))
    }
}

fn load_prefs(data_dir: &Option<PathBuf>) -> (Prefs, Option<String>) {
    let Some(path) = data_dir.as_ref().map(|d| d.join("settings.json")) else {
        return (Prefs::default(), None);
    };
    match std::fs::read(&path) {
        Ok(raw) => {
            match serde_json::from_slice::<Prefs>(&raw) {
                Ok(mut p) => {
                    // Une durée hors bornes désactive la purge automatique (jamais « tout purger »).
                    if p.auto_purge_days
                        .is_some_and(|d| !AUTO_PURGE_RANGE.contains(&d))
                    {
                        p.auto_purge_days = None;
                        return (
                        p,
                        Some("durée de purge automatique invalide : purge automatique désactivée".into()),
                    );
                    }
                    if let Some(stop) = p.charge_limit.take() {
                        let once = std::mem::take(&mut p.charge_full_once);
                        if p.charge_plan.is_none() {
                            match Plan::legacy(stop, once) {
                                Ok(plan) => p.charge_plan = plan,
                                Err(e) => return (p, Some(e.to_string())),
                            }
                        }
                    }
                    (p, None)
                }
                // Réglages illisibles : on repart des défauts, mais on le signale.
                Err(e) => (
                    Prefs::default(),
                    Some(format!(
                        "réglages illisibles, valeurs par défaut utilisées : {e}"
                    )),
                ),
            }
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => (Prefs::default(), None),
        Err(e) => (Prefs::default(), Some(format!("réglages illisibles : {e}"))),
    }
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Res<T> + Send + 'static) -> Res<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| err("internal", format!("tâche interrompue : {e}")))?
}

// ---------------------------------------------------------------- application

#[derive(Serialize)]
struct AppInfo {
    version: String,
    contract: u32,
    capabilities: Capabilities,
    engine_error: Option<String>,
    prefs_warning: Option<String>,
    locale: Option<String>,
    theme: Option<String>,
}

#[tauri::command]
fn app_info(app: AppHandle, state: State<AppState>, warning: State<PrefsWarning>) -> AppInfo {
    let p = state
        .0
        .prefs
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone();
    AppInfo {
        // Version de tauri.conf.json : celle que compare la mise à jour (0.2.N en CI).
        version: app.package_info().version.to_string(),
        contract: CONTRACT_VERSION,
        capabilities: cleanpeak_platform::capabilities(),
        engine_error: state.0.engine.as_ref().err().cloned(),
        prefs_warning: warning.0.clone(),
        locale: p.locale,
        theme: p.theme,
    }
}

struct PrefsWarning(Option<String>);

#[tauri::command]
fn set_appearance(
    state: State<AppState>,
    locale: Option<String>,
    theme: Option<String>,
) -> Res<()> {
    let locale = locale.filter(|l| l == "fr" || l == "en");
    let theme = theme.filter(|t| t == "light" || t == "dark");
    state.0.update_prefs(|p| {
        p.locale = locale;
        p.theme = theme;
        Ok(())
    })
}

// ---------------------------------------------------------------- monitoring

#[tauri::command]
async fn system_snapshot(state: State<'_, AppState>) -> Res<SystemSnapshot> {
    let s = state.0.clone();
    blocking(move || Ok(s.sampler.lock().unwrap_or_else(|e| e.into_inner()).sample())).await
}

#[derive(Default)]
struct ChargeMonitor {
    blocked: bool,
    error: Option<String>,
    armed: bool,
}

#[derive(Serialize)]
struct BatteryView {
    #[serde(flatten)]
    battery: battery::Battery,
    chosen: Option<u8>,
    resume: Option<u8>,
    holding: bool,
    full_once: bool,
    reapply_error: Option<String>,
}

impl Inner {
    fn plan(&self) -> Option<Plan> {
        self.prefs
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .charge_plan
            .clone()
    }

    fn battery_view(&self, monitor: &ChargeMonitor) -> Res<BatteryView> {
        let battery = battery::status().map_err(platform_err)?;
        let plan = self.plan();
        let p = plan.as_ref();
        let reapply_error = monitor.error.clone().or_else(|| {
            let plan = p?;
            plan.step(&battery, false, !monitor.armed)
                .err()
                .map(|e| e.to_string())
        });
        Ok(BatteryView {
            battery,
            chosen: p.map(|p| p.stop),
            resume: p.and_then(|p| p.start),
            holding: p.is_some_and(|p| p.holding),
            full_once: p.is_some_and(|p| p.once),
            reapply_error,
        })
    }

    fn commit_charge(
        &self,
        monitor: &mut ChargeMonitor,
        before: &battery::Battery,
        next: Option<Plan>,
        write: Option<battery::Setting>,
    ) -> Res<()> {
        self.engine()?;
        // Un refus ou une sauvegarde incertaine exige une action explicite.
        monitor.blocked = true;
        if let Some(target) = write {
            battery::apply(before, target).map_err(platform_err)?;
        }
        if self.plan() != next {
            self.update_prefs(|p| {
                p.charge_plan = next;
                Ok(())
            })
            .map_err(|e| {
                let warning = "Consigne éventuellement active mais non enregistrée. Vérifiez le réglage du fabricant.";
                err("io", format!("{warning} {}", e.message))
            })?;
        }
        monitor.blocked = false;
        monitor.armed = true;
        monitor.error = None;
        Ok(())
    }

    fn follow_charge(&self, monitor: &mut ChargeMonitor) -> Res<()> {
        let Some(plan) = self.plan() else {
            return Ok(());
        };
        if monitor.blocked || (plan.provider == battery::Provider::Dell && !plan.once) {
            return Ok(());
        }
        let b = battery::status().map_err(platform_err)?;
        let (next, write) = plan.step(&b, false, !monitor.armed).map_err(platform_err)?;
        self.commit_charge(monitor, &b, Some(next), write)
    }
}

#[tauri::command]
async fn battery_status(state: State<'_, AppState>) -> Res<BatteryView> {
    let s = state.0.clone();
    blocking(move || {
        let monitor = s.charge.lock().unwrap_or_else(|e| e.into_inner());
        s.battery_view(&monitor)
    })
    .await
}

#[tauri::command]
async fn battery_limit(
    state: State<'_, AppState>,
    percent: u8,
    resume: Option<u8>,
    full_once: bool,
    enabled: bool,
) -> Res<BatteryView> {
    let s = state.0.clone();
    blocking(move || {
        let mut monitor = s.charge.lock().unwrap_or_else(|e| e.into_inner());
        let b = battery::status().map_err(platform_err)?;
        let c = b
            .controls
            .as_ref()
            .ok_or_else(|| err("unsupported", "réglage indisponible"))?;
        let (next, write) = if enabled {
            let previous = s.plan();
            let plan = Plan {
                provider: c.provider,
                model: b
                    .model
                    .clone()
                    .ok_or_else(|| err("platform", "modèle inconnu"))?,
                start: resume,
                stop: percent,
                once: full_once,
                holding: previous.as_ref().is_some_and(|p| {
                    p.holding
                        && p.stop == percent
                        && resume.is_some()
                        && p.provider == c.provider
                        && b.model.as_ref() == Some(&p.model)
                }),
            };
            let (next, mut write) = plan.step(&b, true, false).map_err(platform_err)?;
            if monitor.armed
                && monitor.error.is_none()
                && previous.as_ref() == Some(&next)
                && c.current.is_none()
                && plan.step(&b, false, false).is_ok()
            {
                write = None;
            }
            (Some(next), write)
        } else {
            if full_once || resume.is_some() || percent != 100 {
                return Err(err("platform", "désactivation invalide"));
            }
            (None, (c.current != Some(c.off())).then_some(c.off()))
        };
        if let Err(e) = s.commit_charge(&mut monitor, &b, next, write) {
            monitor.error = Some(e.message.clone());
            return Err(e);
        }
        s.battery_view(&monitor)
    })
    .await
}

fn spawn_charge_limit(s: Arc<Inner>) {
    if s.engine().is_err() {
        return;
    }
    std::thread::spawn(move || {
        use std::time::{Duration, SystemTime};
        let mut last = SystemTime::now();
        loop {
            {
                let mut monitor = s.charge.lock().unwrap_or_else(|e| e.into_inner());
                // Horloge murale, car la veille peut suspendre l'horloge monotone.
                if last.elapsed().is_ok_and(|d| d > Duration::from_secs(45)) {
                    monitor.armed = false;
                }
                if let Err(e) = s.follow_charge(&mut monitor) {
                    monitor.error = Some(e.message);
                }
                last = SystemTime::now();
            }
            std::thread::sleep(Duration::from_secs(15));
        }
    });
}

#[tauri::command]
async fn tool_scan(state: State<'_, AppState>, tool: Tool) -> Res<Option<ToolReport>> {
    let s = state.0.clone();
    blocking(move || {
        let engine = s.engine()?;
        if !engine.mutation_enabled() {
            return Err(err("unsupported", "Windows uniquement"));
        }
        let paths = match tool {
            Tool::Shred => {
                let Some(files) =
                    disk_cleanup::pick_files().map_err(|e| err("platform", e.to_string()))?
                else {
                    return Ok(None);
                };
                files
            }
            Tool::Images => {
                disk_cleanup::personal_dirs().map_err(|e| err("platform", e.to_string()))?
            }
            _ => vec![],
        };
        engine
            .tool_scan(tool, paths, &s.settings(), disk_cleanup::unused)
            .map(Some)
            .map_err(|e| err(e.code(), e.to_string()))
    })
    .await
}
#[tauri::command]
async fn tool_apply(
    state: State<'_, AppState>,
    session: String,
    ids: Vec<String>,
    confirmed: bool,
    last_ack: bool,
) -> Res<CleanupOutcome> {
    let s = state.0.clone();
    blocking(move || {
        s.engine()?
            .tool_apply(
                &session,
                ids,
                confirmed,
                last_ack,
                &s.settings(),
                disk_cleanup::unused,
            )
            .map_err(|e| err(e.code(), e.to_string()))
    })
    .await
}
#[tauri::command]
async fn system_cleaners() -> Res<Vec<DiskAction>> {
    blocking(|| disk_cleanup::available().map_err(|e| err("platform", e.to_string()))).await
}
#[tauri::command]
async fn system_clean(
    state: State<'_, AppState>,
    actions: Vec<DiskAction>,
    confirmed: bool,
    rollback: bool,
) -> Res<()> {
    if !confirmed || actions.is_empty() || (actions.contains(&DiskAction::Previous) && !rollback) {
        return Err(err("invalid", "Confirmation requise"));
    }
    let s = state.0.clone();
    blocking(move || {
        s.engine()?
            .system_cleanup(|| disk_cleanup::run(&actions, confirmed, rollback))
            .map_err(|e| err(e.code(), e.to_string()))
    })
    .await
}

#[tauri::command]
async fn hardware_status() -> Res<cleanpeak_platform::hardware::Hardware> {
    blocking(|| cleanpeak_platform::hardware::status().map_err(platform_err)).await
}

// ---------------------------------------------------------------- analyse et nettoyage

#[tauri::command]
async fn scan_start(app: AppHandle, state: State<'_, AppState>) -> Res<ScanReport> {
    let s = state.0.clone();
    if s.scan_running.swap(true, Ordering::SeqCst) {
        return Err(err("busy", "une analyse est déjà en cours"));
    }
    s.scan_cancel.store(false, Ordering::SeqCst);
    let res = blocking({
        let s = s.clone();
        move || {
            let engine = s.engine()?;
            let settings = s
                .prefs
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .engine
                .clone();
            let mut last = std::time::Instant::now() - std::time::Duration::from_secs(1);
            engine
                .scan(&settings, &s.scan_cancel, &mut |p| {
                    // Au plus ~10 événements par seconde vers l'interface.
                    if last.elapsed().as_millis() >= 100 {
                        last = std::time::Instant::now();
                        if let Err(e) = app.emit_to("main", "scan-progress", p) {
                            eprintln!("cleanpeak: avancement non transmis : {e}");
                        }
                    }
                })
                .map_err(|e| err(e.code(), e.to_string()))
        }
    })
    .await;
    s.scan_running.store(false, Ordering::SeqCst);
    res
}

#[tauri::command]
fn scan_cancel(state: State<AppState>) {
    state.0.scan_cancel.store(true, Ordering::SeqCst);
}

#[tauri::command]
async fn cleanup_execute(
    app: AppHandle,
    state: State<'_, AppState>,
    session_id: String,
    ids: Vec<String>,
    mode: DeletionMode,
) -> Res<CleanupOutcome> {
    if ids.len() > 200_000 || session_id.len() > 64 {
        return Err(err("invalid", "demande trop volumineuse"));
    }
    let s = state.0.clone();
    let cancel = {
        let mut active = s.clean_cancel.lock().unwrap_or_else(|e| e.into_inner());
        if active.upgrade().is_some() {
            return Err(err("busy", "nettoyage en cours"));
        }
        let flag = Arc::new(AtomicBool::new(false));
        *active = Arc::downgrade(&flag);
        flag
    };
    blocking(move || {
        let settings = s
            .prefs
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .engine
            .clone();
        let engine = s.engine()?;
        // Au plus ~10 événements par seconde, plus un à chaque règle terminée et à l'arrêt.
        let (mut last, mut finished) = (None::<std::time::Instant>, 0);
        engine
            .clean_watched(&session_id, &ids, &settings, mode, &mut |steps| {
                let ends = steps.iter().filter(|x| x.seen >= x.total).count();
                let stop = cancel.load(Ordering::SeqCst);
                if stop || ends != finished || last.is_none_or(|t| t.elapsed().as_millis() >= 100) {
                    (last, finished) = (Some(std::time::Instant::now()), ends);
                    if let Err(e) = app.emit_to("main", "cleanup-progress", steps) {
                        eprintln!("cleanpeak: avancement non transmis : {e}");
                    }
                }
                !stop
            })
            .map_err(|e| err(e.code(), e.to_string()))
    })
    .await
}

#[tauri::command]
fn cleanup_cancel(state: State<AppState>) {
    if let Some(flag) = state
        .0
        .clean_cancel
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .upgrade()
    {
        flag.store(true, Ordering::SeqCst);
    }
}

#[tauri::command]
async fn quarantine_list(state: State<'_, AppState>) -> Res<QuarantineList> {
    let s = state.0.clone();
    blocking(move || {
        s.engine()?.quarantine().list().map_err(|e| {
            err(
                "quarantine_unreadable",
                format!("quarantaine illisible : {e}"),
            )
        })
    })
    .await
}

#[tauri::command]
async fn quarantine_restore(
    state: State<'_, AppState>,
    operation_id: String,
    items: Option<Vec<u32>>,
) -> Res<RestoreOutcome> {
    let s = state.0.clone();
    blocking(move || {
        s.engine()?
            .restore(&operation_id, items.as_deref())
            .map_err(|e| err(e.code(), e.to_string()))
    })
    .await
}

#[derive(Serialize)]
struct HistoryPage {
    entries: Vec<HistoryEntry>,
    corrupt_lines: usize,
}

#[tauri::command]
async fn history_list(state: State<'_, AppState>) -> Res<HistoryPage> {
    let s = state.0.clone();
    blocking(move || {
        let (entries, corrupt_lines) = s
            .engine()?
            .history()
            .recent(200)
            .map_err(|e| err("io", e.to_string()))?;
        Ok(HistoryPage {
            entries,
            corrupt_lines,
        })
    })
    .await
}

// ---------------------------------------------------------------- réglages

#[derive(Serialize)]
struct SettingsView {
    excluded_paths: Vec<String>,
    disabled_rules: Vec<String>,
    rules: Vec<RuleInfo>,
    deletion_mode: DeletionMode,
    auto_purge_days: Option<u32>,
    auto_purge_error: Option<String>,
    /// La Corbeille n'existe que sous Windows.
    recycle_bin_available: bool,
    tray: bool,
    tray_available: bool,
    explorer: Result<Vec<Verb>, String>,
    muted: Vec<Alert>,
    notifications: bool,
}

#[derive(Serialize)]
struct RuleInfo {
    id: &'static str,
    risk: cleanpeak_core::model::Risk,
    category: cleanpeak_core::model::Category,
    min_age_days: u32,
    root_display: String,
}

#[tauri::command]
fn settings_get(state: State<AppState>) -> Res<SettingsView> {
    let p = state
        .0
        .prefs
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone();
    let rules = cleanpeak_core::rules::builtin_rules()
        .into_iter()
        .map(|r| RuleInfo {
            id: r.id,
            risk: r.risk,
            category: r.category,
            min_age_days: r.min_age_days,
            root_display: cleanpeak_core::scan::Roots::display(r.root),
        })
        .collect();
    Ok(SettingsView {
        excluded_paths: p
            .engine
            .excluded_paths
            .iter()
            .map(|x| exclusion_display(x.as_path()))
            .collect(),
        disabled_rules: p.engine.disabled_rules,
        rules,
        deletion_mode: p.deletion_mode,
        auto_purge_days: p.auto_purge_days,
        auto_purge_error: state
            .0
            .auto_purge_error
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone(),
        recycle_bin_available: cfg!(windows),
        tray: p.tray,
        notifications: p.notifications,
        muted: p.muted,
        #[cfg(windows)]
        explorer: [Verb::Scan, Verb::Uninstall]
            .into_iter()
            .try_fold(vec![], |mut list, v| {
                if explorer::enabled(v).map_err(|e| e.to_string())? {
                    list.push(v);
                }
                Ok(list)
            }),
        #[cfg(not(windows))]
        explorer: Ok(vec![]),
        tray_available: cfg!(not(target_os = "linux")),
    })
}

#[tauri::command]
fn notifications_set(state: State<AppState>, enabled: bool, alert: Option<Alert>) -> Res<()> {
    state.0.update_prefs(|p| {
        if let Some(a) = alert {
            p.muted.retain(|x| *x != a);
            if !enabled {
                p.muted.push(a);
            }
        } else {
            p.notifications = enabled;
        }
        Ok(())
    })
}

#[tauri::command]
async fn exclusion_add(app: AppHandle, state: State<'_, AppState>) -> Res<bool> {
    let s = state.0.clone();
    blocking(move || {
        let Some(picked) = app.dialog().file().blocking_pick_folder() else {
            return Ok(false);
        };
        let path = picked
            .into_path()
            .map_err(|e| err("invalid", e.to_string()))?;
        let canon = cleanpeak_core::safefs::canonical_root(&path)
            .map_err(|e| err("invalid", format!("dossier refusé : {e:?}")))?;
        s.update_prefs(|p| {
            if !p.engine.excluded_paths.contains(&canon) {
                p.engine.excluded_paths.push(canon);
            }
            Ok(())
        })?;
        Ok(true)
    })
    .await
}

/// Mode de suppression appliqué aux prochains nettoyages. Commande distincte de la durée de
/// conservation : une valeur périmée de l'une ne peut pas réécrire l'autre (revue Codex E19).
#[tauri::command]
fn deletion_mode_set(state: State<AppState>, mode: DeletionMode) -> Res<()> {
    if mode == DeletionMode::RecycleBin && !cfg!(windows) {
        return Err(err("unsupported", "la Corbeille n'existe que sous Windows"));
    }
    state.0.update_prefs(|p| {
        p.deletion_mode = mode;
        Ok(())
    })
}

/// Purge automatique de la quarantaine : 1 à 365 jours, ou `None` = jamais.
#[tauri::command]
fn auto_purge_set(state: State<AppState>, days: Option<u32>) -> Res<()> {
    if days.is_some_and(|d| !AUTO_PURGE_RANGE.contains(&d)) {
        return Err(err("invalid", "durée de conservation invalide"));
    }
    state.0.update_prefs(|p| {
        // La date d'activation ne bouge pas si l'on change seulement de durée.
        p.auto_purge_since = match (days, p.auto_purge_since) {
            (None, _) => None,
            (Some(_), Some(t)) => Some(t),
            (Some(_), None) => Some(cleanpeak_core::model::now_secs()),
        };
        p.auto_purge_days = days;
        Ok(())
    })
}

#[derive(Deserialize)]
struct PurgeItem {
    operation_id: String,
    n: u32,
}

/// « Vider la quarantaine » : supprime définitivement les SEULS éléments affichés et confirmés
/// (opération + numéro). Un élément arrivé après l'affichage n'est jamais emporté (revue
/// Codex C5).
#[tauri::command]
async fn quarantine_purge(state: State<'_, AppState>, items: Vec<PurgeItem>) -> Res<PurgeOutcome> {
    if items.is_empty() || items.len() > 2_000_000 {
        return Err(err("invalid", "sélection de purge invalide"));
    }
    let items: Vec<(String, u32)> = items.into_iter().map(|i| (i.operation_id, i.n)).collect();
    let s = state.0.clone();
    blocking(move || {
        s.engine()?
            .purge_items(&items)
            .map_err(|e| err(e.code(), e.to_string()))
    })
    .await
}

/// Chemin d'exclusion tel qu'affiché (et renvoyé) par l'interface : sert aussi d'identifiant.
fn exclusion_display(x: &std::path::Path) -> String {
    x.to_string_lossy().trim_start_matches(r"\\?\").to_string()
}

/// Au-delà, c'est un dossier qu'il faut exclure, depuis Réglages.
const IGNORE_MAX: usize = 200;

/// « Ignorer » depuis les résultats : ces fichiers rejoignent les exclusions de Réglages.
#[tauri::command]
async fn candidate_ignore(
    state: State<'_, AppState>,
    session_id: String,
    ids: Vec<String>,
) -> Res<()> {
    if ids.is_empty() || ids.len() > IGNORE_MAX || session_id.len() > 64 {
        return Err(err("invalid", "sélection invalide"));
    }
    let s = state.0.clone();
    blocking(move || {
        let paths = s
            .engine()?
            .candidate_paths(&session_id, &ids)
            .map_err(|e| err(e.code(), e.to_string()))?;
        s.update_prefs(|p| {
            for path in paths {
                if !p.engine.excluded_paths.contains(&path) {
                    p.engine.excluded_paths.push(path);
                }
            }
            Ok(())
        })
    })
    .await
}

/// Retire une exclusion désignée par son chemin exact (identifiant stable) : une liste obsolète
/// côté interface ne peut pas retirer une autre exclusion (audit Codex E5).
#[tauri::command]
fn exclusion_remove(state: State<AppState>, path: String) -> Res<()> {
    state.0.update_prefs(|p| {
        let before = p.engine.excluded_paths.len();
        p.engine
            .excluded_paths
            .retain(|x| exclusion_display(x) != path);
        if p.engine.excluded_paths.len() == before {
            return Err(err("invalid", "exclusion inconnue"));
        }
        Ok(())
    })
}

#[tauri::command]
fn rule_set_enabled(state: State<AppState>, rule_id: String, enabled: bool) -> Res<()> {
    if !cleanpeak_core::rules::builtin_rules()
        .iter()
        .any(|r| r.id == rule_id)
    {
        return Err(err("invalid", "règle inconnue"));
    }
    state.0.update_prefs(|p| {
        p.engine.disabled_rules.retain(|r| r != &rule_id);
        if !enabled {
            p.engine.disabled_rules.push(rule_id);
        }
        Ok(())
    })
}

#[tauri::command]
fn explorer_set(verb: Verb, enabled: bool, french: bool) -> Res<()> {
    #[cfg(windows)]
    {
        explorer::set(verb, enabled, french).map_err(|e| err("platform", e.to_string()))
    }
    #[cfg(not(windows))]
    {
        let _ = (verb, enabled, french);
        Err(err("unsupported", "Windows"))
    }
}

#[tauri::command]
async fn explorer_take(state: State<'_, AppState>) -> Res<Option<(Verb, String)>> {
    let s = state.0.clone();
    blocking(move || {
        let request = s
            .shell_request
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .take();
        let Some((verb, path)) = request else {
            return Ok(None);
        };
        #[cfg(not(windows))]
        {
            let _ = (verb, path);
            Err(err("unsupported", "Windows"))
        }
        #[cfg(windows)]
        {
            if !explorer::enabled(verb).map_err(|e| err("platform", e.to_string()))? {
                return Err(err("invalid", "Intégration désactivée"));
            }
            let _guards = explorer::guard(&path).map_err(|e| err("invalid", e.to_string()))?;
            if verb == Verb::Scan {
                *s.shell_root.lock().unwrap_or_else(|e| e.into_inner()) = Some(path.clone());
                return Ok(Some((verb, path)));
            }
            let ids: Vec<_> = cleanpeak_platform::apps::identities()
                .map_err(platform_err)?
                .into_iter()
                .filter(|(_, a)| {
                    a.install_location
                        .as_ref()
                        .and_then(|d| d.to_str())
                        .is_some_and(|p| p.trim_end_matches('\\').eq_ignore_ascii_case(&path))
                })
                .map(|(id, _)| id)
                .collect();
            let [id] = ids.as_slice() else {
                return Err(err("no_match", "Aucune application unique pour ce dossier"));
            };
            Ok(Some((verb, id.clone())))
        }
    })
    .await
}

// ---------------------------------------------------------------- stockage

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "snake_case")]
enum StorageTarget {
    Explorer,
    Home,
    Pick,
    /// Dossier choisi auparavant par `storage_pick`.
    Picked,
}

/// Dossier à analyser ; `None` : choix annulé.
fn storage_root(
    app: &AppHandle,
    picked: &Mutex<Option<PathBuf>>,
    target: StorageTarget,
) -> Res<Option<PathBuf>> {
    match target {
        StorageTarget::Explorer => Err(err("invalid", "Explorateur")),
        StorageTarget::Home => cleanpeak_platform::roots::home_dir()
            .map(Some)
            .ok_or_else(|| err("unsupported", "dossier personnel introuvable")),
        StorageTarget::Pick => app
            .dialog()
            .file()
            .blocking_pick_folder()
            .map(|p| p.into_path().map_err(|e| err("invalid", e.to_string())))
            .transpose(),
        StorageTarget::Picked => picked
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
            .map(Some)
            .ok_or_else(|| err("invalid", "aucun dossier choisi")),
    }
}

/// Sélecteur de dossier du système. Renvoie le chemin à afficher ; `None` : annulé, choix inchangé.
#[tauri::command]
async fn storage_pick(app: AppHandle, state: State<'_, AppState>) -> Res<Option<String>> {
    let s = state.0.clone();
    blocking(move || {
        let Some(path) = storage_root(&app, &s.storage_picked, StorageTarget::Pick)? else {
            return Ok(None);
        };
        let shown = path.to_string_lossy().into_owned();
        *s.storage_picked.lock().unwrap_or_else(|e| e.into_inner()) = Some(path);
        Ok(Some(shown))
    })
    .await
}

#[tauri::command]
async fn storage_scan(
    app: AppHandle,
    state: State<'_, AppState>,
    target: StorageTarget,
) -> Res<Option<StorageSummary>> {
    let s = state.0.clone();
    if s.storage_running.swap(true, Ordering::SeqCst) {
        return Err(err("busy", "une analyse du stockage est déjà en cours"));
    }
    s.storage_cancel.store(false, Ordering::SeqCst);
    let res = blocking({
        let s = s.clone();
        move || {
            #[cfg(windows)]
            let _guards;
            let root = if matches!(target, StorageTarget::Explorer) {
                let path = s
                    .shell_root
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .take()
                    .ok_or_else(|| err("invalid", "Explorateur"))?;
                #[cfg(windows)]
                {
                    _guards = explorer::guard(&path).map_err(|e| err("invalid", e.to_string()))?;
                }
                Some(PathBuf::from(path))
            } else {
                storage_root(&app, &s.storage_picked, target)?
            };
            let Some(root) = root else {
                return Ok(None);
            };
            let mut last = std::time::Instant::now();
            let tree =
                cleanpeak_core::storage::analyze(&root, &s.storage_cancel, &mut |files, bytes| {
                    if last.elapsed().as_millis() >= 150 {
                        last = std::time::Instant::now();
                        if let Err(e) = app.emit_to("main", "storage-progress", (files, bytes)) {
                            eprintln!("cleanpeak: avancement non transmis : {e}");
                        }
                    }
                })
                .map_err(|e| err("invalid", format!("dossier refusé : {e:?}")))?;
            let summary = tree.summary.clone();
            *s.storage.lock().unwrap_or_else(|e| e.into_inner()) = Some(tree);
            Ok(Some(summary))
        }
    })
    .await;
    s.storage_running.store(false, Ordering::SeqCst);
    res
}

#[tauri::command]
fn storage_cancel(state: State<AppState>) {
    state.0.storage_cancel.store(true, Ordering::SeqCst);
}

#[derive(Serialize)]
struct StorageLevel {
    crumbs: Vec<NodeView>,
    children: Vec<NodeView>,
    own_files_bytes: u64,
    own_files_count: u64,
}

#[tauri::command]
fn storage_level(state: State<AppState>, id: u32) -> Res<StorageLevel> {
    let g = state.0.storage.lock().unwrap_or_else(|e| e.into_inner());
    let t = g
        .as_ref()
        .ok_or_else(|| err("no_scan", "aucune analyse du stockage"))?;
    let children = t
        .children(id)
        .ok_or_else(|| err("invalid", "dossier inconnu"))?;
    let (own_files_bytes, own_files_count) = t.own_files(id).unwrap_or((0, 0));
    Ok(StorageLevel {
        crumbs: t.breadcrumb(id),
        children,
        own_files_bytes,
        own_files_count,
    })
}

#[tauri::command]
fn storage_top_files(state: State<AppState>) -> Res<Vec<FileView>> {
    let g = state.0.storage.lock().unwrap_or_else(|e| e.into_inner());
    let t = g
        .as_ref()
        .ok_or_else(|| err("no_scan", "aucune analyse du stockage"))?;
    let engine = state.0.engine.as_ref().ok();
    let mut files = t.top_files();
    for f in &mut files {
        f.removable &= t
            .file_path(f.id)
            .is_some_and(|p| engine.is_some_and(|e| e.personal_allowed(&p)));
    }
    Ok(files)
}

#[derive(Serialize)]
struct FolderFiles {
    files: Vec<FileView>,
    /// Site d'où vient chaque téléchargement, quand Windows l'a noté ; même ordre que `files`.
    sources: Vec<Option<String>>,
    partial: bool,
}

/// Fichiers d'un dossier de l'analyse. `id` absent : le dossier Téléchargements et ses sous-dossiers
/// (`null` s'il est hors de l'analyse).
#[tauri::command]
async fn storage_folder_files(
    app: AppHandle,
    state: State<'_, AppState>,
    scan_id: String,
    id: Option<u32>,
) -> Res<Option<FolderFiles>> {
    let s = state.0.clone();
    blocking(move || {
        let mut g = s.storage.lock().unwrap_or_else(|e| e.into_inner());
        let t = g
            .as_mut()
            .filter(|t| t.summary.scan_id == scan_id)
            .ok_or_else(|| {
                err(
                    "plan_invalid",
                    "cette analyse n'est plus à jour : relancez-la",
                )
            })?;
        let deep = id.is_none();
        let id = match id {
            Some(id) => id,
            None => {
                let dir = app
                    .path()
                    .download_dir()
                    .map_err(|e| err("no_downloads", e.to_string()))?;
                match t.node_at(&dir) {
                    Some(id) => id,
                    None => return Ok(None),
                }
            }
        };
        let (mut files, partial) = t
            .folder_files(id, deep)
            .ok_or_else(|| err("invalid", "dossier inconnu"))?;
        let engine = s.engine.as_ref().ok();
        let mut sources = vec![];
        for f in &mut files {
            let path = t.file_path(f.id);
            f.removable = path
                .as_ref()
                .is_some_and(|p| engine.is_some_and(|e| e.personal_allowed(p)));
            sources.push(
                path.filter(|_| deep)
                    .and_then(|p| cleanpeak_platform::origin::host(&p)),
            );
        }
        Ok(Some(FolderFiles {
            files,
            sources,
            partial,
        }))
    })
    .await
}

/// Doublons exacts (contenu identique), ou images qui se ressemblent, en lecture seule. Même verrou et même arrêt que l'analyse
/// du stockage : une seule lecture intensive du disque à la fois.
#[tauri::command]
async fn duplicates_scan(
    app: AppHandle,
    state: State<'_, AppState>,
    target: StorageTarget,
    similar: bool,
) -> Res<Option<DuplicateReport>> {
    let s = state.0.clone();
    if s.storage_running.swap(true, Ordering::SeqCst) {
        return Err(err("busy", "une analyse du stockage est déjà en cours"));
    }
    s.storage_cancel.store(false, Ordering::SeqCst);
    let inner = s.clone();
    let res = blocking(move || {
        let s = inner;
        let engine = s.engine()?;
        let Some(root) = storage_root(&app, &s.storage_picked, target)? else {
            return Ok(None);
        };
        let settings = s.settings();
        let mut last = std::time::Instant::now();
        let find = if similar {
            cleanpeak_core::similar::find_similar
        } else {
            find_duplicates
        };
        let mut found = find(
            &root,
            cleanpeak_core::engine::random_id(),
            &|p| engine.personal_skipped(p, &settings),
            &s.storage_cancel,
            &mut |files, bytes| {
                if last.elapsed().as_millis() >= 150 {
                    last = std::time::Instant::now();
                    if let Err(e) = app.emit_to("main", "duplicates-progress", (files, bytes)) {
                        eprintln!("cleanpeak: avancement non transmis : {e}");
                    }
                }
            },
        )
        .map_err(|e| err("invalid", format!("dossier refusé : {e:?}")))?;
        found.check_removable(&|p| engine.personal_allowed(p));
        let report = found.report.clone();
        *s.copies(similar).lock().unwrap_or_else(|e| e.into_inner()) = Some(found);
        Ok(Some(report))
    })
    .await;
    s.storage_running.store(false, Ordering::SeqCst);
    res
}

const PREVIEW_MAX: u64 = 25 * 1024 * 1024;

/// Signature d'une image que WebView2 sait afficher : l'extension ne suffit pas.
fn is_image(b: &[u8]) -> bool {
    b.starts_with(&[0xff, 0xd8, 0xff])
        || b.starts_with(b"\x89PNG\r\n\x1a\n")
        || b.starts_with(b"GIF8")
        || b.starts_with(b"BM")
        || (b.starts_with(b"RIFF") && b.get(8..12) == Some(b"WEBP"))
}

/// Aperçu d'une image de la dernière recherche de doublons, désignée par son identifiant.
#[tauri::command]
async fn duplicates_preview(
    state: State<'_, AppState>,
    id: u32,
    similar: bool,
) -> Res<tauri::ipc::Response> {
    let candidate = state
        .0
        .copies(similar)
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
        .and_then(|d| d.preview_file(id))
        .ok_or_else(|| err("invalid", "élément inconnu"))?;
    blocking(move || {
        use std::io::Read;
        let io = |e: std::io::Error| err("io", e.to_string());
        let file = cleanpeak_core::safefs::read_verified(
            &candidate.path,
            &candidate.expected,
            &candidate.root,
        )
        .map_err(|reason| err("io", format!("aperçu refusé : {reason:?}")))?;
        let mut bytes = Vec::new();
        file.take(PREVIEW_MAX + 1)
            .read_to_end(&mut bytes)
            .map_err(io)?;
        if bytes.len() as u64 > PREVIEW_MAX || !is_image(&bytes) {
            return Err(err("invalid", "pas d'aperçu pour ce fichier"));
        }
        Ok(tauri::ipc::Response::new(bytes))
    })
    .await
}

#[tauri::command]
fn duplicates_reveal(state: State<AppState>, id: u32, similar: bool) -> Res<()> {
    let path = {
        let g = state
            .0
            .copies(similar)
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        g.as_ref()
            .and_then(|d| d.path(id))
            .ok_or_else(|| err("invalid", "élément inconnu"))?
    };
    cleanpeak_platform::panels::reveal(&path).map_err(platform_err)
}

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "snake_case")]
enum PersonalSource {
    /// Liste des plus gros fichiers.
    Largest,
    Duplicates,
    Similar,
}

#[derive(Serialize)]
struct PersonalTrash {
    outcome: CleanupOutcome,
    /// Fichiers qui ne sont plus à leur place (constaté sur le disque).
    gone: Vec<u32>,
}

/// Met à la Corbeille des fichiers personnels choisis un par un dans l'analyse `scan_id`.
#[tauri::command]
async fn personal_trash(
    state: State<'_, AppState>,
    source: PersonalSource,
    scan_id: String,
    ids: Vec<u32>,
) -> Res<PersonalTrash> {
    let s = state.0.clone();
    blocking(move || {
        let stale = || {
            err(
                "plan_invalid",
                "cette analyse n'est plus à jour : relancez-la",
            )
        };
        let ids: std::collections::BTreeSet<u32> = ids.into_iter().collect();
        let ids: Vec<u32> = ids.into_iter().collect();
        let paths: Vec<(u32, PathBuf)>;
        let (files, refused) = match source {
            PersonalSource::Largest => {
                let g = s.storage.lock().unwrap_or_else(|e| e.into_inner());
                let t = g
                    .as_ref()
                    .filter(|t| t.summary.scan_id == scan_id)
                    .ok_or_else(stale)?;
                let files = ids
                    .iter()
                    .map(|i| t.personal(*i))
                    .collect::<Option<Vec<_>>>()
                    .ok_or_else(stale)?;
                paths = ids
                    .iter()
                    .copied()
                    .zip(files.iter().map(|f| f.path.clone()))
                    .collect();
                (files, vec![])
            }
            PersonalSource::Duplicates | PersonalSource::Similar => {
                let similar = matches!(source, PersonalSource::Similar);
                let g = s.copies(similar).lock().unwrap_or_else(|e| e.into_inner());
                let d = g
                    .as_ref()
                    .filter(|d| d.report.scan_id == scan_id)
                    .ok_or_else(stale)?;
                paths = ids.iter().filter_map(|i| Some((*i, d.path(*i)?))).collect();
                d.select(&ids).ok_or_else(stale)?
            }
        };
        let outcome = s
            .engine()?
            .recycle_personal(&files, refused, &s.settings())
            .map_err(|e| err(e.code(), e.to_string()))?;
        let gone = paths
            .into_iter()
            .filter(|(_, p)| {
                std::fs::symlink_metadata(p)
                    .is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound)
            })
            .map(|(i, _)| i)
            .collect();
        Ok(PersonalTrash { outcome, gone })
    })
    .await
}

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "snake_case")]
enum RevealKind {
    Folder,
    File,
}

#[tauri::command]
fn storage_reveal(state: State<AppState>, kind: RevealKind, id: u32) -> Res<()> {
    let path = {
        let g = state.0.storage.lock().unwrap_or_else(|e| e.into_inner());
        let t = g
            .as_ref()
            .ok_or_else(|| err("no_scan", "aucune analyse du stockage"))?;
        match kind {
            RevealKind::Folder => t.node_path(id),
            RevealKind::File => t.file_path(id),
        }
        .ok_or_else(|| err("invalid", "élément inconnu"))?
    };
    cleanpeak_platform::panels::reveal(&path).map_err(platform_err)
}

// ---------------------------------------------------------------- inventaires

#[tauri::command]
async fn apps_list() -> Res<Vec<InstalledApp>> {
    blocking(|| cleanpeak_platform::apps::list().map_err(platform_err)).await
}

/// Applications du Microsoft Store ; lues à part, leur échec ne cache pas les autres.
#[tauri::command]
async fn store_list() -> Res<Vec<InstalledApp>> {
    blocking(|| cleanpeak_platform::store::list().map_err(platform_err)).await
}

#[tauri::command]
async fn app_updates(state: State<'_, AppState>) -> Res<cleanpeak_platform::winget::Updates> {
    let s = state.0.clone();
    blocking(move || {
        let found = cleanpeak_platform::winget::list().map_err(platform_err)?;
        *s.updatable.lock().unwrap_or_else(|e| e.into_inner()) =
            found.list.iter().map(|u| u.id.clone()).collect();
        Ok(found)
    })
    .await
}

#[tauri::command]
async fn app_update(
    state: State<'_, AppState>,
    id: String,
) -> Res<cleanpeak_platform::winget::Upgrade> {
    let s = state.0.clone();
    if !s
        .updatable
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .contains(&id)
    {
        return Err(err(
            "platform",
            "application inconnue : actualisez la liste",
        ));
    }
    if s.updating.swap(true, Ordering::SeqCst) {
        return Err(err("busy", "une mise à jour est déjà en cours"));
    }
    let done =
        blocking(move || cleanpeak_platform::winget::upgrade(&id).map_err(platform_err)).await;
    s.updating.store(false, Ordering::SeqCst);
    done
}

#[derive(Serialize)]
struct AppRemoval {
    /// L'application n'est plus déclarée à Windows.
    removed: bool,
    /// Identifie cette recherche de restes ; absent s'il n'y en a pas.
    scan_id: Option<String>,
    leftovers: Vec<LeftoverView>,
    /// Clés laissées dans `HKCU\Software`, désignées ensuite par leur rang.
    registry: Vec<String>,
    /// Désinstallée, mais la recherche des restes a échoué, au moins en partie.
    leftovers_error: Option<String>,
}

/// Lance le désinstalleur de l'application, attend sa fin, puis cherche ce qu'il a laissé.
#[tauri::command]
async fn app_uninstall(state: State<'_, AppState>, id: String) -> Res<AppRemoval> {
    let s = state.0.clone();
    if s.uninstalling.swap(true, Ordering::SeqCst) {
        return Err(err("busy", "une désinstallation est déjà en cours"));
    }
    let inner = s.clone();
    let done = blocking(move || {
        let s = inner;
        // Relevée avant : sa clé de registre disparaît avec elle.
        let app = cleanpeak_platform::apps::identities()
            .map_err(platform_err)?
            .into_iter()
            .find(|(i, _)| *i == id)
            .map(|(_, a)| a);
        if let Some(dir) = app.as_ref().and_then(|a| a.install_location.as_deref()) {
            if !cleanpeak_platform::closing::close_under(dir).map_err(platform_err)? {
                return Err(err(
                    "app_open",
                    "elle est encore ouverte : enregistrez votre travail, fermez-la, puis recommencez",
                ));
            }
        }
        let mut out = AppRemoval {
            removed: cleanpeak_platform::uninstall::run(&id).map_err(platform_err)?,
            scan_id: None,
            leftovers: vec![],
            registry: vec![],
            leftovers_error: None,
        };
        let (true, Some(app)) = (out.removed, app) else {
            return Ok(out);
        };
        match cleanpeak_platform::apps::identities()
            .map_err(platform_err)
            .and_then(|others| Ok((s.engine()?, others)))
        {
            Ok((engine, others)) => {
                let others: Vec<_> = others.into_iter().map(|(_, a)| a).collect();
                let mut failures = vec![];
                let shortcuts = cleanpeak_platform::shortcuts::list().unwrap_or_else(|e| {
                    failures.push(e.to_string());
                    vec![]
                });
                let keys = cleanpeak_platform::registry::find(&app, &others).unwrap_or_else(|e| {
                    failures.push(e.to_string());
                    vec![]
                });
                out.leftovers_error = (!failures.is_empty()).then(|| failures.join(" ; "));
                let found = engine.find_leftovers(&app, &others, &shortcuts, &s.settings());
                if !found.is_empty() || !keys.is_empty() {
                    out.registry = keys.clone();
                    let scan_id = cleanpeak_core::engine::random_id();
                    out.leftovers = found.iter().map(|l| l.view.clone()).collect();
                    out.scan_id = Some(scan_id.clone());
                    let mut g = s.leftovers.lock().unwrap_or_else(|e| e.into_inner());
                    g.push((scan_id, std::time::Instant::now(), found, keys));
                    let extra = g.len().saturating_sub(LEFTOVER_SEARCHES);
                    g.drain(..extra);
                }
            }
            Err(e) => out.leftovers_error = Some(e.message),
        }
        Ok(out)
    })
    .await;
    s.uninstalling.store(false, Ordering::SeqCst);
    done
}

#[derive(Serialize)]
struct LeftoversDone {
    /// Absent : aucun fichier n'était choisi.
    outcome: Option<CleanupOutcome>,
    registry_removed: u32,
    registry_failed: Vec<String>,
}

/// Copies `.reg` des clés retirées, à côté des autres données de l'application.
fn registry_backups(e: &Engine) -> Res<PathBuf> {
    let base = e.quarantine().base();
    let data = base
        .parent()
        .ok_or_else(|| err("internal", "dossier de données introuvable"))?;
    Ok(data.join("registry-backups"))
}

#[tauri::command]
fn registry_backups_reveal(state: State<AppState>) -> Res<()> {
    let dir = registry_backups(state.0.engine()?)?;
    cleanpeak_platform::panels::reveal(&dir).map_err(platform_err)
}

/// Retire les restes choisis : fichiers dans le mode de suppression confirmé par l'utilisateur,
/// clés de registre après copie.
#[tauri::command]
async fn leftovers_clean(
    state: State<'_, AppState>,
    scan_id: String,
    ids: Vec<u32>,
    registry: Vec<u32>,
    mode: DeletionMode,
) -> Res<LeftoversDone> {
    let s = state.0.clone();
    blocking(move || {
        let stale = || err("plan_invalid", "cette recherche n'est plus à jour");
        // Prise et non copiée : une recherche ne sert qu'une fois.
        let (found, keys) = {
            let mut g = s.leftovers.lock().unwrap_or_else(|e| e.into_inner());
            let at = g.iter().position(|(id, ..)| *id == scan_id);
            let (_, created, l, k) = g.remove(at.ok_or_else(stale)?);
            if created.elapsed().as_secs() >= 1800 {
                return Err(err("plan_expired", "recherche de restes expirée"));
            }
            (l, k)
        };
        let ids: std::collections::BTreeSet<u32> = ids.into_iter().collect();
        let chosen = ids
            .iter()
            .map(|i| found.get(*i as usize))
            .collect::<Option<Vec<_>>>()
            .ok_or_else(stale)?;
        let registry: std::collections::BTreeSet<u32> = registry.into_iter().collect();
        let keys = registry
            .iter()
            .map(|i| keys.get(*i as usize))
            .collect::<Option<Vec<_>>>()
            .ok_or_else(stale)?;
        let engine = s.engine()?;
        let backups = registry_backups(engine)?;
        let outcome = if chosen.is_empty() && !keys.is_empty() {
            None
        } else {
            let (o, _) = engine
                .clean_leftovers(&chosen, &s.settings(), mode)
                .map_err(|e| err(e.code(), e.to_string()))?;
            Some(o)
        };
        let mut done = LeftoversDone {
            outcome,
            registry_removed: 0,
            registry_failed: vec![],
        };
        for k in &keys {
            match cleanpeak_platform::registry::remove(k, &backups) {
                Ok(_) => done.registry_removed += 1,
                Err(e) => done.registry_failed.push(e.to_string()),
            }
        }
        if !keys.is_empty() {
            let logged = engine.history().append(&HistoryEntry {
                id: format!("reg-{scan_id}"),
                at: now_secs(),
                kind: OpKind::Registry,
                status: match (done.registry_removed, done.registry_failed.len()) {
                    (_, 0) => OpStatus::Ok,
                    (0, _) => OpStatus::Failed,
                    _ => OpStatus::Partial,
                },
                files: u64::from(done.registry_removed),
                bytes_selected: 0,
                bytes_moved: 0,
                bytes_freed: 0,
                skipped: vec![],
                error: done.registry_failed.first().cloned(),
                mode: None,
            });
            if let Err(e) = logged {
                eprintln!("historique : {e}");
            }
        }
        Ok(done)
    })
    .await
}

#[tauri::command]
async fn startup_list() -> Res<Vec<StartupEntry>> {
    blocking(|| cleanpeak_platform::startup::list().map_err(platform_err)).await
}

/// Tâches planifiées lancées au démarrage ou à l'ouverture de session.
#[tauri::command]
async fn startup_background() -> Res<Vec<StartupEntry>> {
    blocking(|| cleanpeak_platform::startup::background().map_err(platform_err)).await
}

#[tauri::command]
async fn startup_set_enabled(id: String, enabled: bool) -> Res<StartupEntry> {
    blocking(move || cleanpeak_platform::startup::set_enabled(&id, enabled).map_err(platform_err))
        .await
}

#[tauri::command]
async fn security_status() -> Res<SecurityStatus> {
    blocking(|| cleanpeak_platform::security::status().map_err(platform_err)).await
}

#[tauri::command]
async fn vpn_list() -> Res<Vec<cleanpeak_platform::vpn::Provider>> {
    blocking(move || cleanpeak_platform::vpn::list().map_err(|e| err("vpn", e))).await
}

#[tauri::command]
async fn vpn_locations(
    id: String,
    parent: Option<String>,
) -> Res<Vec<cleanpeak_platform::vpn::Location>> {
    blocking(move || {
        cleanpeak_platform::vpn::locations(&id, parent.as_deref()).map_err(|e| err("vpn", e))
    })
    .await
}

#[tauri::command]
async fn vpn_status(id: String, location: Option<String>) -> Res<cleanpeak_platform::vpn::Status> {
    blocking(move || {
        cleanpeak_platform::vpn::status(&id, location.as_deref()).map_err(|e| err("vpn", e))
    })
    .await
}

#[tauri::command]
async fn vpn_connect(id: String, location: Option<String>) -> Res<()> {
    blocking(move || {
        cleanpeak_platform::vpn::change(&id, location.as_deref(), true).map_err(|e| err("vpn", e))
    })
    .await
}

#[tauri::command]
async fn vpn_disconnect(id: String, location: Option<String>) -> Res<()> {
    blocking(move || {
        cleanpeak_platform::vpn::change(&id, location.as_deref(), false).map_err(|e| err("vpn", e))
    })
    .await
}

#[tauri::command]
async fn vpn_open(id: String) -> Res<()> {
    blocking(move || cleanpeak_platform::vpn::open(&id).map_err(|e| err("vpn", e))).await
}

#[tauri::command]
async fn hardening_check() -> Res<Vec<cleanpeak_platform::hardening::Setting>> {
    if !cfg!(windows) {
        return Err(platform_err(PlatformError::Unsupported));
    }
    blocking(|| Ok(cleanpeak_platform::hardening::check())).await
}

#[tauri::command]
fn hardening_open(id: String) -> Res<()> {
    cleanpeak_platform::hardening::open(&id).map_err(platform_err)
}

#[tauri::command]
async fn privacy_permissions() -> Res<Vec<privacy::AppPermission>> {
    blocking(|| privacy::permissions().map_err(platform_err)).await
}

#[tauri::command]
async fn privacy_revoke(id: String) -> Res<privacy::AppPermission> {
    blocking(move || privacy::revoke(&id).map_err(platform_err)).await
}

#[tauri::command]
fn privacy_open(device: String) -> Res<()> {
    privacy::open(&device).map_err(platform_err)
}

#[tauri::command]
async fn recent_status() -> Res<usize> {
    blocking(|| privacy::recent_count().map_err(platform_err)).await
}

#[tauri::command]
async fn recent_clear() -> Res<usize> {
    blocking(|| privacy::clear_recent().map_err(platform_err)).await
}

#[tauri::command]
async fn browsers_open(names: Vec<String>) -> Res<Vec<&'static str>> {
    blocking(move || privacy::open_apps(&names).map_err(platform_err)).await
}

#[tauri::command]
async fn browser_close(id: String) -> Res<privacy::BrowserStatus> {
    blocking(move || privacy::close_app(&id).map_err(platform_err)).await
}

type ClamSelection =
    std::collections::HashMap<String, (cleanpeak_core::personal::PersonalFile, String)>;

#[derive(Default)]
struct ClamState {
    session: Mutex<Option<(std::time::Instant, ClamSelection)>>,
    cancel: AtomicBool,
}

fn clam_error(e: std::io::Error) -> IpcError {
    err("clamav", e.to_string())
}

async fn clam_job<T: Send + 'static>(
    state: State<'_, AppState>,
    job: impl FnOnce(&Inner, &std::path::Path, &mut Option<(std::time::Instant, ClamSelection)>) -> Res<T>
        + Send
        + 'static,
) -> Res<T> {
    let s = state.0.clone();
    blocking(move || {
        let data = s
            .data_dir
            .as_deref()
            .ok_or_else(|| err("clamav", "dossier de données introuvable"))?;
        let mut session = s
            .clam
            .session
            .try_lock()
            .map_err(|_| err("busy", "ClamAV occupé"))?;
        s.clam.cancel.store(false, Ordering::SeqCst);
        job(&s, data, &mut session)
    })
    .await
}

#[tauri::command]
async fn clamav_status(state: State<'_, AppState>) -> Res<clamav::Status> {
    clam_job(state, |_, data, _| clamav::status(data).map_err(clam_error)).await
}

#[tauri::command]
async fn clamav_install(app: AppHandle, state: State<'_, AppState>) -> Res<clamav::Status> {
    clam_job(state, move |s, data, _| {
        let mut error = None;
        let status = clamav::install(data, &s.clam.cancel, |p| {
            if let Err(e) = app.emit_to("main", "clamav-progress", p) {
                error = Some(err("event", e.to_string()));
            }
        })
        .map_err(clam_error)?;
        error.map_or(Ok(status), Err)
    })
    .await
}

#[tauri::command]
async fn clamav_update(app: AppHandle, state: State<'_, AppState>) -> Res<clamav::Status> {
    clam_job(state, move |s, data, _| {
        let mut error = None;
        let status = clamav::update_db(data, &s.clam.cancel, |p| {
            if let Err(e) = app.emit_to("main", "clamav-progress", p) {
                error = Some(err("event", e.to_string()));
            }
        })
        .map_err(clam_error)?;
        error.map_or(Ok(status), Err)
    })
    .await
}

#[tauri::command]
async fn clamav_scan(
    app: AppHandle,
    state: State<'_, AppState>,
    mode: clamav::Mode,
    options: clamav::Options,
) -> Res<clamav::Scan> {
    clam_job(state, move |s, data, session| {
        *session = None;
        let mut paths = Vec::new();
        if mode == clamav::Mode::Folder {
            let picked = app
                .dialog()
                .file()
                .blocking_pick_folder()
                .ok_or_else(|| err("cancelled", "sélection annulée"))?;
            paths.push(
                picked
                    .into_path()
                    .map_err(|e| err("invalid", e.to_string()))?,
            );
        }
        let mut event_error = None;
        let mut report = clamav::scan(&paths, mode, options, data, &s.clam.cancel, |p| {
            if let Err(e) = app.emit_to("main", "clamav-progress", p) {
                event_error = Some(e.to_string());
            }
        });
        if let Some(message) = event_error {
            report.incomplete = true;
            report.reason.get_or_insert(message);
        }
        let settings = s.settings();
        let mut files = ClamSelection::new();
        for hit in &mut report.detections {
            if let Some(file) = hit.candidate.take().filter(|f| {
                s.engine
                    .as_ref()
                    .is_ok_and(|e| e.antivirus_allowed(f, &settings))
            }) {
                let id = cleanpeak_core::engine::random_id();
                files.insert(id.clone(), (file, hit.signature.clone()));
                hit.id = Some(id);
            }
        }
        *session = Some((std::time::Instant::now(), files));
        Ok(report)
    })
    .await
}

// ---------------------------------------------------------------- IA locale de l'Assistant

fn ai_err(e: cleanpeak_ai::AiError) -> IpcError {
    err(e.code, e.message)
}

#[derive(Deserialize)]
struct AiRequest {
    run: u32,
    provider: cleanpeak_ai::Provider,
    model: String,
    messages: Vec<cleanpeak_ai::Message>,
}

#[derive(Serialize, Clone)]
struct AiToken<'a> {
    run: u32,
    text: &'a str,
}

#[derive(Serialize, Clone)]
struct AiPull {
    done: u64,
    total: u64,
}

/// `f` reçoit de quoi savoir si l'utilisateur a demandé l'arrêt depuis l'arrivée de la demande.
async fn ai_job<T: Send + 'static>(
    state: State<'_, AppState>,
    f: impl FnOnce(&Inner, &dyn Fn() -> bool) -> Res<T> + Send + 'static,
) -> Res<T> {
    let s = state.0.clone();
    let from = s.ai_stop.load(Ordering::SeqCst);
    blocking(move || {
        let _one = s.ai.lock().unwrap_or_else(|e| e.into_inner());
        f(&s, &|| s.ai_stop.load(Ordering::SeqCst) != from)
    })
    .await
}

#[tauri::command]
async fn ai_status(state: State<'_, AppState>) -> Res<cleanpeak_ai::Status> {
    let s = state.0.clone();
    blocking(move || Ok(s.ai_access.status())).await
}

/// La clé est essayée, puis rangée dans le coffre de Windows ; elle ne revient jamais à l'interface.
#[tauri::command]
async fn ai_connect(
    state: State<'_, AppState>,
    provider: cleanpeak_ai::Provider,
    key: String,
    url: Option<String>,
) -> Res<cleanpeak_ai::Source> {
    let s = state.0.clone();
    blocking(move || {
        s.ai_access
            .connect(provider, &key, url.as_deref())
            .map_err(ai_err)
    })
    .await
}

#[tauri::command]
async fn ai_forget(state: State<'_, AppState>, provider: cleanpeak_ai::Provider) -> Res<()> {
    let s = state.0.clone();
    blocking(move || s.ai_access.forget(provider).map_err(ai_err)).await
}

#[tauri::command]
async fn ai_chat(
    app: AppHandle,
    state: State<'_, AppState>,
    request: AiRequest,
) -> Res<cleanpeak_ai::Reply> {
    ai_job(state, move |s, stop| {
        let q = request;
        let mut lost = None;
        let r = s
            .ai_access
            .chat(q.provider, &q.model, &q.messages, stop, &mut |text| {
                // La réponse entière est rendue à la fin : un morceau perdu ne fait que retarder l'affichage.
                if let Err(e) = app.emit_to("main", "ai-token", AiToken { run: q.run, text }) {
                    lost = Some(e.to_string());
                }
            })
            .map_err(ai_err);
        if let Some(e) = lost {
            eprintln!("ai-token : {e}");
        }
        r
    })
    .await
}

#[tauri::command]
fn ai_cancel(state: State<AppState>) {
    state.0.ai_stop.fetch_add(1, Ordering::SeqCst);
}

#[tauri::command]
async fn ai_install(state: State<'_, AppState>) -> Res<()> {
    ai_job(state, |_, _| {
        cleanpeak_ai::ollama::install().map_err(ai_err)
    })
    .await
}

#[tauri::command]
async fn ai_start(state: State<'_, AppState>) -> Res<()> {
    ai_job(state, |_, stop| {
        cleanpeak_ai::ollama::start(stop).map_err(ai_err)
    })
    .await
}

#[tauri::command]
async fn ai_pull(app: AppHandle, state: State<'_, AppState>, model: String) -> Res<()> {
    ai_job(state, move |_, stop| {
        let done = cleanpeak_ai::ollama::pull(&model, stop, &mut |done, total| {
            if let Err(e) = app.emit_to("main", "ai-pull", AiPull { done, total }) {
                eprintln!("ai-pull : {e}");
            }
        })
        .map_err(ai_err)?;
        if done {
            Ok(())
        } else {
            Err(err("cancelled", "téléchargement arrêté"))
        }
    })
    .await
}

#[tauri::command]
fn clamav_cancel(state: State<AppState>) {
    state.0.clam.cancel.store(true, Ordering::SeqCst);
}

#[tauri::command]
async fn clamav_quarantine(state: State<'_, AppState>, ids: Vec<String>) -> Res<CleanupOutcome> {
    #[cfg(not(windows))]
    {
        let _ = (state, ids);
        Err(err(
            "unsupported",
            "quarantaine disponible sous Windows uniquement",
        ))
    }
    #[cfg(windows)]
    clam_job(state, move |s, data, session| {
        let invalid = || err("plan_invalid", "sélection ClamAV invalide");
        let (start, mut files) = session.take().ok_or_else(invalid)?;
        if start.elapsed().as_secs() >= 1800 {
            return Err(err("plan_expired", "analyse expirée"));
        }
        let engine = s.engine()?;
        let mut chosen = Vec::new();
        for id in ids {
            let (file, signature) = files.remove(&id).ok_or_else(invalid)?;
            if !engine.antivirus_allowed(&file, &s.settings()) {
                return Err(invalid());
            }
            clamav::confirm(data, &file, &signature, &s.clam.cancel).map_err(clam_error)?;
            chosen.push(file);
        }
        if s.clam.cancel.load(Ordering::SeqCst) {
            return Err(err("cancelled", "opération arrêtée"));
        }
        engine
            .quarantine_detections(&chosen, &s.settings())
            .map_err(|e| err(e.code(), e.to_string()))
    })
    .await
}

fn maintenance_supported() -> Res<()> {
    if cfg!(windows) {
        Ok(())
    } else {
        Err(err("unsupported", "entretien Windows indisponible"))
    }
}

#[tauri::command]
async fn maintenance_list() -> Res<Vec<maintenance::Task>> {
    maintenance_supported()?;
    blocking(|| maintenance::list().map_err(|e| err("maintenance", e.to_string()))).await
}

#[tauri::command]
async fn maintenance_run(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Res<maintenance::Outcome> {
    maintenance_supported()?;
    // Réserver avant spawn_blocking. Le dernier Arc libère la place même en cas de panique.
    let cancel = {
        let mut active = state
            .0
            .maintenance
            .lock()
            .map_err(|_| err("internal", "verrou"))?;
        if active.upgrade().is_some() {
            return Err(err("busy", "entretien en cours"));
        }
        let cancel = Arc::new(AtomicBool::new(false));
        *active = Arc::downgrade(&cancel);
        cancel
    };
    blocking(move || {
        let mut event_error = None;
        let result = maintenance::run(&id, &cancel, |p| {
            if let Err(e) = app.emit_to("main", "maintenance-progress", p) {
                event_error = Some(err("event", e.to_string()));
                cancel.store(true, Ordering::Release);
            }
        });
        if let Some(e) = event_error {
            return Err(e);
        }
        result.map_err(|e| {
            let code = match e.kind() {
                std::io::ErrorKind::Unsupported => "unsupported",
                std::io::ErrorKind::WouldBlock => "busy",
                std::io::ErrorKind::InvalidInput => "plan_invalid",
                _ => "maintenance",
            };
            err(code, e.to_string())
        })
    })
    .await
}

#[tauri::command]
fn maintenance_cancel(state: State<AppState>) -> Res<()> {
    maintenance_supported()?;
    let active = state
        .0
        .maintenance
        .lock()
        .map_err(|_| err("internal", "verrou"))?;
    if let Some(cancel) = active.upgrade() {
        cancel.store(true, Ordering::Release);
    }
    Ok(())
}

/// Analyse antivirus rapide par Microsoft Defender ; rend la main à la fin.
#[tauri::command]
async fn defender_scan(state: State<'_, AppState>) -> Res<cleanpeak_platform::DefenderScan> {
    let s = state.0.clone();
    if s.defender_running.swap(true, Ordering::SeqCst) {
        return Err(err("busy", "une analyse antivirus est déjà en cours"));
    }
    s.defender_cancel.store(false, Ordering::SeqCst);
    let inner = s.clone();
    let r = blocking(move || {
        cleanpeak_platform::defender::quick_scan(&inner.defender_cancel).map_err(platform_err)
    })
    .await;
    s.defender_running.store(false, Ordering::SeqCst);
    r
}

#[tauri::command]
fn defender_cancel(state: State<AppState>) {
    state.0.defender_cancel.store(true, Ordering::SeqCst);
}

#[tauri::command]
async fn recycle_bin_status() -> Res<RecycleBin> {
    blocking(|| cleanpeak_platform::recycle::status().map_err(platform_err)).await
}

/// Vide la Corbeille de Windows, seulement si elle est telle que l'utilisateur l'a vue (`seen`).
/// Renvoie ce qu'il en reste.
#[tauri::command]
async fn recycle_bin_empty(state: State<'_, AppState>, seen: RecycleBin) -> Res<RecycleBin> {
    let s = state.0.clone();
    blocking(move || {
        // Sans moteur, pas d'historique : une suppression irréversible doit laisser une trace.
        let engine = s.engine()?;
        let r = cleanpeak_platform::recycle::empty(seen);
        let (status, left, error) = match &r {
            Ok(l) if l.items == 0 => (OpStatus::Ok, *l, None),
            Ok(l) => (OpStatus::Partial, *l, None),
            Err(e) => (OpStatus::Failed, seen, Some(e.to_string())),
        };
        let logged = engine.history().append(&HistoryEntry {
            id: format!("bin-{}", now_secs()),
            at: now_secs(),
            kind: OpKind::EmptyBin,
            status,
            files: seen.items.saturating_sub(left.items),
            bytes_selected: seen.bytes,
            bytes_moved: 0,
            bytes_freed: seen.bytes.saturating_sub(left.bytes),
            skipped: vec![],
            error,
            mode: None,
        });
        if let Err(e) = logged {
            eprintln!("historique : {e}");
        }
        r.map_err(platform_err)
    })
    .await
}

#[tauri::command]
fn open_panel(panel: SystemPanel) -> Res<()> {
    cleanpeak_platform::panels::open(panel).map_err(platform_err)
}

#[tauri::command]
fn quarantine_reveal(state: State<AppState>) -> Res<()> {
    let e = state.0.engine()?;
    cleanpeak_platform::panels::reveal(e.quarantine().base()).map_err(platform_err)
}

// ---------------------------------------------------------------- purge automatique

/// Purge la quarantaine des éléments plus vieux que le réglage, une minute après le démarrage
/// puis toutes les six heures. Une opération en cours (`busy`) est simplement retentée au tour
/// suivant ; tout autre échec est conservé pour Réglages.
fn spawn_auto_purge(s: Arc<Inner>) {
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(60));
        loop {
            let current = |s: &Inner| {
                let p = s.prefs.lock().unwrap_or_else(|e| e.into_inner());
                p.auto_purge_days
                    .and_then(std::num::NonZeroU32::new)
                    .zip(p.auto_purge_since)
            };
            if let (Some((days, since)), Ok(engine)) = (current(&s), s.engine()) {
                // Le réglage est relu avant chaque fichier : « Jamais » ou une autre durée
                // choisie pendant la purge arrête la suite (revue Codex E18).
                let still = || current(&s) == Some((days, since));
                let message = match engine.purge_expired(days, since, &still) {
                    Ok(out) if out.failed.is_empty() && out.warning.is_none() => None,
                    Ok(out) => Some(out.warning.unwrap_or_else(|| {
                        let n: u64 = out.failed.iter().map(|f| f.count).sum();
                        format!("{n} élément(s) n'ont pas pu être supprimés de la quarantaine")
                    })),
                    // Opération en cours : retentée au tour suivant, l'ancien message est gardé.
                    Err(cleanpeak_core::EngineError::Busy) => {
                        std::thread::sleep(std::time::Duration::from_secs(600));
                        continue;
                    }
                    Err(cleanpeak_core::EngineError::Unsupported) => None,
                    Err(e) => Some(e.to_string()),
                };
                *s.auto_purge_error.lock().unwrap_or_else(|e| e.into_inner()) = message;
            }
            std::thread::sleep(std::time::Duration::from_secs(6 * 3600));
        }
    });
}

/// Surveille le PC tant que le menu près de l'horloge est activé. Une lecture impossible n'alerte pas.
fn spawn_watch(app: AppHandle, s: Arc<Inner>) {
    use cleanpeak_platform::{hardware, security, watch};
    use tauri_plugin_notification::NotificationExt;
    std::thread::spawn(move || {
        // L'application vient d'être ouverte : le rappel d'entretien attend une semaine.
        let start = cleanpeak_core::model::now_secs();
        let mut shown = std::collections::HashMap::from([(watch::Alert::Reminder, start)]);
        #[cfg(windows)]
        let mut monitor = watch::Monitor::default();
        let mut next = 0;
        std::thread::sleep(std::time::Duration::from_secs(15));
        loop {
            let (on, locale, muted) = {
                let p = s.prefs.lock().unwrap_or_else(|e| e.into_inner());
                (p.tray && p.notifications, p.locale.clone(), p.muted.clone())
            };
            if on {
                let now = cleanpeak_core::model::now_secs();
                let mut found = Vec::new();
                #[cfg(windows)]
                found.extend(monitor.sample(&muted, now >= next));
                if now >= next {
                    next = now + 1800;
                    let snap = s.sampler.lock().unwrap_or_else(|e| e.into_inner()).sample();
                    let (sec, hw) = (security::status().ok(), hardware::status().ok());
                    let bin = cleanpeak_platform::recycle::status().ok().map(|b| b.bytes);
                    let now = cleanpeak_core::model::now_secs();
                    let since_scan = s.engine().ok().and_then(|e| {
                        let (l, _) = e.history().recent(200).ok()?;
                        l.iter()
                            .filter(|x| x.kind == cleanpeak_core::history::OpKind::Scan)
                            .map(|x| now - x.at)
                            .min()
                    });
                    found.extend(watch::alerts(
                        Some(&snap),
                        sec.as_ref(),
                        hw.as_ref(),
                        bin,
                        since_scan,
                    ));
                }
                found.retain(|a| !muted.contains(a));
                let locale = locale.or_else(cleanpeak_platform::system::locale);
                let french = locale.is_none_or(|l| l.to_lowercase().starts_with("fr"));
                for a in watch::due(&found, &mut shown, now) {
                    let (title, body) = a.text(french);
                    if let Err(e) = app.notification().builder().title(title).body(body).show() {
                        eprintln!("cleanpeak: alerte non affichée : {e}");
                    }
                }
            }
            std::thread::sleep(std::time::Duration::from_secs(30));
        }
    });
}

// ---------------------------------------------------------------- démarrage

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let data_dir = cleanpeak_platform::roots::data_dir();
    let (prefs, prefs_warning) = load_prefs(&data_dir);
    let mut other_instance = false;
    let engine = match &data_dir {
        Some(d) => Engine::new(
            cleanpeak_platform::roots::cleanup_roots(),
            d,
            cleanpeak_platform::capabilities().cleanup,
        )
        .map(|e| {
            e.with_app_check(cleanpeak_platform::system::any_process_running)
                .with_antivirus_root(cleanpeak_platform::roots::home_dir())
                .with_personal_protected(cleanpeak_platform::roots::system_dirs())
                .with_leftover_roots(cleanpeak_platform::roots::leftover_roots())
        })
        .map_err(|e| {
            other_instance = e.kind() == std::io::ErrorKind::WouldBlock;
            format!("moteur indisponible : {e}")
        }),
        None => Err("dossier de données introuvable".to_string()),
    };
    let state = AppState(Arc::new(Inner {
        engine,
        other_instance,
        data_dir,
        prefs: Mutex::new(prefs),
        auto_purge_error: Mutex::new(None),
        scan_cancel: Arc::new(AtomicBool::new(false)),
        clean_cancel: Mutex::default(),
        scan_running: AtomicBool::new(false),
        sampler: Mutex::new(Sampler::new()),
        storage: Mutex::new(None),
        duplicates: Mutex::new(None),
        similar: Mutex::new(None),
        leftovers: Mutex::new(vec![]),
        storage_picked: Mutex::new(None),
        shell_request: Mutex::new(explorer::parse(
            &std::env::args_os()
                .map(|x| x.to_string_lossy().into_owned())
                .collect::<Vec<_>>(),
        )),
        shell_root: Mutex::new(None),
        storage_cancel: Arc::new(AtomicBool::new(false)),
        storage_running: AtomicBool::new(false),
        uninstalling: AtomicBool::new(false),
        updatable: Mutex::new(vec![]),
        updating: AtomicBool::new(false),
        tray_change: Mutex::new(()),
        clam: ClamState::default(),
        ai: Mutex::new(()),
        charge: Mutex::default(),
        ai_access: cleanpeak_ai::Ai::default(),
        ai_stop: AtomicU64::new(0),
        maintenance: Mutex::default(),
        defender_running: AtomicBool::new(false),
        defender_cancel: AtomicBool::new(false),
    }));

    spawn_auto_purge(state.0.clone());

    let tray = state.0.prefs.lock().unwrap_or_else(|e| e.into_inner()).tray;
    let builder = tauri::Builder::default();
    // En premier : une seconde ouverture réveille la première et s'arrête là.
    #[cfg(windows)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, _| {
        if let Some(request) = explorer::parse(&args) {
            *app.state::<AppState>()
                .0
                .shell_request
                .lock()
                .unwrap_or_else(|e| e.into_inner()) = Some(request);
            if let Err(e) = app.emit_to("main", "explorer-request", ()) {
                eprintln!("Explorateur : {e}");
            }
        }
        tray::show_main(app)
    }));
    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(update::Pending::default())
        .manage(state)
        .manage(PrefsWarning(prefs_warning))
        .invoke_handler(tauri::generate_handler![
            app_info,
            set_appearance,
            deletion_mode_set,
            auto_purge_set,
            quarantine_purge,
            system_snapshot,
            scan_start,
            scan_cancel,
            cleanup_cancel,
            cleanup_execute,
            quarantine_list,
            quarantine_restore,
            quarantine_reveal,
            history_list,
            settings_get,
            notifications_set,
            explorer_set,
            explorer_take,
            hardware_status,
            battery_status,
            battery_limit,
            tool_scan,
            tool_apply,
            system_cleaners,
            system_clean,
            candidate_ignore,
            exclusion_add,
            exclusion_remove,
            rule_set_enabled,
            storage_pick,
            storage_scan,
            storage_cancel,
            storage_level,
            storage_top_files,
            storage_folder_files,
            storage_reveal,
            duplicates_scan,
            duplicates_reveal,
            duplicates_preview,
            personal_trash,
            apps_list,
            store_list,
            app_updates,
            app_update,
            app_uninstall,
            leftovers_clean,
            registry_backups_reveal,
            startup_list,
            startup_background,
            startup_set_enabled,
            vpn_list,
            vpn_status,
            vpn_locations,
            vpn_connect,
            vpn_disconnect,
            vpn_open,
            hardening_check,
            hardening_open,
            privacy_permissions,
            privacy_revoke,
            privacy_open,
            recent_status,
            recent_clear,
            browsers_open,
            browser_close,
            security_status,
            defender_scan,
            defender_cancel,
            maintenance_list,
            maintenance_run,
            maintenance_cancel,
            clamav_status,
            clamav_install,
            clamav_update,
            clamav_scan,
            clamav_cancel,
            ai_status,
            ai_connect,
            ai_forget,
            ai_chat,
            ai_cancel,
            ai_install,
            ai_start,
            ai_pull,
            clamav_quarantine,
            recycle_bin_status,
            recycle_bin_empty,
            open_panel,
            update::update_check,
            update::update_install,
            tray::tray_set,
            tray::menu_open,
        ])
        .on_window_event(|w, e| {
            // Menu activé : fermer la fenêtre la range près de l'horloge.
            if let tauri::WindowEvent::CloseRequested { api, .. } = e {
                if w.label() == "main" && tray::enabled(w.app_handle()) {
                    match w.hide() {
                        Ok(()) => api.prevent_close(),
                        Err(e) => eprintln!("cleanpeak: fenêtre non masquée : {e}"),
                    }
                }
            }
        })
        .setup(move |app| {
            // Garde-fou : la fenêtre ne charge que le contenu local embarqué.
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.set_title("CleanPeak");
            }
            spawn_watch(app.handle().clone(), app.state::<AppState>().0.clone());
            spawn_charge_limit(app.state::<AppState>().0.clone());
            if tray {
                if let Err(e) = tray::start(app.handle()) {
                    eprintln!("cleanpeak: {}", e.message);
                }
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("échec du démarrage de CleanPeak");
}
