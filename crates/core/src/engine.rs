//! Orchestration : session d'analyse à usage unique, nettoyage réversible, historique.

pub mod tools;
use crate::history::{History, HistoryEntry, OpKind, OpStatus};
use crate::journal::{self, Intent, Journal};
use crate::leftovers::{self, AppIdentity, Leftover, LeftoverRoot, Shortcut};
use crate::model::{
    count_skips, now_secs, CandidateView, CleanStep, CleanupOutcome, DeletionMode, PurgeOutcome,
    ScanProgress, ScanReport, SkipReason, CONTRACT_VERSION,
};
use crate::personal::{is_protected, resolve_protected, PersonalFile};
use crate::quarantine::{new_manifest, Item, ItemStatus, OpState, Quarantine};
use crate::rules::{builtin_rules, Rule};
use crate::safefs::is_within;
use crate::scan::{revalidate, scan_rule, CandidateRecord, Roots, ScanContext};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Settings {
    /// Dossiers exclus de toute analyse (chemins canoniques choisis par l'utilisateur).
    #[serde(default)]
    pub excluded_paths: Vec<PathBuf>,
    #[serde(default)]
    pub disabled_rules: Vec<String>,
}

#[derive(Debug, PartialEq, Eq, thiserror::Error)]
pub enum EngineError {
    #[error("le nettoyage n'est pas pris en charge sur ce système")]
    Unsupported,
    #[error("aucune analyse valide : relancez l'analyse")]
    PlanInvalid,
    #[error("l'analyse a expiré : relancez-la avant de nettoyer")]
    PlanExpired,
    #[error("sélection vide")]
    EmptySelection,
    #[error("une opération est déjà en cours")]
    Busy,
    #[error("erreur d'entrée/sortie : {0}")]
    Io(String),
}

impl EngineError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::Unsupported => "unsupported",
            Self::PlanInvalid => "plan_invalid",
            Self::PlanExpired => "plan_expired",
            Self::EmptySelection => "empty_selection",
            Self::Busy => "busy",
            Self::Io(_) => "io",
        }
    }
}

struct Session {
    id: String,
    created: Instant,
    records: HashMap<String, CandidateRecord>,
}

/// Vrai si un des exécutables est ouvert, OU si on n'a pas pu le savoir.
pub type AppRunning = fn(&[&str]) -> bool;

pub struct Engine {
    roots: Roots,
    quarantine: Quarantine,
    history: History,
    /// Journaux des suppressions définitives et envois à la Corbeille en cours.
    operations: PathBuf,
    protected: Vec<PathBuf>,
    /// Voir `with_personal_protected` ; `None` = fichiers personnels intouchables.
    personal_protected: Option<Vec<PathBuf>>,
    antivirus_root: Option<PathBuf>,
    leftover_roots: Vec<LeftoverRoot>,
    mutation_enabled: bool,
    ttl: Duration,
    session: Mutex<Option<Session>>,
    tool_plan: Mutex<Option<tools::Plan>>,
    op_lock: Mutex<()>,
    /// Posé par l'installation d'une mise à jour : plus aucune opération ne démarre (audit E10).
    frozen: std::sync::atomic::AtomicBool,
    rules: Vec<Rule>,
    /// Une de ces applications est-elle ouverte ? Fourni par la plateforme.
    app_running: AppRunning,
    /// Verrou interprocessus : une seule instance manipule la quarantaine.
    _instance_lock: std::fs::File,
}

/// Prend le verrou exclusif `cleanpeak.lock` dans le dossier de données.
fn instance_lock(dir: &Path) -> std::io::Result<std::fs::File> {
    let path = dir.join("cleanpeak.lock");
    let busy = || {
        std::io::Error::new(
            std::io::ErrorKind::WouldBlock,
            "une autre instance de CleanPeak est déjà ouverte",
        )
    };
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        // Aucun partage : tant que ce handle est ouvert, aucune autre instance ne l'ouvre.
        std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .share_mode(0)
            .open(&path)
            .map_err(|e| {
                if e.raw_os_error() == Some(32) {
                    busy()
                } else {
                    e
                }
            })
    }
    #[cfg(unix)]
    {
        use std::os::fd::AsRawFd;
        let f = std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(&path)?;
        if unsafe { libc::flock(f.as_raw_fd(), libc::LOCK_EX | libc::LOCK_NB) } != 0 {
            return Err(busy());
        }
        Ok(f)
    }
}

fn item_of(n: usize, rule_id: &str, f: &PersonalFile) -> Item {
    Item {
        n: n as u32,
        rule_id: rule_id.into(),
        root: f.root.clone(),
        original: f.path.clone(),
        size: f.expected.size,
        modified: f.expected.modified,
        identity: f.expected.identity,
        precise_mtime: f.expected.precise_mtime,
        birth: f.expected.birth,
        inventory: None,
        status: ItemStatus::Pending,
    }
}

pub fn random_id() -> String {
    let mut b = [0u8; 12];
    // Sans aléa système, on refuse plutôt que de générer un identifiant prévisible.
    getrandom::fill(&mut b).expect("source d'aléa système indisponible");
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn operation_id() -> String {
    format!("{}-{}", now_secs(), &random_id()[..8])
}

/// Reçoit l'avancement après chaque fichier ; `false` = arrêter.
type Tell<'a> = &'a mut dyn FnMut(&[CleanStep]) -> bool;

/// Suivi d'un nettoyage, règle par règle, et demande d'arrêt de l'utilisateur.
struct Watch<'a> {
    steps: Vec<CleanStep>,
    tell: Option<Tell<'a>>,
    stopped: bool,
}

impl<'a> Watch<'a> {
    /// Opérations sans avancement affiché (restes, doublons, antivirus).
    fn silent() -> Self {
        Watch {
            steps: vec![],
            tell: None,
            stopped: false,
        }
    }

    fn new<'r>(rules: impl Iterator<Item = &'r str>, tell: Tell<'a>) -> Self {
        let mut steps: Vec<CleanStep> = vec![];
        for id in rules {
            match steps.iter_mut().find(|s| s.rule_id == id) {
                Some(s) => s.total += 1,
                None => steps.push(CleanStep {
                    rule_id: id.into(),
                    total: 1,
                    seen: 0,
                    moved: 0,
                    bytes: 0,
                }),
            }
        }
        Watch {
            steps,
            tell: Some(tell),
            stopped: false,
        }
    }

    /// Un fichier traité ; `moved` = sa taille s'il a vraiment été retiré.
    fn note(&mut self, rule_id: &str, moved: Option<u64>) {
        let Some(tell) = self.tell.as_mut() else {
            return;
        };
        if let Some(s) = self.steps.iter_mut().find(|s| s.rule_id == rule_id) {
            s.seen += 1;
            if let Some(size) = moved {
                s.moved += 1;
                s.bytes += size;
            }
        }
        if !tell(&self.steps) {
            self.stopped = true;
        }
    }
}

impl Engine {
    /// `data_dir` : dossier de données de CleanPeak (quarantaine, historique).
    pub fn new(roots: Roots, data_dir: &Path, mutation_enabled: bool) -> std::io::Result<Self> {
        std::fs::create_dir_all(data_dir)?;
        let lock = instance_lock(data_dir)?;
        let quarantine = Quarantine::open(&data_dir.join("quarantine"))?;
        let data_canon = std::fs::canonicalize(data_dir)?;
        let engine = Self {
            roots,
            history: History::new(&data_canon),
            operations: data_canon.join("operations"),
            protected: vec![data_canon, quarantine.base().to_path_buf()],
            personal_protected: None,
            antivirus_root: None,
            leftover_roots: vec![],
            quarantine,
            mutation_enabled,
            ttl: Duration::from_secs(30 * 60),
            session: Mutex::new(None),
            tool_plan: Mutex::new(None),
            op_lock: Mutex::new(()),
            frozen: std::sync::atomic::AtomicBool::new(false),
            rules: builtin_rules(),
            // Sans vérification fournie, on suppose l'application ouverte : rien n'est touché.
            app_running: |_| true,
            _instance_lock: lock,
        };
        engine.recover_operations()?;
        let repaired = engine.quarantine.recover()?;
        if repaired > 0 {
            let _ = engine.history.append(&HistoryEntry {
                id: operation_id(),
                at: now_secs(),
                kind: OpKind::Recovery,
                status: OpStatus::Ok,
                files: repaired as u64,
                bytes_selected: 0,
                bytes_moved: 0,
                bytes_freed: 0,
                skipped: vec![],
                error: None,
                mode: None,
            });
        }
        Ok(engine)
    }

    /// Consigne dans l'historique les suppressions interrompues par un arrêt brutal.
    fn recover_operations(&self) -> std::io::Result<()> {
        let (past, _) = self.history.recent(usize::MAX)?;
        let known: HashSet<String> = past
            .into_iter()
            .filter(|e| e.kind == OpKind::Cleanup)
            .map(|e| e.id)
            .collect();
        let (_, invalid) = journal::recover(&self.operations, &|id| known.contains(id), &|e| {
            self.history.append(e)
        })?;
        if invalid > 0 {
            self.history.append(&HistoryEntry {
                id: operation_id(),
                at: now_secs(),
                kind: OpKind::Recovery,
                status: OpStatus::Failed,
                files: 0,
                bytes_selected: 0,
                bytes_moved: 0,
                bytes_freed: 0,
                skipped: vec![],
                error: Some(format!(
                    "{invalid} journal(aux) de suppression illisible(s), mis de côté"
                )),
                mode: None,
            })?;
        }
        Ok(())
    }

    /// Suppression définitive ou Corbeille : fichier par fichier, par le handle vérifié. Aucun repli
    /// vers un mode plus destructeur en cas d'échec. Rend le journal, à fermer une fois
    /// l'historique écrit.
    fn run_journaled(
        &self,
        op: &str,
        mode: DeletionMode,
        items: &[Item],
        outcome: &mut CleanupOutcome,
        skipped: &mut Vec<SkipReason>,
        watch: &mut Watch,
    ) -> Result<Journal, EngineError> {
        let now = now_secs();
        let filetime_now = now * 10_000_000 + 116_444_736_000_000_000;
        let mut journal = Journal::create(
            &self.operations,
            op,
            now,
            mode,
            items.len() as u64,
            items.iter().map(|i| i.size).sum(),
        )
        .map_err(|e| EngineError::Io(format!("journal non écrit, rien n'a été touché : {e}")))?;
        for (k, lot) in items.chunks(journal::BATCH).enumerate() {
            let plan = lot
                .iter()
                .map(|i| Intent::new(&i.original, &i.expected()))
                .collect();
            let mut stop = |e: std::io::Error, untouched: usize| {
                outcome.warning = Some(format!(
                    "journal non écrit ({e}) : nettoyage arrêté, le reste n'est pas touché"
                ));
                skipped.extend(std::iter::repeat_n(SkipReason::IoError, untouched));
            };
            let before = k * journal::BATCH;
            // Arrêt entre deux lots : ceux qui restent n'ont même pas d'intention écrite.
            if watch.stopped {
                skipped.extend(std::iter::repeat_n(
                    SkipReason::Stopped,
                    items.len() - before,
                ));
                break;
            }
            if let Err(e) = journal.intent(plan) {
                stop(e, items.len() - before);
                return Ok(journal);
            }
            let results: Vec<Option<SkipReason>> = lot
                .iter()
                .map(|it| {
                    if watch.stopped {
                        return Some(SkipReason::Stopped);
                    }
                    let (src, exp) = (&it.original, it.expected());
                    let r = match mode {
                        DeletionMode::Permanent if it.rule_id == "shred" => {
                            crate::safefs::shred(src, &exp, &it.root)
                        }
                        DeletionMode::Permanent => {
                            crate::safefs::delete_verified(src, &exp, &it.root)
                        }
                        _ => crate::safefs::recycle_verified(src, &exp, &it.root, filetime_now)
                            .map(|_| ()),
                    }
                    .err();
                    watch.note(&it.rule_id, r.is_none().then_some(it.size));
                    r
                })
                .collect();
            let written = journal.result(results.clone());
            if let Err(e) = written {
                stop(e, items.len() - before - lot.len());
            }
            for (it, r) in lot.iter().zip(results) {
                match r {
                    None => {
                        outcome.moved += 1;
                        outcome.bytes_moved += it.size;
                        if mode == DeletionMode::Permanent {
                            outcome.bytes_freed += it.size;
                        }
                    }
                    Some(r) => skipped.push(r),
                }
            }
            if outcome.warning.is_some() {
                return Ok(journal);
            }
        }
        if skipped.contains(&SkipReason::Uncertain) {
            outcome.warning = Some(if items.iter().any(|i| i.rule_id == "shred") {
                "Écriture interrompue, le contenu peut être partiellement écrasé.".into()
            } else {
                "certains fichiers n'ont pas pu être confirmés dans la Corbeille : vérifiez-la dans l'Explorateur".into()
            });
        }
        Ok(journal)
    }

    /// Exécute des éléments déjà vérifiés, dans le mode choisi, puis écrit bilan et historique.
    /// `skipped` : éléments déjà écartés. Verrou d'opération tenu par l'appelant.
    fn execute(
        &self,
        items: Vec<Item>,
        mut skipped: Vec<SkipReason>,
        bytes_selected: u64,
        mode: DeletionMode,
        watch: &mut Watch,
    ) -> Result<CleanupOutcome, EngineError> {
        let op = operation_id();
        let mut outcome = CleanupOutcome {
            contract: CONTRACT_VERSION,
            operation_id: op.clone(),
            mode,
            requested: (items.len() + skipped.len()) as u64,
            moved: 0,
            bytes_selected,
            bytes_moved: 0,
            bytes_freed: 0,
            skipped: vec![],
            warning: None,
        };
        let mut journal = None;
        if mode != DeletionMode::Quarantine {
            if !items.is_empty() {
                journal = Some(self.run_journaled(
                    &op,
                    mode,
                    &items,
                    &mut outcome,
                    &mut skipped,
                    watch,
                )?);
            }
        } else if !items.is_empty() {
            let mut manifest = new_manifest(op.clone(), items);
            self.quarantine
                .begin(&manifest)
                .map_err(|e| EngineError::Io(e.to_string()))?;
            for i in 0..manifest.items.len() {
                if watch.stopped {
                    let reason = SkipReason::Stopped;
                    for it in &mut manifest.items[i..] {
                        it.status = ItemStatus::Skipped { reason };
                        skipped.push(reason);
                    }
                    break;
                }
                let moved = self.quarantine.move_in(&mut manifest, i, self.app_running);
                let it = &manifest.items[i];
                watch.note(&it.rule_id, moved.is_ok().then_some(it.size));
                match moved {
                    Ok(()) => {
                        outcome.moved += 1;
                        outcome.bytes_moved += it.size;
                    }
                    Err(r) => skipped.push(r),
                }
                // Sauvegarde périodique : la reprise sait de toute façon retrouver un élément
                // `pending` déjà présent dans la quarantaine.
                if (i + 1) % 200 == 0 {
                    if let Err(e) = self.quarantine.save(&manifest) {
                        // Journal impossible à écrire : on arrête le lot, le reste n'est pas touché.
                        outcome.warning = Some(format!("journal de quarantaine non écrit ({e}) : nettoyage arrêté, l'état sera réconcilié au prochain démarrage"));
                        let untouched = manifest.items.len() - (i + 1);
                        skipped.extend(std::iter::repeat_n(SkipReason::IoError, untouched));
                        break;
                    }
                }
            }
            if skipped.contains(&SkipReason::Uncertain) && outcome.warning.is_none() {
                outcome.warning = Some("certains fichiers n'ont pas pu être confirmés en quarantaine : ils restent listés dans Récupération et seront vérifiés au prochain démarrage".into());
            }
            if outcome.warning.is_none() {
                manifest.state = OpState::Complete;
            }
            if let Err(e) = self.quarantine.save(&manifest) {
                outcome.warning = Some(format!("journal de quarantaine non écrit ({e}) : l'état sera réconcilié au prochain démarrage"));
            }
        }
        self.conclude(&mut outcome, skipped, journal);
        Ok(outcome)
    }

    /// Retire les restes choisis d'une application désinstallée, dans le mode de suppression de
    /// l'utilisateur, puis leurs dossiers devenus vides. Renvoie aussi les restes entièrement partis.
    pub fn clean_leftovers(
        &self,
        chosen: &[&Leftover],
        settings: &Settings,
        mode: DeletionMode,
    ) -> Result<(CleanupOutcome, Vec<u32>), EngineError> {
        if !self.mutation_enabled {
            return Err(EngineError::Unsupported);
        }
        let _guard = self.begin_op()?;
        if chosen.is_empty() {
            return Err(EngineError::EmptySelection);
        }
        let (mut items, mut skipped, mut bytes) = (vec![], vec![], 0);
        for l in chosen {
            for f in &l.files {
                bytes += f.expected.size;
                if settings
                    .excluded_paths
                    .iter()
                    .any(|x| is_within(x, &f.path))
                {
                    skipped.push(SkipReason::Excluded);
                } else if is_protected(&self.protected, &f.path) || !is_within(&l.dir, &f.path) {
                    skipped.push(SkipReason::Protected);
                } else {
                    items.push(item_of(items.len(), l.root_id, f));
                }
            }
        }
        let outcome = self.execute(items, skipped, bytes, mode, &mut Watch::silent())?;
        let gone = chosen
            .iter()
            .filter(|l| leftovers::remove_empty_dirs(l))
            .map(|l| l.view.id)
            .collect();
        Ok((outcome, gone))
    }

    /// Emplacements où chercher les restes d'applications ; nécessaires aussi pour les restaurer.
    pub fn with_leftover_roots(mut self, roots: Vec<LeftoverRoot>) -> Self {
        self.leftover_roots = roots;
        self
    }

    pub fn find_leftovers(
        &self,
        app: &AppIdentity,
        others: &[AppIdentity],
        shortcuts: &[Shortcut],
        settings: &Settings,
    ) -> Vec<Leftover> {
        // Dans les deux sens : ni dans un dossier protégé, ni un dossier qui en contient un.
        let skip = |p: &Path| {
            self.protected
                .iter()
                .chain(&settings.excluded_paths)
                .any(|x| is_within(x, p) || is_within(p, x))
        };
        let mut out = leftovers::find(app, &self.leftover_roots, others, &skip);
        out.extend(leftovers::find_shortcuts(
            app,
            shortcuts,
            &self.leftover_roots,
            others,
            &skip,
            out.len() as u32,
        ));
        out
    }

    /// Bilan et historique d'une opération ; le journal n'est retiré qu'ensuite.
    fn conclude(
        &self,
        outcome: &mut CleanupOutcome,
        skipped: Vec<SkipReason>,
        journal: Option<Journal>,
    ) {
        outcome.skipped = count_skips(skipped);
        let status = if outcome.warning.is_some() {
            OpStatus::Partial
        } else if outcome.moved == outcome.requested {
            OpStatus::Ok
        } else if outcome.moved == 0 {
            OpStatus::Failed
        } else {
            OpStatus::Partial
        };
        let logged = self.history.append(&HistoryEntry {
            id: outcome.operation_id.clone(),
            at: now_secs(),
            kind: OpKind::Cleanup,
            status,
            files: outcome.moved,
            bytes_selected: outcome.bytes_selected,
            bytes_moved: outcome.bytes_moved,
            bytes_freed: outcome.bytes_freed,
            skipped: outcome.skipped.clone(),
            error: outcome.warning.clone(),
            mode: Some(outcome.mode),
        });
        match (logged, journal) {
            // Le journal n'est retiré qu'une fois l'opération consignée ; sinon la reprise du
            // prochain démarrage la consignera.
            (Ok(()), Some(j)) => {
                if let Err(e) = j.close() {
                    eprintln!("cleanpeak: journal d'opération non retiré : {e}");
                }
            }
            (Ok(()), None) => {}
            (Err(e), _) => {
                outcome
                    .warning
                    .get_or_insert(format!("opération faite, mais historique non écrit : {e}"));
            }
        }
    }

    /// Met à la Corbeille des fichiers personnels choisis un par un. `refused` : éléments déjà
    /// écartés par l'appelant, comptés dans le bilan.
    pub fn recycle_personal(
        &self,
        files: &[PersonalFile],
        refused: Vec<SkipReason>,
        settings: &Settings,
    ) -> Result<CleanupOutcome, EngineError> {
        if !self.mutation_enabled || self.personal_protected.is_none() {
            return Err(EngineError::Unsupported);
        }
        let _guard = self.begin_op()?;
        if files.is_empty() && refused.is_empty() {
            return Err(EngineError::EmptySelection);
        }
        let mut skipped = refused;
        let mut items = vec![];
        for f in files {
            if settings
                .excluded_paths
                .iter()
                .any(|x| is_within(x, &f.path))
            {
                skipped.push(SkipReason::Excluded);
            } else if !self.personal_allowed(&f.path) {
                skipped.push(SkipReason::Protected);
            } else {
                items.push(item_of(items.len(), "personal", f));
            }
        }
        let bytes = files.iter().map(|f| f.expected.size).sum();
        self.execute(
            items,
            skipped,
            bytes,
            DeletionMode::RecycleBin,
            &mut Watch::silent(),
        )
    }

    /// Racine stable pour la restauration, résolue par la plateforme à chaque démarrage.
    pub fn with_antivirus_root(mut self, profile: Option<PathBuf>) -> Self {
        self.antivirus_root = profile.and_then(|p| crate::safefs::canonical_root(&p).ok());
        // Une ancienne installation Apple peut apparaître comme reste d’application.
        // Protéger également les parents, même si Backup n'existe pas encore.
        if let Some(home) = &self.antivirus_root {
            self.protected.push(home.join("Apple").join("MobileSync"));
        }
        if let Some(roaming) = self
            .roots
            .roaming_app_data
            .as_deref()
            .and_then(|p| crate::safefs::canonical_root(p).ok())
        {
            self.protected
                .push(roaming.join("Apple Computer").join("MobileSync"));
        }
        self
    }

    pub fn antivirus_allowed(&self, file: &PersonalFile, settings: &Settings) -> bool {
        self.antivirus_root.as_ref() == Some(&file.root)
            && is_within(&file.root, &file.path)
            && self.personal_allowed(&file.path)
            && !self.personal_skipped(&file.path, settings)
    }

    /// Toujours en quarantaine, indépendamment des préférences de nettoyage.
    pub fn quarantine_detections(
        &self,
        files: &[PersonalFile],
        settings: &Settings,
    ) -> Result<CleanupOutcome, EngineError> {
        if files.is_empty() {
            return Err(EngineError::EmptySelection);
        }
        let _guard = self.begin_op()?;
        let mut items = Vec::new();
        for file in files {
            if !self.antivirus_allowed(file, settings) {
                return Err(EngineError::Unsupported);
            }
            items.push(item_of(items.len(), "clamav_profile", file));
        }
        let bytes = files.iter().map(|f| f.expected.size).sum();
        self.execute(
            items,
            vec![],
            bytes,
            DeletionMode::Quarantine,
            &mut Watch::silent(),
        )
    }

    /// Dossier ou fichier à ignorer en cherchant des doublons : protégé ou exclu par l'utilisateur.
    pub fn personal_skipped(&self, path: &Path, settings: &Settings) -> bool {
        is_protected(&self.protected, path)
            || is_protected(self.personal_protected.as_deref().unwrap_or(&[]), path)
            || settings.excluded_paths.iter().any(|x| is_within(x, path))
    }

    /// Ce fichier personnel peut-il être mis à la Corbeille d'ici ?
    pub fn personal_allowed(&self, path: &Path) -> bool {
        if path.ancestors().any(|p| {
            p.file_name()
                .is_some_and(|n| n.eq_ignore_ascii_case("MobileSync"))
        }) {
            return false;
        }
        self.mutation_enabled
            && !is_protected(&self.protected, path)
            && self
                .personal_protected
                .as_ref()
                .is_some_and(|p| !is_protected(p, path))
    }

    /// Dossiers du système et des applications, interdits à `recycle_personal`. Tant qu'ils ne sont
    /// pas fournis (ou illisibles), aucun fichier personnel n'est touché.
    pub fn with_personal_protected(mut self, dirs: std::io::Result<Vec<PathBuf>>) -> Self {
        self.personal_protected = dirs
            .and_then(|d| resolve_protected(&d))
            .inspect_err(|e| eprintln!("cleanpeak: dossiers protégés illisibles : {e}"))
            .ok()
            .filter(|d| !d.is_empty());
        self
    }

    pub fn with_app_check(mut self, f: AppRunning) -> Self {
        self.app_running = f;
        self
    }

    /// Réservé aux tests : raccourcit la validité d'un plan.
    #[doc(hidden)]
    pub fn set_ttl_for_tests(&mut self, ttl: Duration) {
        self.ttl = ttl;
    }

    pub fn mutation_enabled(&self) -> bool {
        self.mutation_enabled
    }

    pub fn quarantine(&self) -> &Quarantine {
        &self.quarantine
    }

    pub fn history(&self) -> &History {
        &self.history
    }

    /// Verrou d'opération : une seule analyse / nettoyage / restauration à la fois, et aucune
    /// pendant l'installation d'une mise à jour.
    fn begin_op(&self) -> Result<std::sync::MutexGuard<'_, ()>, EngineError> {
        let guard = self.op_lock.try_lock().map_err(|_| EngineError::Busy)?;
        if self.frozen.load(std::sync::atomic::Ordering::SeqCst) {
            return Err(EngineError::Busy);
        }
        Ok(guard)
    }

    /// Avant d'installer une mise à jour : attend qu'aucune opération ne tourne (sinon `Busy`),
    /// puis interdit d'en démarrer une nouvelle jusqu'à `unfreeze` (échec de l'installation).
    pub fn freeze(&self) -> Result<(), EngineError> {
        let _guard = self.op_lock.try_lock().map_err(|_| EngineError::Busy)?;
        // Déjà gelé par une installation en cours : un second gel (donc un second dégel qui
        // lèverait le premier) est refusé (revue Codex E17).
        if self.frozen.swap(true, std::sync::atomic::Ordering::SeqCst) {
            return Err(EngineError::Busy);
        }
        Ok(())
    }

    pub fn unfreeze(&self) {
        self.frozen
            .store(false, std::sync::atomic::Ordering::SeqCst);
    }

    /// Analyse en lecture seule. Remplace (et invalide) toute session précédente.
    pub fn scan(
        &self,
        settings: &Settings,
        cancel: &AtomicBool,
        progress: &mut dyn FnMut(ScanProgress),
    ) -> Result<ScanReport, EngineError> {
        // Pas d'analyse pendant un nettoyage ou une restauration.
        let _guard = self.begin_op()?;
        let started_at = now_secs();
        let ctx = ScanContext {
            roots: &self.roots,
            excluded: &settings.excluded_paths,
            protected: &self.protected,
            now: started_at,
            cancel,
        };
        let session_id = random_id();
        // Identifiants de fichiers propres à CE plan (préfixe aléatoire) : un identifiant d'une
        // analyse précédente ne peut jamais désigner un fichier de celle-ci (audit Codex E6).
        let id_prefix = random_id();
        let mut records = HashMap::new();
        let mut candidates = vec![];
        let mut views = vec![];
        let mut skipped = vec![];
        let mut total = 0u64;
        let count = self.rules.len();
        for (i, rule) in self.rules.iter().enumerate() {
            if settings.disabled_rules.iter().any(|d| d == rule.id) {
                let mut v = scan_rule_disabled(rule);
                v.status = crate::model::RuleStatus::Disabled;
                views.push(v);
                continue;
            }
            let rs = scan_rule(rule, &ctx, progress, i, count);
            for rec in rs.records {
                let id = format!("c{id_prefix}-{}", records.len());
                total += rec.expected.size;
                candidates.push(CandidateView {
                    id: id.clone(),
                    rule_id: rec.rule_id.into(),
                    display_path: rec.display_path.clone(),
                    size: rec.expected.size,
                    modified: rec.expected.modified,
                });
                records.insert(id, rec);
            }
            skipped.extend(rs.skipped);
            views.push(rs.view);
        }
        let cancelled = cancel.load(std::sync::atomic::Ordering::Relaxed);
        let report = ScanReport {
            contract: CONTRACT_VERSION,
            session_id: session_id.clone(),
            started_at,
            finished_at: now_secs(),
            cancelled,
            rules: views,
            candidates,
            total_bytes: total,
            skipped: count_skips(skipped),
            expires_in_secs: self.ttl.as_secs(),
        };
        // Une analyse annulée ne produit pas de plan exécutable.
        let mut slot = self.session.lock().unwrap_or_else(|p| p.into_inner());
        *slot = if cancelled {
            None
        } else {
            Some(Session {
                id: session_id,
                created: Instant::now(),
                records,
            })
        };
        let _ = self.history.append(&HistoryEntry {
            id: report.session_id.clone(),
            at: started_at,
            kind: OpKind::Scan,
            status: if cancelled {
                OpStatus::Cancelled
            } else {
                OpStatus::Ok
            },
            files: report.candidates.len() as u64,
            bytes_selected: total,
            bytes_moved: 0,
            bytes_freed: 0,
            skipped: vec![],
            error: None,
            mode: None,
        });
        Ok(report)
    }

    /// Chemins des éléments que l'utilisateur veut ignorer désormais. Tout ou rien : un identifiant
    /// inconnu, ou une autre analyse, refuse la demande.
    pub fn candidate_paths(
        &self,
        session_id: &str,
        ids: &[String],
    ) -> Result<Vec<PathBuf>, EngineError> {
        let slot = self.session.lock().unwrap_or_else(|p| p.into_inner());
        let session = slot
            .as_ref()
            .filter(|s| s.id == session_id)
            .ok_or(EngineError::PlanInvalid)?;
        ids.iter()
            .map(|id| session.records.get(id).map(|r| r.path.clone()))
            .collect::<Option<_>>()
            .ok_or(EngineError::PlanInvalid)
    }

    /// Déplace en quarantaine les candidats choisis. La session est consommée,
    /// qu'il y ait succès ou non : un plan ne s'exécute qu'une fois.
    pub fn clean(
        &self,
        session_id: &str,
        ids: &[String],
        settings: &Settings,
        mode: DeletionMode,
    ) -> Result<CleanupOutcome, EngineError> {
        self.clean_watched(session_id, ids, settings, mode, &mut |_| true)
    }

    /// `clean`, en disant où il en est après chaque fichier. `tell` renvoie `false` pour arrêter :
    /// les fichiers pas encore traités restent alors en place (`Stopped`).
    pub fn clean_watched(
        &self,
        session_id: &str,
        ids: &[String],
        settings: &Settings,
        mode: DeletionMode,
        tell: &mut dyn FnMut(&[CleanStep]) -> bool,
    ) -> Result<CleanupOutcome, EngineError> {
        if !self.mutation_enabled {
            return Err(EngineError::Unsupported);
        }
        let _guard = self.begin_op()?;
        let session = {
            let mut slot = self.session.lock().unwrap_or_else(|p| p.into_inner());
            match slot.as_ref() {
                Some(s) if s.id == session_id => slot.take().expect("présent"),
                _ => return Err(EngineError::PlanInvalid),
            }
        };
        if session.created.elapsed() > self.ttl {
            return Err(EngineError::PlanExpired);
        }
        let unique: HashSet<&String> = ids.iter().collect();
        if unique.is_empty() {
            return Err(EngineError::EmptySelection);
        }
        let mut selected = vec![];
        for id in &unique {
            // Un identifiant inconnu rend toute la demande incohérente.
            let rec = session.records.get(*id).ok_or(EngineError::PlanInvalid)?;
            selected.push(rec.clone());
        }
        // Règle par règle : l'avancement affiché finit une ligne avant de passer à la suivante.
        let rank = |id: &str| self.rules.iter().position(|r| r.id == id);
        selected.sort_by_cached_key(|r| (rank(r.rule_id), r.path.clone()));
        let mut watch = Watch::new(selected.iter().map(|r| r.rule_id), tell);

        let ctx = ScanContext {
            roots: &self.roots,
            excluded: &settings.excluded_paths,
            protected: &self.protected,
            now: now_secs(),
            cancel: &AtomicBool::new(false),
        };
        let mut skipped = vec![];
        let mut items = vec![];
        let bytes_selected: u64 = selected.iter().map(|r| r.expected.size).sum();
        let mut open_apps: HashMap<&str, bool> = HashMap::new();
        for rec in &selected {
            if watch.stopped {
                skipped.push(SkipReason::Stopped);
                continue;
            }
            let check = self
                .rules
                .iter()
                .find(|r| r.id == rec.rule_id)
                .ok_or(SkipReason::Changed)
                .and_then(|rule| {
                    if settings.disabled_rules.iter().any(|d| d == rule.id) {
                        Err(SkipReason::Excluded)
                    } else if !rule.closed_apps.is_empty()
                        && *open_apps
                            .entry(rule.id)
                            .or_insert_with(|| (self.app_running)(rule.closed_apps))
                    {
                        Err(SkipReason::AppRunning)
                    } else {
                        revalidate(rule, rec, &ctx)
                    }
                });
            match check {
                Ok(()) => items.push(Item {
                    n: items.len() as u32,
                    rule_id: rec.rule_id.into(),
                    root: rec.root.clone(),
                    original: rec.path.clone(),
                    size: rec.expected.size,
                    modified: rec.expected.modified,
                    identity: rec.expected.identity,
                    precise_mtime: rec.expected.precise_mtime,
                    birth: rec.expected.birth,
                    inventory: None,
                    status: ItemStatus::Pending,
                }),
                Err(r) => {
                    watch.note(rec.rule_id, None);
                    skipped.push(r);
                }
            }
        }

        // Dernier contrôle après la revalidation, avant même le premier fichier.
        if !watch.stopped && watch.tell.as_mut().is_some_and(|tell| !tell(&watch.steps)) {
            watch.stopped = true;
        }
        self.execute(items, skipped, bytes_selected, mode, &mut watch)
    }

    /// « Vider la quarantaine » : seulement les éléments affichés et confirmés (opération +
    /// numéro) ; un élément arrivé après l'affichage, même dans une opération listée, n'est
    /// jamais emporté (revue Codex C5).
    pub fn purge_items(&self, items: &[(String, u32)]) -> Result<PurgeOutcome, EngineError> {
        let wanted: HashSet<(&str, u32)> = items.iter().map(|(o, n)| (o.as_str(), *n)).collect();
        self.purge_with(
            &|m, it| wanted.contains(&(m.operation_id.as_str(), it.n)),
            &|| true,
        )
    }

    /// Purge automatique : opérations entrées en quarantaine depuis au moins `days` jours (jamais
    /// zéro) ET après `since`, date à laquelle l'utilisateur a activé la purge automatique : ce
    /// qui était en quarantaine avant ce choix n'est jamais purgé automatiquement (revue Codex
    /// 3, C2). Une date absente ou future bloque. `keep_going` est relu avant chaque fichier.
    pub fn purge_expired(
        &self,
        days: std::num::NonZeroU32,
        since: i64,
        keep_going: &dyn Fn() -> bool,
    ) -> Result<PurgeOutcome, EngineError> {
        self.purge_expired_at(days, since, now_secs(), keep_going)
    }

    /// `purge_expired` avec une horloge donnée (tests).
    pub fn purge_expired_at(
        &self,
        days: std::num::NonZeroU32,
        since: i64,
        now: i64,
        keep_going: &dyn Fn() -> bool,
    ) -> Result<PurgeOutcome, EngineError> {
        let min = i64::from(days.get()) * 86_400;
        self.purge_with(
            &|m, it| {
                !it.backup()
                    && m.created_at > 0
                    && since > 0
                    && m.created_at >= since
                    && m.created_at <= now
                    && now - m.created_at >= min
            },
            keep_going,
        )
    }

    fn purge_with(
        &self,
        eligible: &dyn Fn(&crate::quarantine::Manifest, &Item) -> bool,
        keep_going: &dyn Fn() -> bool,
    ) -> Result<PurgeOutcome, EngineError> {
        if !self.mutation_enabled {
            return Err(EngineError::Unsupported);
        }
        let _guard = self.begin_op()?;
        let out = self
            .quarantine
            .purge(eligible, keep_going, now_secs())
            .map_err(|e| EngineError::Io(e.to_string()))?;
        if out.purged > 0 || !out.failed.is_empty() || out.warning.is_some() {
            let failed: u64 = out.failed.iter().map(|f| f.count).sum();
            let _ = self.history.append(&HistoryEntry {
                id: operation_id(),
                at: now_secs(),
                kind: OpKind::Purge,
                status: if out.warning.is_some() || (failed > 0 && out.purged > 0) {
                    OpStatus::Partial
                } else if out.purged == 0 {
                    OpStatus::Failed
                } else {
                    OpStatus::Ok
                },
                files: out.purged,
                bytes_selected: out.bytes_purged,
                bytes_moved: 0,
                bytes_freed: out.bytes_purged,
                skipped: out.failed.clone(),
                error: out.warning.clone(),
                mode: None,
            });
        }
        Ok(out)
    }

    pub fn restore(
        &self,
        operation_id: &str,
        only: Option<&[u32]>,
    ) -> Result<crate::model::RestoreOutcome, EngineError> {
        if !self.mutation_enabled {
            return Err(EngineError::Unsupported);
        }
        let _guard = self.begin_op()?;
        let plan = self
            .quarantine
            .load(operation_id)
            .map_err(|e| EngineError::Io(e.to_string()))?;
        if plan.items.iter().any(Item::backup) && (self.app_running)(crate::backup::SYNC) {
            return Err(EngineError::Busy);
        }
        let out = self
            .quarantine
            .restore(operation_id, only, &|rule_id: &str| {
                if let Some(root) = self.tool_root(rule_id) {
                    return Some(root);
                }
                if rule_id == "clamav_profile" {
                    return self.antivirus_root.clone();
                }
                if let Some(r) = self.leftover_roots.iter().find(|r| r.id == rule_id) {
                    return Some(r.path.clone());
                }
                let rule = self.rules.iter().find(|r| r.id == rule_id)?;
                self.roots.resolve(rule.root)
            })
            .map_err(|e| EngineError::Io(e.to_string()))?;
        let failed: u64 = out.failed.iter().map(|s| s.count).sum();
        let _ = self.history.append(&HistoryEntry {
            id: operation_id.into(),
            at: now_secs(),
            kind: OpKind::Restore,
            status: if failed == 0 {
                OpStatus::Ok
            } else if out.restored == 0 {
                OpStatus::Failed
            } else {
                OpStatus::Partial
            },
            files: out.restored,
            bytes_selected: 0,
            bytes_moved: 0,
            bytes_freed: 0,
            skipped: out.failed.clone(),
            error: None,
            mode: None,
        });
        Ok(out)
    }

    pub fn rules(&self) -> &[Rule] {
        &self.rules
    }
}

fn scan_rule_disabled(rule: &Rule) -> crate::model::RuleView {
    crate::model::RuleView {
        id: rule.id.into(),
        version: rule.version,
        category: rule.category,
        risk: rule.risk,
        label_key: rule.label_key(),
        reason_key: rule.reason_key(),
        min_age_days: rule.min_age_days,
        root_display: Roots::display(rule.root),
        status: crate::model::RuleStatus::Disabled,
    }
}
