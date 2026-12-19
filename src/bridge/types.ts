// Contrats IPC, miroir de crates/core/src/model.rs et crates/platform/src/types.rs.
// CONTRACT_VERSION = 1.

export type Risk = "low" | "medium";
export type Category = "temp_files" | "app_caches" | "crash_reports" | "browser_caches" | "browser_traces" | "logs";

export type SkipReason =
  | "too_recent"
  | "special"
  | "hard_linked"
  | "access_denied"
  | "locked"
  | "excluded"
  | "changed"
  | "outside_root"
  | "other_volume"
  | "vanished"
  | "limit_reached"
  | "unsupported"
  | "io_error"
  | "uncertain"
  | "app_running"
  | "last_copy"
  | "protected"
  | "stopped";

/** Ce que devient un fichier nettoyé (Réglages). */
export type DeletionMode = "quarantine" | "permanent" | "recycle_bin";

export interface PurgeOutcome {
  purged: number;
  bytes_purged: number;
  failed: SkipCount[];
  warning: string | null;
}

export interface SkipCount {
  reason: SkipReason;
  count: number;
}

export type RuleStatus =
  | { kind: "scanned"; files: number; bytes: number; truncated: boolean }
  | { kind: "root_missing" }
  | { kind: "unsupported" }
  | { kind: "disabled" }
  | { kind: "failed"; message: string };

export interface RuleView {
  id: string;
  version: number;
  category: Category;
  risk: Risk;
  label_key: string;
  reason_key: string;
  min_age_days: number;
  root_display: string;
  status: RuleStatus;
}

export interface CandidateView {
  id: string;
  rule_id: string;
  display_path: string;
  size: number;
  modified: number | null;
}

export interface ScanReport {
  contract: number;
  session_id: string;
  started_at: number;
  finished_at: number;
  cancelled: boolean;
  rules: RuleView[];
  candidates: CandidateView[];
  total_bytes: number;
  skipped: SkipCount[];
  expires_in_secs: number;
}

/** Avancement réel d'un nettoyage, une entrée par règle du moteur. */
export interface CleanStep {
  rule_id: string;
  total: number;
  seen: number;
  moved: number;
  bytes: number;
}

export interface ScanProgress {
  rule_id: string;
  rule_index: number;
  rule_count: number;
  files_seen: number;
  candidates: number;
  bytes: number;
  /** Dossier en cours, relatif à la racine de la règle (deux composants au plus). */
  current: string | null;
}

export interface CleanupOutcome {
  contract: number;
  operation_id: string;
  mode: DeletionMode;
  requested: number;
  moved: number;
  bytes_selected: number;
  bytes_moved: number;
  bytes_freed: number;
  skipped: SkipCount[];
  warning: string | null;
}

export interface RestoreOutcome {
  operation_id: string;
  restored: number;
  renamed_on_collision: number;
  failed: SkipCount[];
  warning: string | null;
}

export interface ItemView {
  n: number;
  rule_id: string;
  original: string;
  size: number;
  status: "moved" | "restored" | "unresolved" | "restore_failed" | "purged";
}

export interface OperationView {
  operation_id: string;
  created_at: number;
  in_quarantine: number;
  bytes_in_quarantine: number;
  restored: number;
  unresolved: number;
  purged: number;
  items: ItemView[];
}

export interface QuarantineList {
  operations: OperationView[];
  invalid_manifests: number;
}

export interface HistoryEntry {
  id: string;
  at: number;
  kind: "scan" | "cleanup" | "restore" | "recovery" | "purge" | "empty_bin" | "registry" | "system_cleanup";
  status: "ok" | "partial" | "failed" | "cancelled";
  files: number;
  bytes_selected: number;
  bytes_moved: number;
  bytes_freed: number;
  skipped: SkipCount[];
  error: string | null;
  mode?: DeletionMode;
}

export interface HistoryPage {
  entries: HistoryEntry[];
  corrupt_lines: number;
}

export interface Capabilities {
  os: string;
  cleanup: boolean;
  apps: boolean;
  startup: boolean;
  security: boolean;
  panels: boolean;
}

export interface UpdateCheck {
  current: string;
  /** null : l'application est à jour. */
  available: { version: string; notes: string | null; date: string | null } | null;
}

export interface UpdateProgress {
  downloaded: number;
  /** null : taille inconnue, affichage indéterminé. */
  total: number | null;
}

export interface AppInfo {
  version: string;
  contract: number;
  capabilities: Capabilities;
  engine_error: string | null;
  prefs_warning: string | null;
  locale: string | null;
  theme: string | null;
}

export interface DiskInfo {
  mount: string;
  label: string | null;
  file_system: string | null;
  total: number;
  available: number;
  removable: boolean;
  is_system: boolean;
}

export interface BatteryInfo {
  percent: number | null;
  charging: boolean | null;
  on_ac: boolean | null;
}

export interface SystemSnapshot {
  os_name: string | null;
  os_version: string | null;
  cpu_brand: string | null;
  cpu_cores: number | null;
  cpu_percent: number | null;
  memory_total: number | null;
  memory_used: number | null;
  disks: DiskInfo[];
  battery: BatteryInfo | null;
  uptime_secs: number | null;
  sampled_at: number;
}

export interface Hardware {
  drives: { name: string; health: "healthy" | "warning" | "unhealthy" | "unknown" }[];
  /** Part de la capacité d'origine encore disponible ; `null` sans batterie lisible. */
  battery_percent: number | null;
  errors: string[];
}

export interface InstalledApp {
  id: string;
  name: string;
  publisher: string | null;
  version: string | null;
  install_date: string | null;
  estimated_size: number | null;
  source: "machine_x64" | "machine_x86" | "user" | "store";
  /** Motif si l'application ne peut pas être désinstallée d'ici. */
  uninstall_blocked?: string | null;
}

export interface AppUpdate {
  id: string;
  name: string;
  version: string;
  available: string;
}
export interface AppUpdates {
  /** winget est présent sur ce PC. */
  supported: boolean;
  list: AppUpdate[];
  unreadable: number;
}
export interface AppUpgrade {
  ok: boolean;
  detail: "completed" | "reboot" | "in_use" | "busy" | "disk_full" | "no_network" | "refused" | "not_applicable" | "mismatch" | "old_version" | "download" | "unsafe" | "installer" | "reboot_first" | "memory" | "admin" | "policy" | "dependency" | "already" | "pinned" | "failed";
  code: number | null;
}

export interface AppRemoval {
  removed: boolean;
  scan_id: string | null;
  leftovers: { id: number; display_path: string; bytes: number; files: number }[];
  /** Clés laissées dans `HKCU\Software` ; désignées par leur rang. */
  registry: string[];
  leftovers_error: string | null;
}

export interface LeftoversDone {
  outcome: CleanupOutcome | null;
  registry_removed: number;
  registry_failed: string[];
}

/** Corbeille de Windows, tous les lecteurs. */
export interface RecycleBin {
  items: number;
  bytes: number;
}

export interface DefenderScan {
  cancelled: boolean;
  threats: { name: string; active: boolean }[];
}

export interface StartupEntry {
  id: string;
  name: string;
  command: string;
  source:
    | "run_user"
    | "run_machine"
    | "run_machine32"
    | "startup_folder_user"
    | "startup_folder_common"
    | "task";
  enabled: boolean | null;
  /** Le programme visé n'existe plus ; `null` : impossible de l'affirmer. */
  broken: boolean | null;
}

export interface SecurityStatus {
  antivirus: { name: string; enabled: boolean | null; up_to_date: boolean | null }[];
  defender: {
    antivirus_enabled: boolean | null;
    realtime_enabled: boolean | null;
    signature_age_days: number | null;
    quick_scan_age_days: number | null;
    signature_version: string | null;
  } | null;
  firewall: { name: string; enabled: boolean | null }[];
  errors: string[];
  checked_at: number;
}

export type SystemPanel =
  | "windows_update" | "asus_support" | "asus_fa506iu"
  | "installed_apps"
  | "startup_apps"
  | "windows_security"
  | "storage_settings"
  | "recycle_bin"
  | "battery_usage";

export interface StorageSummary {
  scan_id: string;
  root_display: string;
  root_id: number;
  total_bytes: number;
  files: number;
  dirs: number;
  skipped_special: number;
  unreadable: number;
  truncated: boolean;
  cancelled: boolean;
  duration_ms: number;
}

export interface NodeView {
  id: number;
  name: string;
  size: number;
  files: number;
  has_children: boolean;
}

export interface StorageLevel {
  crumbs: NodeView[];
  children: NodeView[];
  own_files_bytes: number;
  own_files_count: number;
}

export interface FileView {
  id: number;
  name: string;
  folder: string;
  size: number;
  modified: number | null;
  /** Peut être mis à la Corbeille depuis l'application. */
  removable: boolean;
}

export interface FolderFiles {
  files: FileView[];
  /** Site d'origine de chaque téléchargement, quand Windows l'a noté ; même ordre que `files`. */
  sources: (string | null)[];
  partial: boolean;
}

export interface DuplicateReport {
  scan_id: string;
  root_display: string;
  /** `size` : un exemplaire. `files` : celui à garder d'abord (le plus ancien ; images similaires : la plus lourde). */
  groups: { size: number; files: FileView[] }[];
  wasted_bytes: number;
  total_groups: number;
  unreadable: number;
  truncated: boolean;
  cancelled: boolean;
}

export interface PersonalTrash {
  outcome: CleanupOutcome;
  /** Fichiers qui ne sont plus à leur place, constaté sur le disque. */
  gone: number[];
}

export interface RuleInfo {
  id: string;
  risk: Risk;
  category: Category;
  min_age_days: number;
  root_display: string;
}

export type AlertKind = "external" | "memory" | "frozen" | "bluetooth" | "disk_full" | "bin_full" | "reminder" | "drive_failing" | "protection_off";
export type ExplorerVerb = "scan" | "uninstall";
export interface SettingsView {
  explorer: { Ok: ExplorerVerb[] } | { Err: string };
  muted: AlertKind[];
  excluded_paths: string[];
  disabled_rules: string[];
  rules: RuleInfo[];
  deletion_mode: DeletionMode;
  /** Purge automatique de la quarantaine après N jours ; null = jamais. */
  auto_purge_days: number | null;
  auto_purge_error: string | null;
  recycle_bin_available: boolean;
  /** Menu près de l'horloge : activé, et possible sur ce système. */
  tray: boolean;
  tray_available: boolean;
  /** Alertes de Windows quand l'application est rangée près de l'horloge. */
  notifications: boolean;
}

export interface IpcError {
  code: string;
  message: string;
}

export type MaintenanceId = "dns" | "repair" | "optimize" | "components";

export interface MaintenanceTask {
  id: MaintenanceId;
  elevated: boolean;
  available: boolean;
  minutes: number;
}

export interface MaintenanceProgress {
  id: MaintenanceId;
  step: number;
  steps: number;
}

export interface MaintenanceOutcome {
  id: MaintenanceId;
  ok: boolean;
  code: number | null;
  detail: "completed" | "failed" | "refused" | "cancelled" | "timeout" | "reboot_required" | "unverified";
}

export type HardeningId =
  | "uac" | "smartscreen" | "remote_desktop" | "remote_assistance"
  | "auto_logon" | "inactivity_limit" | "secure_boot" | "autoplay"
  | "file_extensions" | "disk_encryption" | "pua" | "firewall"
  | "windows_update" | "smb1" | "guest" | "memory_integrity" | "standard_account";

export type HardeningPanel =
  | "encryption" | "uac" | "reputation" | "firewall" | "remote_desktop"
  | "remote_assistance" | "features" | "accounts" | "device_security"
  | "autoplay" | "folders" | "updates";

export interface HardeningSetting {
  id: HardeningId;
  state: "ok" | "attention" | "unknown";
  panel: HardeningPanel | null;
  detail: string | null;
}

export type ClamMode = "quick" | "balanced" | "deep" | "folder";

export interface ClamStatus {
  installed: boolean;
  version: string | null;
  database: boolean;
  /** Date Unix en secondes. */
  database_at: number | null;
  age_days: number | null;
  install_command: string | null;
}

export interface ClamProgress {
  operation: "install" | "update" | "scan";
  current: string;
  scanned: number;
}

/** Options officielles de ClamAV : contenu des archives, programmes indésirables. */
export interface ClamOptions {
  archives: boolean;
  unwanted: boolean;
}

export interface ClamScan {
  scanned: number;
  duration_ms: number;
  /** Un id nul indique que la quarantaine est indisponible pour ce fichier. */
  detections: { id: string | null; path: string; signature: string }[];
  incomplete: boolean;
  reason: string | null;
}

export type PrivacyDevice = "camera" | "microphone";

export interface AppPermission {
  id: string;
  device: PrivacyDevice;
  name: string;
  /** Valeur enregistrée pour cette application, avant les restrictions globales. */
  allowed: boolean | null;
  /** Fin de la dernière utilisation, en secondes Unix. */
  last_used: number | null;
  in_use: boolean;
  revocable: boolean;
}

export type BrowserId = "chrome" | "edge" | "brave" | "firefox";

export interface BrowserStatus {
  id: BrowserId;
  /** Inclut les processus en arrière-plan, même sans fenêtre visible. */
  still_open: boolean;
}

export type VpnProviderId = "mullvad" | "proton" | "nord" | "cyberghost" | "surfshark" | "express" | "pia" | "windscribe" | "ivpn" | "wireguard" | "openvpn" | "system";
export interface VpnProvider { id: VpnProviderId; name: string; level: "control" | "open" | "absent"; profiles: boolean; can_open: boolean; default_optimal: boolean; error?: string | null }
export interface VpnLocation { id: string; label: string; children?: boolean }
export interface VpnStatus { state: "unknown" | "disconnected" | "connecting" | "disconnecting" | "connected"; observed_since: number | null }

// ---- IA de l'Assistant : celle que l'utilisateur a déjà, ou une IA locale installée à sa demande.
export type AiProvider = "ollama" | "lmstudio" | "hermes" | "openclaw" | "anthropic" | "openai" | "gemini" | "mistral" | "openrouter" | "custom";
/** `local` : tourne sur ce PC, rien n'en sort. `agent` : a ses propres outils, et peut agir. */
export type AiKind = "local" | "agent" | "cloud" | "custom";
export interface AiModel {
  id: string;
  label: string | null;
  size: number | null;
}
export interface AiSource {
  id: AiProvider;
  kind: AiKind;
  /** `needs_key` : trouvé sur ce PC, mais demande sa clé. `absent` : pas lancé, ou aucune clé donnée. */
  state: "ready" | "needs_key" | "absent" | "error";
  models: AiModel[];
  /** Une clé ou une adresse a été donnée : elle peut être oubliée. La clé elle-même ne revient jamais ici. */
  saved: boolean;
  url: string | null;
  error: string | null;
}
export interface AiStatus {
  /** Toujours les dix, dans un ordre fixe. */
  sources: AiSource[];
  /** Les clés survivent à la fermeture (coffre de Windows) ; sinon elles sont oubliées en quittant. */
  keeps_keys: boolean;
  ollama_installed: boolean;
  /** L'application peut installer et démarrer Ollama sur ce système. */
  can_setup: boolean;
  /** Modèle conseillé selon la mémoire ; `null` : pas assez de mémoire (ou inconnue). */
  suggested: { id: string; bytes: number } | null;
}
export interface AiRequest {
  run: number;
  provider: AiProvider;
  model: string;
  messages: { role: "system" | "user" | "assistant"; content: string }[];
}
/** Codes d'erreur des commandes `ai_*`. */
export type AiErrorCode = "ai_key" | "ai_quota" | "ai_missing" | "ai_address" | "ai_unreachable" | "ai_refused" | "ai_failed";
export interface AiReply {
  text: string;
  stopped: boolean;
  /** Longueur maximale atteinte. */
  cut: boolean;
}

// ---- Batterie. `null` : le pilote ne donne pas cette valeur.
export interface BatteryCell {
  percent: number | null;
  charging: boolean | null;
  on_ac: boolean | null;
  remaining_mwh: number | null;
  full_mwh: number | null;
  design_mwh: number | null;
  /** Part de la capacité d'origine (0 à 100). */
  health: number | null;
  cycles: number | null;
  /** Positive en charge, négative en décharge. */
  rate_mw: number | null;
}
export interface ChargeControls {
  provider: "asus" | "dell";
  starts: number[];
  stops: number[];
  gap: number;
  current: "standard" | "other" | { custom: { start: number; stop: number } } | null;
}
export interface BatteryStatus {
  asus_issue?: "missing" | "fault" | "denied" | "unsupported" | "unknown" | null;
  /** Vide : PC fixe. */
  cells: BatteryCell[];
  maker: string | null;
  /** `unsupported` : fabricant sans moyen connu. `unavailable` : pilote muet, voir `detail`. */
  limit: "available" | "unsupported" | "unavailable";
  detail: string | null;
  /** Consigne enregistrée, distincte de la relecture matérielle. */
  chosen: number | null;
  resume: number | null;
  model: string | null;
  capability: "native" | "stop_only" | "suspend" | "none";
  controls: ChargeControls | null;
  holding: boolean;
  /** Charge complète demandée une fois, puis retour à `chosen`. */
  full_once: boolean;
  reapply_error: string | null;
}

export type FileTool = "apple" | "mail" | "images" | "shred";
export type DiskAction = "logs" | "updates" | "delivery" | "thumbnails" | "previous";
export interface ToolRow {
  id: string;
  name: string | null;
  size: number | null;
  modified: number | null;
  blocked: SkipReason | null;
  device: {
    name: string | null;
    model: string | null;
    version: string | null;
    date: string | null;
    encrypted: boolean | null;
    last: boolean;
    unreadable: boolean;
  } | null;
}
export interface ToolReport {
  session: string;
  rows: ToolRow[];
  issues: SkipReason[];
}
