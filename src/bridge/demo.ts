// Mode démo : données FICTIVES, affichées avec un bandeau explicite, pour développer
// l'interface dans un navigateur et pour les tests. Aucune mutation n'est possible.

import type { AiReply, AiRequest, AiSource, AiStatus,
  DuplicateReport,
  AppInfo,
  AppPermission,
  BrowserId,
  HardeningSetting,
  HistoryPage,
  InstalledApp,
  MaintenanceTask,
  ScanProgress,
  ScanReport,
  SecurityStatus,
  SettingsView,
  StartupEntry,
  StorageLevel,
  StorageSummary,
  SystemSnapshot,
} from "./types";

const DAY = 86_400;
const now = () => Math.floor(Date.now() / 1000);
const listeners = new Map<string, Set<(p: unknown) => void>>();
let cancelled = false;
let cpuTick = 0;

const refused = (what: string) => ({
  code: "demo",
  message: `Mode démo : ${what} est désactivé, aucune donnée réelle n'est modifiée.`,
});

function emit(event: string, payload: unknown) {
  listeners.get(event)?.forEach((cb) => cb(payload));
}

const RULES = [
  ["user_temp", "temp_files", "low", 7, "%TEMP%"],
  ["d3d_shader_cache", "app_caches", "low", 14, "%LOCALAPPDATA%\\D3DSCache"],
  ["nvidia_shader_cache", "app_caches", "low", 14, "%LOCALAPPDATA%\\NVIDIA\\DXCache"],
  ["nvidia_gl_cache", "app_caches", "low", 14, "%LOCALAPPDATA%\\NVIDIA\\GLCache"],
  ["amd_shader_cache", "app_caches", "low", 14, "%LOCALAPPDATA%\\AMD\\DxCache"],
  ["user_crash_dumps", "crash_reports", "medium", 14, "%LOCALAPPDATA%\\CrashDumps"],
  ["wer_report_archive", "crash_reports", "medium", 30, "%LOCALAPPDATA%\\Microsoft\\Windows\\WER\\ReportArchive"],
  ["chrome_cache", "browser_caches", "low", 0, "%LOCALAPPDATA%\\Google\\Chrome\\User Data"],
  ["npm_logs", "logs", "low", 7, "%LOCALAPPDATA%\\npm-cache\\_logs"],
] as const;

function demoReport(): ScanReport {
  const files: [string, string, number][] = [
    ["user_temp", "setup-cache\\installer-4821.msi", 48_211_456],
    ["user_temp", "chrome_drag12_93\\preview.png", 2_104_220],
    ["user_temp", "~DF71A2.tmp", 65_536],
    ["user_temp", "log\\updater-2026-11-02.log", 1_208_331],
    ["d3d_shader_cache", "3f\\cache.bin", 12_582_912],
    ["d3d_shader_cache", "a1\\cache.bin", 8_388_608],
    ["nvidia_shader_cache", "nv-shader-03.bin", 31_457_280],
    ["user_crash_dumps", "Game.exe.11240.dmp", 211_812_352],
    ["chrome_cache", "Default\\Cache\\Cache_Data\\f_00a1", 96_468_992],
    ["npm_logs", "2026-11-03T09_12_44-debug-0.log", 884_736],
    ["wer_report_archive", "AppCrash_x_51f\\Report.wer", 18_432],
  ];
  const candidates = files.map(([rule_id, display_path, size], i) => ({
    id: `c${i}`,
    rule_id,
    display_path,
    size,
    modified: now() - (20 + i * 3) * DAY,
  }));
  const rules = RULES.map(([id, category, risk, min_age_days, root_display]) => {
    const mine = candidates.filter((c) => c.rule_id === id);
    return {
      id,
      version: 1,
      category,
      risk,
      label_key: `rule.${id}.label`,
      reason_key: `rule.${id}.reason`,
      min_age_days,
      root_display,
      status:
        id === "amd_shader_cache" || id === "nvidia_gl_cache"
          ? ({ kind: "root_missing" } as const)
          : ({
              kind: "scanned",
              files: mine.length,
              bytes: mine.reduce((a, c) => a + c.size, 0),
              truncated: false,
            } as const),
    };
  });
  return {
    contract: 1,
    session_id: "demo",
    started_at: now() - 4,
    finished_at: now(),
    cancelled: false,
    rules,
    candidates,
    total_bytes: candidates.reduce((a, c) => a + c.size, 0),
    skipped: [
      { reason: "too_recent", count: 412 },
      { reason: "special", count: 3 },
    ],
    expires_in_secs: 1800,
  };
}

const info: AppInfo = {
  version: "0.1.0-alpha.1",
  contract: 1,
  capabilities: { os: "demo", cleanup: false, apps: true, startup: true, security: true, panels: false },
  engine_error: null,
  prefs_warning: null,
  locale: null,
  theme: null,
};

function snapshot(): SystemSnapshot {
  cpuTick += 1;
  return {
    os_name: "Windows 11 (démo)",
    os_version: "24H2",
    cpu_brand: "Processeur fictif 8 cœurs",
    cpu_cores: 8,
    cpu_percent: cpuTick === 1 ? null : 12 + 10 * Math.abs(Math.sin(cpuTick / 3)),
    memory_total: 16 * 2 ** 30,
    memory_used: 9.4 * 2 ** 30,
    disks: [
      { mount: "C:\\", label: "Windows", file_system: "NTFS", total: 512 * 2 ** 30, available: 141 * 2 ** 30, removable: false, is_system: true },
      { mount: "D:\\", label: "Données", file_system: "NTFS", total: 1024 * 2 ** 30, available: 610 * 2 ** 30, removable: false, is_system: false },
    ],
    battery: { percent: 76, charging: false, on_ac: false },
    uptime_secs: 3 * 3600 + 1240,
    sampled_at: now(),
  };
}

const apps: InstalledApp[] = [
  { id: "u:1", name: "Éditeur de texte (démo)", publisher: "Exemple SA", version: "4.2.1", install_date: "20260912", estimated_size: 182_000_000, source: "user" },
  { id: "m:2", name: "Navigateur (démo)", publisher: "Exemple Corp", version: "131.0", install_date: "20261101", estimated_size: 410_000_000, source: "machine_x64" },
  { id: "m:3", name: "Lecteur multimédia (démo)", publisher: null, version: null, install_date: null, estimated_size: null, source: "machine_x86" },
];

const startup: StartupEntry[] = [
  { id: "1", name: "Synchronisation (démo)", command: "\"C:\\Program Files\\Exemple\\sync.exe\" /background", source: "run_user", enabled: true, broken: false },
  { id: "2", name: "Assistant d'imprimante (démo)", command: "C:\\Program Files\\Exemple\\printer.exe", source: "run_machine", enabled: false, broken: false },
  { id: "3", name: "Raccourci (démo).lnk", command: "Raccourci (démo).lnk", source: "startup_folder_user", enabled: null, broken: false },
];

const security: SecurityStatus = {
  antivirus: [{ name: "Microsoft Defender Antivirus (démo)", enabled: true, up_to_date: true }],
  defender: { antivirus_enabled: true, realtime_enabled: true, signature_age_days: 0, quick_scan_age_days: 2, signature_version: "1.000.0.0" },
  firewall: [
    { name: "Domain", enabled: true },
    { name: "Private", enabled: true },
    { name: "Public", enabled: true },
  ],
  errors: [],
  checked_at: now(),
};

const settings: SettingsView = {
  excluded_paths: [],
  disabled_rules: [],
  deletion_mode: "quarantine",
  auto_purge_days: 7,
  auto_purge_error: null,
  recycle_bin_available: true,
  tray: false,
  tray_available: true,
  notifications: true,
  muted: [],
  explorer: { Ok: [] },
  rules: RULES.map(([id, category, risk, min_age_days, root_display]) => ({ id, category, risk, min_age_days, root_display })),
};

const storageSummary: StorageSummary = {
  scan_id: "demo",
  root_display: "C:\\Users\\demo",
  root_id: 0,
  total_bytes: 86 * 2 ** 30,
  files: 241_388,
  dirs: 31_402,
  skipped_special: 12,
  unreadable: 4,
  truncated: false,
  cancelled: false,
  duration_ms: 6120,
};

const storageLevels: Record<number, StorageLevel> = {
  0: {
    crumbs: [{ id: 0, name: "demo", size: 86 * 2 ** 30, files: 241_388, has_children: true }],
    children: [
      { id: 1, name: "AppData", size: 38 * 2 ** 30, files: 180_201, has_children: true },
      { id: 2, name: "Videos", size: 27 * 2 ** 30, files: 88, has_children: true },
      { id: 3, name: "Documents", size: 12 * 2 ** 30, files: 40_118, has_children: true },
      { id: 4, name: "Downloads", size: 8.5 * 2 ** 30, files: 20_960, has_children: false },
    ],
    own_files_bytes: 0.5 * 2 ** 30,
    own_files_count: 21,
  },
};

const demoDuplicates = (): DuplicateReport => {
  const f = (id: number, name: string, folder: string, size: number, days: number) => ({ id, name, folder, size, modified: now() - days * DAY, removable: true });
  const [a, b] = [1.4 * 2 ** 30, 8.2 * 2 ** 20];
  return {
    scan_id: "demo",
    root_display: "C:\\Users\\demo",
    groups: [
      { size: a, files: [f(0, "mariage.mov", "Videos", a, 400), f(1, "mariage (1).mov", "Downloads", a, 380)] },
      { size: b, files: [f(2, "IMG_2041.jpg", "Pictures", b, 210), f(3, "IMG_2041 - Copie.jpg", "Pictures", b, 200), f(4, "IMG_2041.jpg", "Documents\\Sauvegarde", b, 90)] },
    ],
    wasted_bytes: a + 2 * b,
    total_groups: 2,
    unreadable: 0,
    truncated: false,
    cancelled: false,
  };
};

let aiStopped = false;
/** `cleanpeak.demo.ai` = "ready" : montre le chat avec des modèles factices, étiquetés. Sinon, aucune IA. */
const demoAi = (): AiStatus => {
  const on = localStorage.getItem("cleanpeak.demo.ai") === "ready";
  const m = (id: string, size: number | null = null) => ({ id, label: null, size });
  const source = (id: AiSource["id"], kind: AiSource["kind"], models: AiSource["models"] = [], more: Partial<AiSource> = {}): AiSource =>
    ({ id, kind, state: models.length ? "ready" : "absent", models, saved: false, url: null, error: null, ...more });
  return {
    sources: [
      source("ollama", "local", on ? [m("modele-demo", 3.3e9), m("autre-demo", 6.5e9)] : []),
      source("lmstudio", "local"),
      source("hermes", "agent", [], on ? { state: "needs_key" } : {}),
      source("openclaw", "agent"),
      source("anthropic", "cloud", on ? [m("claude-demo")] : [], { saved: on }),
      source("openai", "cloud", [], on ? { state: "error", saved: true, error: "l'IA a refusé la demande (code 401)" } : {}),
      source("gemini", "cloud"),
      source("mistral", "cloud"),
      source("openrouter", "cloud"),
      source("custom", "custom"),
    ],
    keeps_keys: true,
    ollama_installed: false,
    can_setup: true,
    suggested: { id: "qwen3.5:4b", bytes: 3_324_173_757 },
  };
};

export const demo = {
  async call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
    const r = (v: unknown) => v as T;
    switch (cmd) {
      case "app_info":
        return r(info);
      case "set_appearance":
        return r(undefined);
      case "system_snapshot":
        return r(snapshot());
      case "scan_start": {
        cancelled = false;
        const rep = demoReport();
        for (let i = 0; i < RULES.length; i++) {
          if (cancelled) return r({ ...rep, cancelled: true, candidates: [], total_bytes: 0 });
          await new Promise((res) => setTimeout(res, 260));
          const p: ScanProgress = {
            rule_id: RULES[i][0],
            rule_index: i,
            rule_count: RULES.length,
            files_seen: (i + 1) * 1834,
            candidates: rep.candidates.filter((c) => RULES.slice(0, i + 1).some((x) => x[0] === c.rule_id)).length,
            bytes: 0,
            current: null,
          };
          emit("scan-progress", p);
        }
        return r(rep);
      }
      case "scan_cancel":
        cancelled = true;
        return r(undefined);
      case "quarantine_list":
        return r({ operations: [], invalid_manifests: 0 });
      case "history_list":
        return r({ entries: [], corrupt_lines: 0 } satisfies HistoryPage);
      case "settings_get":
        return r(settings);
      case "apps_list":
        return r(apps);
      case "store_list":
        return r([{ id: "store:demo", name: "Notes (démo)", publisher: "Exemple SA", version: "2.1.0.0", install_date: null, estimated_size: null, source: "store" } satisfies InstalledApp]);
      case "app_updates":
        return r({ supported: true, unreadable: 0, list: [{ id: "Exemple.Navigateur", name: "Navigateur (démo)", version: "131.0", available: "132.0" }] });
      case "ai_status":
        return r(demoAi());
      case "ai_cancel":
        aiStopped = true;
        return r(undefined);
      case "ai_connect":
      case "ai_forget":
        throw refused("la connexion d'une IA");
      case "ai_install":
      case "ai_start":
      case "ai_pull":
        throw refused("l'installation d'une IA");
      case "ai_chat": {
        // Texte fixe, annoncé comme tel : aucune IA ne tourne en démonstration.
        const { run } = (args as { request: AiRequest }).request;
        const words = "**Réponse de démonstration** : aucune IA ne tourne ici. Dans l'application installée, le modèle de votre PC répond à partir des lectures réelles.\n\n- Il explique les résultats avec des mots simples.\n- Il propose le bon module, sans jamais rien supprimer.\n\n[[cleanup]]".split(/(?<= )/);
        aiStopped = false;
        let text = "";
        await new Promise((res) => setTimeout(res, 900));
        for (const w of words) {
          if (aiStopped) break;
          text += w;
          emit("ai-token", { run, text: w });
          await new Promise((res) => setTimeout(res, 45));
        }
        return r({ text, stopped: aiStopped, cut: false } satisfies AiReply);
      }
      case "app_update":
        throw refused("la mise à jour");
      case "startup_background":
        return r([{ id: "task:demo", name: "Mise à jour Exemple (démo)", command: "C:\\Exemple\\absent.exe", source: "task", enabled: true, broken: true } satisfies StartupEntry]);
      case "startup_list":
        return r(startup);
      case "security_status":
        return r(security);
      case "storage_scan":
        await new Promise((res) => setTimeout(res, 600));
        return r(storageSummary);
      case "storage_cancel":
        return r(undefined);
      case "storage_level":
        return r(storageLevels[Number(args?.id ?? 0)] ?? storageLevels[0]);
      case "storage_folder_files":
        return r({
          partial: false,
          sources: ["exemple.fr", "exemple.fr", null],
          files: [
            { id: 1000, name: "installeur-jeu.iso", folder: "Downloads", size: 4.4 * 2 ** 30, modified: now() - 120 * DAY, removable: true },
            { id: 1001, name: "notice.pdf", folder: "Downloads", size: 18 * 2 ** 20, modified: now() - 12 * DAY, removable: true },
            { id: 1002, name: "photos.zip", folder: "Downloads", size: 640 * 2 ** 20, modified: now() - 60 * DAY, removable: true },
          ],
        });
      case "storage_top_files":
        return r([
          { id: 0, name: "vacances-2025.mp4", folder: "Videos", size: 9.2 * 2 ** 30, modified: now() - 300 * DAY, removable: true },
          { id: 1, name: "machine-virtuelle.vhdx", folder: "Documents\\VM", size: 6.1 * 2 ** 30, modified: now() - 41 * DAY, removable: true },
          { id: 2, name: "installeur-jeu.iso", folder: "Downloads", size: 4.4 * 2 ** 30, modified: now() - 120 * DAY, removable: true },
        ]);
      case "duplicates_scan":
        return r(args?.similar ? ((d) => ({ ...d, scan_id: "demo-similar", groups: d.groups.filter((g) => /jpg$/.test(g.files[0]!.name)), total_groups: 1 }))(demoDuplicates()) : demoDuplicates());
      case "personal_trash":
        throw refused("la mise à la Corbeille");
      case "cleanup_execute":
        throw refused("le nettoyage");
      case "quarantine_purge":
        throw refused("la purge de la quarantaine");
      case "deletion_mode_set":
      case "auto_purge_set":
        throw refused("la modification des réglages");
      case "quarantine_restore":
        throw refused("la restauration");
      case "recycle_bin_status":
        return r({ items: 37, bytes: 1.4 * 2 ** 30 });
      case "recycle_bin_empty":
        throw refused("le vidage de la Corbeille");
      case "maintenance_list":
        return r([
          { id: "dns", elevated: true, available: true, minutes: 1 },
          { id: "repair", elevated: true, available: true, minutes: 45 },
          { id: "optimize", elevated: true, available: true, minutes: 30 },
          { id: "components", elevated: true, available: true, minutes: 20 },
        ] satisfies MaintenanceTask[]);
      case "maintenance_run":
      case "maintenance_cancel":
        throw refused("l'entretien Windows");
      case "vpn_list":
        return r(["Mullvad", "Proton VPN", "NordVPN", "CyberGhost", "Surfshark", "ExpressVPN", "Private Internet Access", "Windscribe", "IVPN", "WireGuard", "OpenVPN", "VPN du système"].map((name, i) => ({
          id: ["mullvad", "proton", "nord", "cyberghost", "surfshark", "express", "pia", "windscribe", "ivpn", "wireguard", "openvpn", "system"][i],
          name, level: "absent", profiles: i === 11, can_open: false, default_optimal: false,
        })));
      case "vpn_locations": return r([]);
      case "vpn_status": return r({ state: "unknown", observed_since: null });
      case "vpn_connect":
      case "vpn_disconnect":
      case "vpn_open": throw refused("le pilotage du VPN");
      case "hardening_check":
        return r([
          { id: "windows_update", state: "ok", panel: "updates", detail: null },
          { id: "uac", state: "ok", panel: "uac", detail: null },
          { id: "smartscreen", state: "ok", panel: "reputation", detail: null },
          { id: "remote_desktop", state: "ok", panel: "remote_desktop", detail: null },
          { id: "remote_assistance", state: "attention", panel: "remote_assistance", detail: null },
          { id: "auto_logon", state: "ok", panel: null, detail: null },
          { id: "inactivity_limit", state: "attention", panel: null, detail: null },
          { id: "secure_boot", state: "ok", panel: "device_security", detail: null },
          { id: "autoplay", state: "attention", panel: "autoplay", detail: null },
          { id: "file_extensions", state: "attention", panel: "folders", detail: null },
          { id: "disk_encryption", state: "unknown", panel: "encryption", detail: null },
          { id: "pua", state: "ok", panel: "reputation", detail: null },
          { id: "firewall", state: "ok", panel: "firewall", detail: null },
          { id: "smb1", state: "ok", panel: "features", detail: null },
          { id: "guest", state: "ok", panel: null, detail: null },
          { id: "memory_integrity", state: "ok", panel: "device_security", detail: null },
          { id: "standard_account", state: "attention", panel: "accounts", detail: null },
        ] satisfies HardeningSetting[]);
      case "privacy_permissions":
        return r([
          { id: "demo-1", device: "camera", name: "Caméra", allowed: true, last_used: now() - DAY, in_use: false, revocable: false },
          { id: "demo-2", device: "microphone", name: "firefox.exe", allowed: null, last_used: null, in_use: true, revocable: false },
          { id: "demo-3", device: "microphone", name: "Enregistreur", allowed: false, last_used: null, in_use: false, revocable: false },
        ] satisfies AppPermission[]);
      case "recent_status":
        return r(18);
      case "browsers_open": {
        const names = (args?.names ?? []) as BrowserId[];
        return r([...new Set(names)].filter(id => id === "edge" || id === "firefox"));
      }
      case "browser_close":
        throw refused("la fermeture du navigateur");
      case "recent_clear":
        throw refused("l’effacement des éléments récents");
      case "tray_set":
      case "menu_open":
        throw refused("le menu près de l'horloge");
      case "privacy_revoke":
        throw refused("la révocation des autorisations");
      case "privacy_open":
      case "hardening_open":
        throw refused("l’ouverture des paramètres système");
      case "clamav_status":
        return r({ installed: false, version: null, database: false, database_at: null, age_days: null, install_command: null });
      case "clamav_install":
      case "clamav_update":
      case "clamav_scan":
      case "clamav_cancel":
      case "clamav_quarantine":
        throw refused("ClamAV");
      case "defender_scan":
        throw refused("l'analyse antivirus");
      case "leftovers_clean":
      case "app_uninstall":
        throw refused("la désinstallation");
      case "startup_set_enabled":
        throw refused("la modification du démarrage");
      case "battery_status":
        return r({
          cells: [{ percent: 76, charging: false, on_ac: false, remaining_mwh: 43_300, full_mwh: 57_000, design_mwh: 63_000, health: 90, cycles: 214, rate_mw: -11_400 }],
          maker: "Portable (démo)", model: null, limit: "available", detail: null, chosen: 80, resume: 60, holding: true, full_once: false, reapply_error: null,
          capability: "stop_only", controls: { provider: "asus", starts: Array.from({ length: 36 }, (_, i) => 60 + i), stops: [60, 80, 100], gap: 5, current: null },
        });
      case "tool_scan":
      case "tool_apply":
      case "system_cleaners":
      case "system_clean":
        throw refused("les outils de nettoyage Windows");
      case "battery_limit":
        throw refused("la limite de charge");
      case "hardware_status":
        return r({ drives: [{ name: "SSD (démo)", health: "healthy" }], battery_percent: 91, errors: [] });
      case "explorer_take": return r(null);
      case "explorer_set":
      case "notifications_set":
      case "candidate_ignore":
      case "exclusion_add":
      case "exclusion_remove":
      case "rule_set_enabled":
        throw refused("la modification des réglages");
      case "storage_reveal":
      case "storage_pick":
      case "duplicates_preview":
        throw refused("l'accès à vos dossiers");
      case "duplicates_reveal":
      case "quarantine_reveal":
      case "registry_backups_reveal":
      case "open_panel":
        throw refused("l'ouverture de dossiers et panneaux système");
      case "update_check":
      case "update_install":
        // Mode démo : aucune connexion réseau, aucune installation.
        throw { code: "demo", message: "update unavailable in demo mode" };
      default:
        throw { code: "unknown_command", message: cmd };
    }
  },
  listen(event: string, cb: (p: unknown) => void): () => void {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event)!.add(cb);
    return () => listeners.get(event)?.delete(cb);
  },
};
