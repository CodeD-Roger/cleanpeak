// Pont vers le moteur. Dans l'application, tout passe par l'IPC Tauri.
// Hors Tauri (navigateur, tests), un mode démo explicitement étiqueté sert des données
// fictives et refuse toute mutation : il ne peut rien modifier.

import type { ExplorerVerb, AlertKind, DiskAction, FileTool, ToolReport, AiProvider, AiReply, AiRequest, AiSource, AiStatus, BatteryStatus,
  VpnProviderId, VpnProvider, VpnLocation, VpnStatus,
  AppRemoval,
  Hardware,
  FolderFiles,
  AppUpdates,
  AppUpgrade,
  AppPermission,
  PrivacyDevice,
  BrowserId,
  BrowserStatus,
  DuplicateReport,
  PersonalTrash,
  HardeningPanel,
  HardeningSetting,
  DefenderScan,
  MaintenanceId,
  MaintenanceOutcome,
  MaintenanceProgress,
  MaintenanceTask,
  ClamMode,
  ClamOptions,
  ClamProgress,
  ClamScan,
  ClamStatus,
  LeftoversDone,
  RecycleBin,
  AppInfo,
  CleanupOutcome,
  DeletionMode,
  FileView,
  HistoryPage,
  InstalledApp,
  IpcError,
  PurgeOutcome,
  QuarantineList,
  RestoreOutcome,
  CleanStep,
  ScanProgress,
  ScanReport,
  SecurityStatus,
  SettingsView,
  StartupEntry,
  StorageLevel,
  StorageSummary,
  UpdateCheck,
  UpdateProgress,
  SystemPanel,
  SystemSnapshot,
} from "./types";
import { demo } from "./demo";

export const isTauri = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export class ApiError extends Error {
  code: string;
  constructor(e: IpcError) {
    super(e.message);
    this.code = e.code;
  }
}

function toApiError(e: unknown): ApiError {
  if (e && typeof e === "object" && "code" in e && "message" in e) {
    return new ApiError(e as IpcError);
  }
  return new ApiError({ code: "internal", message: String(e) });
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauri()) {
    try {
      return await demo.call<T>(cmd, args);
    } catch (e) {
      throw toApiError(e);
    }
  }
  const { invoke } = await import("@tauri-apps/api/core");
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    throw toApiError(e);
  }
}

export async function listen<T>(event: string, cb: (payload: T) => void): Promise<() => void> {
  if (!isTauri()) {
    return demo.listen(event, cb as (p: unknown) => void);
  }
  const { listen } = await import("@tauri-apps/api/event");
  return listen<T>(event, (e) => cb(e.payload));
}

export const api = {
  explorerSet: (verb: ExplorerVerb, enabled: boolean, french: boolean) => call<void>("explorer_set", {verb, enabled, french}),
  explorerTake: () => call<[ExplorerVerb, string] | null>("explorer_take"),
  onExplorer: (cb: () => void) => listen<void>("explorer-request", cb),
  appInfo: () => call<AppInfo>("app_info"),
  setAppearance: (locale: string | null, theme: string | null) =>
    call<void>("set_appearance", { locale, theme }),
  systemSnapshot: () => call<SystemSnapshot>("system_snapshot"),
  scanStart: () => call<ScanReport>("scan_start"),
  scanCancel: () => call<void>("scan_cancel"),
  onScanProgress: (cb: (p: ScanProgress) => void) => listen<ScanProgress>("scan-progress", cb),
  cleanupExecute: (sessionId: string, ids: string[], mode: DeletionMode) =>
    call<CleanupOutcome>("cleanup_execute", { sessionId, ids, mode }),
  /** Le fichier en cours se termine, les suivants restent en place. */
  cleanupCancel: () => call<void>("cleanup_cancel"),
  onCleanProgress: (cb: (p: CleanStep[]) => void) => listen<CleanStep[]>("cleanup-progress", cb),
  /** Purge des seules opérations affichées et confirmées. */
  quarantinePurge: (items: { operation_id: string; n: number }[]) =>
    call<PurgeOutcome>("quarantine_purge", { items }),
  aiStatus: () => call<AiStatus>("ai_status"),
  aiConnect: (provider: AiProvider, key: string, url: string | null) => call<AiSource>("ai_connect", { provider, key, url }),
  aiForget: (provider: AiProvider) => call<void>("ai_forget", { provider }),
  aiChat: (request: AiRequest) => call<AiReply>("ai_chat", { request }),
  aiCancel: () => call<void>("ai_cancel"),
  aiInstall: () => call<void>("ai_install"),
  aiStart: () => call<void>("ai_start"),
  aiPull: (model: string) => call<void>("ai_pull", { model }),
  onAiToken: (cb: (p: { run: number; text: string }) => void) => listen<{ run: number; text: string }>("ai-token", cb),
  onAiPull: (cb: (p: { done: number; total: number }) => void) => listen<{ done: number; total: number }>("ai-pull", cb),
  traySet: (enabled: boolean) => call<void>("tray_set", { enabled }),
  menuOpen: (route: string) => call<void>("menu_open", { route }),
  onNavigate: (cb: (route: string) => void) => listen<string>("navigate", cb),
  deletionModeSet: (mode: DeletionMode) => call<void>("deletion_mode_set", { mode }),
  autoPurgeSet: (days: number | null) => call<void>("auto_purge_set", { days }),
  quarantineList: () => call<QuarantineList>("quarantine_list"),
  quarantineRestore: (operationId: string, items: number[] | null) =>
    call<RestoreOutcome>("quarantine_restore", { operationId, items }),
  quarantineReveal: () => call<void>("quarantine_reveal"),
  historyList: () => call<HistoryPage>("history_list"),
  settingsGet: () => call<SettingsView>("settings_get"),
  notificationsSet: (enabled: boolean, alert?: AlertKind) => call<void>("notifications_set", { enabled, alert }),
  batteryStatus: () => call<BatteryStatus>("battery_status"),
  toolScan: (tool: FileTool) => call<ToolReport | null>("tool_scan", { tool }),
  toolApply: (session: string, ids: string[], lastAck: boolean) => call<CleanupOutcome>("tool_apply", { session, ids, confirmed: true, lastAck }),
  systemCleaners: () => call<DiskAction[]>("system_cleaners"),
  systemClean: (actions: DiskAction[], rollback: boolean) => call<void>("system_clean", { actions, confirmed: true, rollback }),
  batteryLimit: (enabled: boolean, resume: number | null, percent: number, fullOnce: boolean) => call<BatteryStatus>("battery_limit", { enabled, resume, percent, fullOnce }),
  hardwareStatus: () => call<Hardware>("hardware_status"),
  candidateIgnore: (sessionId: string, ids: string[]) => call<void>("candidate_ignore", { sessionId, ids }),
  exclusionAdd: () => call<boolean>("exclusion_add"),
  exclusionRemove: (path: string) => call<void>("exclusion_remove", { path }),
  ruleSetEnabled: (ruleId: string, enabled: boolean) =>
    call<void>("rule_set_enabled", { ruleId, enabled }),
  /** Sélecteur de dossier de Windows : chemin affichable, `null` si annulé. Le moteur garde le vrai chemin. */
  storagePick: () => call<string | null>("storage_pick"),
  storageScan: (target: "explorer" | "home" | "pick" | "picked") =>
    call<StorageSummary | null>("storage_scan", { target }),
  storageCancel: () => call<void>("storage_cancel"),
  onStorageProgress: (cb: (p: [number, number]) => void) =>
    listen<[number, number]>("storage-progress", cb),
  storageLevel: (id: number) => call<StorageLevel>("storage_level", { id }),
  /** `id` nul : dossier Téléchargements (`null` s'il est hors de l'analyse). */
  storageFolderFiles: (scanId: string, id: number | null) => call<FolderFiles | null>("storage_folder_files", { scanId, id }),
  storageTopFiles: () => call<FileView[]>("storage_top_files"),
  /** Doublons exacts, en lecture seule ; s'arrête avec `storageCancel`. */
  duplicatesScan: (target: "home" | "pick" | "picked", similar = false) => call<DuplicateReport | null>("duplicates_scan", { target, similar }),
  onDuplicatesProgress: (cb: (p: [number, number]) => void) => listen<[number, number]>("duplicates-progress", cb),
  /** Octets d'une image trouvée par la recherche de doublons ; refusé pour tout autre fichier. */
  duplicatesPreview: (id: number, similar = false) => call<ArrayBuffer>("duplicates_preview", { id, similar }),
  duplicatesReveal: (id: number, similar = false) => call<void>("duplicates_reveal", { id, similar }),
  personalTrash: (source: "largest" | "duplicates" | "similar", scanId: string, ids: number[]) =>
    call<PersonalTrash>("personal_trash", { source, scanId, ids }),
  storageReveal: (kind: "folder" | "file", id: number) =>
    call<void>("storage_reveal", { kind, id }),
  appsList: () => call<InstalledApp[]>("apps_list"),
  storeList: () => call<InstalledApp[]>("store_list"),
  appUpdates: () => call<AppUpdates>("app_updates"),
  appUpdate: (id: string) => call<AppUpgrade>("app_update", { id }),
  startupBackground: () => call<StartupEntry[]>("startup_background"),
  startupList: () => call<StartupEntry[]>("startup_list"),
  /** Attend la fin du désinstalleur. `true` : l'application n'est plus installée. */
  appUninstall: (id: string) => call<AppRemoval>("app_uninstall", { id }),
  leftoversClean: (scanId: string, ids: number[], registry: number[], mode: DeletionMode) =>
    call<LeftoversDone>("leftovers_clean", { scanId, ids, registry, mode }),
  registryBackupsReveal: () => call<void>("registry_backups_reveal"),
  /** Analyse rapide de Microsoft Defender : rend la main à la fin (quelques minutes). */
  defenderScan: () => call<DefenderScan>("defender_scan"),
  defenderCancel: () => call<void>("defender_cancel"),
  maintenanceList: () => call<MaintenanceTask[]>("maintenance_list"),
  maintenanceRun: (id: MaintenanceId) => call<MaintenanceOutcome>("maintenance_run", { id }),
  maintenanceCancel: () => call<void>("maintenance_cancel"),
  onMaintenanceProgress: (cb: (p: MaintenanceProgress) => void) =>
    listen<MaintenanceProgress>("maintenance-progress", cb),
  vpnList: () => call<VpnProvider[]>("vpn_list"),
  vpnLocations: (id: VpnProviderId, parent?: string) => call<VpnLocation[]>("vpn_locations", { id, parent }),
  vpnStatus: (id: VpnProviderId, location?: string) => call<VpnStatus>("vpn_status", { id, location }),
  vpnConnect: (id: VpnProviderId, location?: string) => call<void>("vpn_connect", { id, location }),
  vpnDisconnect: (id: VpnProviderId, location?: string) => call<void>("vpn_disconnect", { id, location }),
  vpnOpen: (id: VpnProviderId) => call<void>("vpn_open", { id }),
  hardeningCheck: () => call<HardeningSetting[]>("hardening_check"),
  hardeningOpen: (id: HardeningPanel) => call<void>("hardening_open", { id }),
  privacyPermissions: () => call<AppPermission[]>("privacy_permissions"),
  privacyRevoke: (id: string) => call<AppPermission>("privacy_revoke", { id }),
  privacyOpen: (device: PrivacyDevice) => call<void>("privacy_open", { device }),
  recentStatus: () => call<number>("recent_status"),
  /** Efface tout l’historique d’usage du Shell et renvoie le nombre de .lnk restants dans Récent. */
  recentClear: () => call<number>("recent_clear"),
  browsersOpen: (names: BrowserId[]) => call<BrowserId[]>("browsers_open", { names }),
  browserClose: (id: BrowserId) => call<BrowserStatus>("browser_close", { id }),
  clamavStatus: () => call<ClamStatus>("clamav_status"),
  clamavInstall: () => call<ClamStatus>("clamav_install"),
  clamavUpdate: () => call<ClamStatus>("clamav_update"),
  clamavScan: (mode: ClamMode, options: ClamOptions) => call<ClamScan>("clamav_scan", { mode, options }),
  clamavCancel: () => call<void>("clamav_cancel"),
  clamavQuarantine: (ids: string[]) => call<CleanupOutcome>("clamav_quarantine", { ids }),
  onClamavProgress: (cb: (p: ClamProgress) => void) => listen<ClamProgress>("clamav-progress", cb),
  recycleBinStatus: () => call<RecycleBin>("recycle_bin_status"),
  /** Irréversible. Refusé si la Corbeille n'est plus telle que `seen` ; renvoie ce qu'il en reste. */
  recycleBinEmpty: (seen: RecycleBin) => call<RecycleBin>("recycle_bin_empty", { seen }),
  startupSetEnabled: (id: string, enabled: boolean) => call<StartupEntry>("startup_set_enabled", { id, enabled }),
  securityStatus: () => call<SecurityStatus>("security_status"),
  openPanel: (panel: SystemPanel) => call<void>("open_panel", { panel }),
  updateCheck: () => call<UpdateCheck>("update_check"),
  /** Installe la mise à jour trouvée par le dernier `updateCheck`, puis relance l'application. */
  updateInstall: () => call<void>("update_install"),
  onUpdateProgress: (cb: (p: UpdateProgress) => void) => listen<UpdateProgress>("update-progress", cb),
};
