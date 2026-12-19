//! Contrats de la couche plateforme (propriétaire : Claude principal). Toute valeur
//! inconnue est `None` ou un état explicite, jamais un zéro inventé.

use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Capabilities {
    pub os: String,
    /// Nettoyage (déplacement en quarantaine) disponible.
    pub cleanup: bool,
    pub apps: bool,
    pub startup: bool,
    pub security: bool,
    pub panels: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct SystemSnapshot {
    pub os_name: Option<String>,
    pub os_version: Option<String>,
    pub cpu_brand: Option<String>,
    pub cpu_cores: Option<u32>,
    /// Utilisation globale en %, mesurée sur un intervalle ; `None` au premier échantillon.
    pub cpu_percent: Option<f32>,
    pub memory_total: Option<u64>,
    pub memory_used: Option<u64>,
    pub disks: Vec<DiskInfo>,
    pub battery: Option<BatteryInfo>,
    pub uptime_secs: Option<u64>,
    pub sampled_at: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct DiskInfo {
    /// Point de montage ou lettre (`C:\`).
    pub mount: String,
    pub label: Option<String>,
    pub file_system: Option<String>,
    pub total: u64,
    pub available: u64,
    pub removable: bool,
    /// Volume système (celui de Windows).
    pub is_system: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct BatteryInfo {
    pub percent: Option<u8>,
    pub charging: Option<bool>,
    pub on_ac: Option<bool>,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AppSource {
    MachineX64,
    MachineX86,
    User,
    /// Application du Microsoft Store (paquet MSIX de l'utilisateur).
    Store,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct InstalledApp {
    /// Clé stable (source + nom de sous-clé), pour l'affichage et le tri.
    pub id: String,
    pub name: String,
    pub publisher: Option<String>,
    pub version: Option<String>,
    /// AAAAMMJJ tel que fourni par l'installateur, s'il est valide.
    pub install_date: Option<String>,
    /// `EstimatedSize` déclaré par l'installateur (non vérifié), en octets.
    pub estimated_size: Option<u64>,
    pub source: AppSource,
    /// Pourquoi CleanPeak ne peut pas lancer la désinstallation ; `None` = possible.
    #[serde(default)]
    pub uninstall_blocked: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum StartupSource {
    RunUser,
    RunMachine,
    RunMachine32,
    StartupFolderUser,
    StartupFolderCommon,
    /// Tâche planifiée déclenchée au démarrage ou à l'ouverture de session.
    Task,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct StartupEntry {
    pub id: String,
    pub name: String,
    /// Commande ou cible, pour affichage uniquement : jamais exécutée.
    pub command: String,
    pub source: StartupSource,
    /// D'après `StartupApproved` ; `None` si l'état n'est pas déterminable.
    pub enabled: Option<bool>,
    /// Le programme visé n'existe plus. `None` : impossible de l'affirmer.
    #[serde(default)]
    pub broken: Option<bool>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct SecurityStatus {
    /// Antivirus déclarés au Centre de sécurité (Defender ou tiers).
    pub antivirus: Vec<AntivirusProduct>,
    pub defender: Option<DefenderStatus>,
    pub firewall: Vec<FirewallProfile>,
    /// Ce qui n'a pas pu être lu, en clair.
    pub errors: Vec<String>,
    pub checked_at: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct AntivirusProduct {
    pub name: String,
    pub enabled: Option<bool>,
    pub up_to_date: Option<bool>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct DefenderStatus {
    pub antivirus_enabled: Option<bool>,
    pub realtime_enabled: Option<bool>,
    pub signature_age_days: Option<u32>,
    pub quick_scan_age_days: Option<u32>,
    pub signature_version: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct FirewallProfile {
    pub name: String,
    pub enabled: Option<bool>,
}

/// Contenu de la Corbeille de Windows (tous les lecteurs, utilisateur courant).
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct RecycleBin {
    pub items: u64,
    pub bytes: u64,
}

/// Résultat d'une analyse rapide de Microsoft Defender.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct DefenderScan {
    pub cancelled: bool,
    pub threats: Vec<DefenderThreat>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct DefenderThreat {
    pub name: String,
    /// Toujours présente ; sinon Defender l'a traitée.
    pub active: bool,
}

/// Panneaux système que l'interface peut ouvrir. Liste fermée : aucune URI libre.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SystemPanel {
    InstalledApps,
    StartupApps,
    WindowsSecurity,
    StorageSettings,
    RecycleBin,
    BatteryUsage,
    WindowsUpdate,
    AsusSupport,
    AsusFa506iu,
}

#[derive(Debug, thiserror::Error, PartialEq)]
pub enum PlatformError {
    #[error("non pris en charge sur ce système")]
    Unsupported,
    #[error("{0}")]
    Failed(String),
}
