//! Contrats de données partagés entre le moteur, les adaptateurs et l'interface.
//!
//! Toute structure qui traverse l'IPC est ici, sérialisable, et versionnée par
//! [`CONTRACT_VERSION`]. L'interface ne reçoit jamais de chemin qu'elle pourrait
//! renvoyer pour déclencher une mutation : seulement des identifiants opaques.

use serde::{Deserialize, Serialize};

/// Version des contrats IPC. À incrémenter à chaque changement incompatible.
pub const CONTRACT_VERSION: u32 = 3;

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Hash)]
#[serde(rename_all = "snake_case")]
pub enum Risk {
    /// Données reconstruites automatiquement par le système ou l'application.
    Low,
    /// Données jetables mais utiles au diagnostic (rapports de plantage…).
    Medium,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Hash)]
#[serde(rename_all = "snake_case")]
pub enum Category {
    TempFiles,
    AppCaches,
    CrashReports,
    BrowserCaches,
    /// Historique et cookies : jamais cochés d'avance.
    BrowserTraces,
    Logs,
}

/// Identité physique d'un fichier : survit à un renommage sur le même volume.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct FileIdentity {
    pub volume: u64,
    pub index: u64,
}

/// Métadonnées relevées sans suivre de lien.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct FileFacts {
    pub identity: FileIdentity,
    pub size: u64,
    /// Secondes depuis l'époque Unix ; `None` si le système ne la fournit pas.
    pub modified: Option<i64>,
    pub links: u32,
    pub kind: FileKind,
    /// Date de modification précise (ns sous Unix, unités de 100 ns sous Windows).
    pub precise_mtime: Option<i64>,
    /// Date de création (Windows, unités de 100 ns) ; `None` ailleurs.
    pub birth: Option<i64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FileKind {
    Regular,
    Directory,
    /// Lien, jonction, point de montage, espace réservé nuagique, périphérique…
    Special,
}

/// Un fichier proposé au nettoyage, tel que l'interface le voit.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct CandidateView {
    /// Identifiant opaque, valable pour la session d'analyse uniquement.
    pub id: String,
    pub rule_id: String,
    /// Chemin relatif à la racine de la règle, pour affichage seulement.
    pub display_path: String,
    pub size: u64,
    pub modified: Option<i64>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct RuleView {
    pub id: String,
    pub version: u32,
    pub category: Category,
    pub risk: Risk,
    /// Clé de traduction du libellé et de la justification.
    pub label_key: String,
    pub reason_key: String,
    pub min_age_days: u32,
    /// Racine résolue, pour affichage (ex. `%LOCALAPPDATA%\D3DSCache`).
    pub root_display: String,
    pub status: RuleStatus,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "snake_case", tag = "kind")]
pub enum RuleStatus {
    Scanned {
        files: u64,
        bytes: u64,
        truncated: bool,
    },
    /// Dossier absent : rien à nettoyer, ce n'est pas une erreur.
    RootMissing,
    Unsupported,
    Disabled,
    Failed {
        message: String,
    },
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct ScanReport {
    pub contract: u32,
    pub session_id: String,
    pub started_at: i64,
    pub finished_at: i64,
    pub cancelled: bool,
    pub rules: Vec<RuleView>,
    pub candidates: Vec<CandidateView>,
    pub total_bytes: u64,
    /// Fichiers ignorés pendant l'analyse, par raison.
    pub skipped: Vec<SkipCount>,
    /// Durée de validité du plan, en secondes.
    pub expires_in_secs: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct SkipCount {
    pub reason: SkipReason,
    pub count: u64,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
#[serde(rename_all = "snake_case")]
pub enum SkipReason {
    TooRecent,
    Special,
    HardLinked,
    AccessDenied,
    Locked,
    Excluded,
    Changed,
    OutsideRoot,
    OtherVolume,
    Vanished,
    LimitReached,
    Unsupported,
    IoError,
    /// Le renommage a peut-être eu lieu mais n'a pas pu être confirmé : l'élément reste suivi
    /// (`Unresolved`) et sera réconcilié, jamais oublié (audit Codex E3).
    Uncertain,
    /// L'application à qui appartient ce cache est ouverte : à fermer avant de nettoyer.
    AppRunning,
    /// Dernier exemplaire intact d'un groupe de doublons : jamais retiré.
    LastCopy,
    /// Dossier du système, d'une application ou de CleanPeak.
    Protected,
    /// L'utilisateur a arrêté le nettoyage avant ce fichier : il n'a pas été touché.
    Stopped,
}

/// Avancement réel d'un nettoyage pour une règle : fichiers demandés, déjà traités (retirés ou
/// laissés en place) et octets effectivement retirés.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct CleanStep {
    pub rule_id: String,
    pub total: u64,
    pub seen: u64,
    pub moved: u64,
    pub bytes: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct ScanProgress {
    pub rule_id: String,
    pub rule_index: usize,
    pub rule_count: usize,
    pub files_seen: u64,
    pub candidates: u64,
    pub bytes: u64,
    /// Dossier en cours de parcours, relatif à la racine de la règle (deux derniers
    /// composants au plus). Affiché tel quel pour montrer le travail réel.
    pub current: Option<String>,
}

/// Ce que devient un fichier nettoyé. Choisi par l'utilisateur (Réglages) et transmis
/// explicitement avec la demande : un réglage modifié entre la confirmation et l'exécution ne
/// transforme jamais une quarantaine confirmée en suppression définitive.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum DeletionMode {
    /// Déplacé dans la quarantaine de l'application, restaurable, purgé plus tard.
    #[default]
    Quarantine,
    /// Supprimé définitivement, tout de suite.
    Permanent,
    /// Envoyé dans la Corbeille Windows (restaurable depuis l'Explorateur).
    RecycleBin,
}

/// Résultat d'une purge de la quarantaine (manuelle ou automatique).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
pub struct PurgeOutcome {
    pub purged: u64,
    pub bytes_purged: u64,
    pub failed: Vec<SkipCount>,
    pub warning: Option<String>,
}

/// Résultat d'un nettoyage. Les trois tailles sont distinctes par construction.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct CleanupOutcome {
    pub contract: u32,
    pub operation_id: String,
    /// Mode réellement appliqué : `moved` / `bytes_moved` comptent les fichiers traités dans ce
    /// mode (mis en quarantaine, supprimés ou envoyés à la Corbeille).
    #[serde(default)]
    pub mode: DeletionMode,
    pub requested: u64,
    pub moved: u64,
    /// Octets détectés à l'analyse pour la sélection.
    pub bytes_selected: u64,
    /// Octets effectivement déplacés en quarantaine.
    pub bytes_moved: u64,
    /// Octets réellement libérés sur le disque : la taille des fichiers supprimés définitivement.
    /// 0 en quarantaine et en Corbeille (les fichiers restent sur le même volume).
    pub bytes_freed: u64,
    pub skipped: Vec<SkipCount>,
    /// Incident non bloquant à signaler (journal non écrit…).
    pub warning: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct RestoreOutcome {
    pub operation_id: String,
    pub restored: u64,
    pub renamed_on_collision: u64,
    pub failed: Vec<SkipCount>,
    pub warning: Option<String>,
}

/// Erreur renvoyée à l'interface : un code stable et un message lisible.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct IpcError {
    pub code: String,
    pub message: String,
}

pub fn now_secs() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

pub fn count_skips(reasons: impl IntoIterator<Item = SkipReason>) -> Vec<SkipCount> {
    let mut map = std::collections::BTreeMap::<SkipReason, u64>::new();
    for r in reasons {
        *map.entry(r).or_default() += 1;
    }
    map.into_iter()
        .map(|(reason, count)| SkipCount { reason, count })
        .collect()
}
