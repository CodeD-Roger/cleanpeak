// Groupes Junk Cleanup modèle — spec §2 (ui-specs-v5-complet.md).
//
// modèle fusionne SystemJunk + MailAttachments + TrashBins (modèle) en un seul module Junk
// Cleanup. La vue résultats présente trois CATÉGORIES, chacune contenant plusieurs GROUPES.
// Les libellés sont les clés exactes des `.strings` modèle (préservées ici en clés i18n à
// créer : `cc5.group.<id>` et `cc5.category.<id>` ; l'agent coordinateur les ajoute en fin
// de vague — liste dans le rapport final).
//
// Règle projet « aucune donnée simulée » : les groupes qui n'ont pas de scanner côté
// `crates/core/` (Windows alpha) sont déclarés `available: false` avec `reasonKey` ; la vue
// les affiche désactivés avec la mention « Non disponible en alpha ». Seuls les 3 groupes
// avec `backendRuleIds` non vide reçoivent des résultats réels du backend et peuvent être
// sélectionnés/nettoyés. Rien d'inventé.
//
// Backend Windows actuel (crates/core/src/rules.rs) :
//   - user_temp                               → system_junk_user_cache
//   - d3d/nvidia (×2)/amd shader caches       → system_junk_app_caches
//   - chrome/edge/brave/firefox             → system_junk_browser_caches
//   - dotnet (×2), npm, Squirrel               → system_junk_log_files
//   - user_crash_dumps, wer_report_archive    → system_junk_crash_reports

export type CleanupCategoryId = "system_junk" | "mail" | "trash";

export interface CleanupGroup {
  /** Identifiant stable (clé i18n = `cc5.group.<id>`). */
  id: string;
  category: CleanupCategoryId;
  /** Clé i18n du libellé (à créer dans fr.ts/en.ts). */
  labelKey: string;
  /** Clé i18n de la description courte (à créer). */
  descriptionKey: string;
  /** Identifiants de règles backend agrégés dans ce groupe. Vide = non disponible en alpha. */
  backendRuleIds: readonly string[];
  /** Si `available=false`, clé i18n du motif (ex. « macOS seulement », « non disponible en alpha »). */
  reasonKey?: string;
}

export interface CleanupCategory {
  id: CleanupCategoryId;
  /** Clé i18n (`cc5.category.<id>`). */
  titleKey: string;
  /** Clé i18n description. */
  descriptionKey: string;
}

export const CLEANUP_CATEGORIES: readonly CleanupCategory[] = [
  { id: "system_junk", titleKey: "cc5.category.system_junk", descriptionKey: "cc5.category.system_junk.desc" },
  { id: "mail", titleKey: "cc5.category.mail", descriptionKey: "cc5.category.mail.desc" },
  { id: "trash", titleKey: "cc5.category.trash", descriptionKey: "cc5.category.trash.desc" },
];

/**
 * 12 groupes System Junk + 3 Mail + 2 Trash = 17 groupes modèle.
 * Les 5 macOS-only (deleted_users, broken_login_items, broken_preferences, document_versions,
 * ios_backup, xcode, language_files) + Mail + Trash restent documentés mais non disponibles
 * en alpha Windows : la vue le dit.
 */
export const CLEANUP_GROUPS: readonly CleanupGroup[] = [
  // --- System Junk (12 groupes)
  {
    id: "system_junk_user_cache",
    category: "system_junk",
    labelKey: "cc5.group.system_junk_user_cache",
    descriptionKey: "cc5.group.system_junk_user_cache.desc",
    backendRuleIds: ["user_temp"],
  },
  {
    id: "system_junk_system_cache",
    category: "system_junk",
    labelKey: "cc5.group.system_junk_system_cache",
    descriptionKey: "cc5.group.system_junk_system_cache.desc",
    backendRuleIds: [],
    reasonKey: "cc5.unavailable.alpha",
  },
  {
    id: "system_junk_app_caches",
    category: "system_junk",
    labelKey: "cc5.group.system_junk_app_caches",
    descriptionKey: "cc5.group.system_junk_app_caches.desc",
    backendRuleIds: ["d3d_shader_cache", "nvidia_shader_cache", "nvidia_gl_cache", "amd_shader_cache", "discord_cache", "slack_cache", "teams_cache", "teams_classic_cache", "vscode_cache", "spotify_cache", "steam_web_cache", "adobe_media_cache", "npm_cache", "yarn_cache", "pip_cache", "nuget_cache", "go_cache"],
  },
  {
    // Ajout Windows : modèle range les caches de navigateurs dans « User Cache ».
    id: "system_junk_browser_caches",
    category: "system_junk",
    labelKey: "cc5.group.system_junk_browser_caches",
    descriptionKey: "cc5.group.system_junk_browser_caches.desc",
    backendRuleIds: ["chrome_cache", "edge_cache", "brave_cache", "firefox_cache", "vivaldi_cache", "opera_cache"],
  },
  {
    // Ajout Windows : modèle les range dans Protection > Vie privée. Jamais cochées d'avance.
    id: "system_junk_browser_traces",
    category: "system_junk",
    labelKey: "cc5.group.system_junk_browser_traces",
    descriptionKey: "cc5.group.system_junk_browser_traces.desc",
    backendRuleIds: ["chrome_history", "chrome_cookies", "edge_history", "edge_cookies", "brave_history", "brave_cookies", "firefox_cookies"],
  },
  {
    id: "system_junk_log_files",
    category: "system_junk",
    labelKey: "cc5.group.system_junk_log_files",
    descriptionKey: "cc5.group.system_junk_log_files.desc",
    backendRuleIds: ["dotnet_logs", "dotnet32_logs", "npm_logs", "app_update_logs"],
  },
  {
    id: "system_junk_crash_reports",
    category: "system_junk",
    labelKey: "cc5.group.system_junk_crash_reports",
    descriptionKey: "cc5.group.system_junk_crash_reports.desc",
    backendRuleIds: ["user_crash_dumps", "wer_report_archive"],
  },
  {
    id: "system_junk_deleted_users",
    category: "system_junk",
    labelKey: "cc5.group.system_junk_deleted_users",
    descriptionKey: "cc5.group.system_junk_deleted_users.desc",
    backendRuleIds: [],
    reasonKey: "cc5.unavailable.macos",
  },
  {
    id: "system_junk_broken_login_items",
    category: "system_junk",
    labelKey: "cc5.group.system_junk_broken_login_items",
    descriptionKey: "cc5.group.system_junk_broken_login_items.desc",
    backendRuleIds: [],
    reasonKey: "cc5.unavailable.macos",
  },
  {
    id: "system_junk_broken_preferences",
    category: "system_junk",
    labelKey: "cc5.group.system_junk_broken_preferences",
    descriptionKey: "cc5.group.system_junk_broken_preferences.desc",
    backendRuleIds: [],
    reasonKey: "cc5.unavailable.macos",
  },
  {
    id: "system_junk_document_versions",
    category: "system_junk",
    labelKey: "cc5.group.system_junk_document_versions",
    descriptionKey: "cc5.group.system_junk_document_versions.desc",
    backendRuleIds: [],
    reasonKey: "cc5.unavailable.macos",
  },
  {
    id: "system_junk_ios_backup",
    category: "system_junk",
    labelKey: "cc5.group.system_junk_ios_backup",
    descriptionKey: "cc5.group.system_junk_ios_backup.desc",
    backendRuleIds: [],
    reasonKey: "cc5.unavailable.macos",
  },
  {
    id: "system_junk_xcode",
    category: "system_junk",
    labelKey: "cc5.group.system_junk_xcode",
    descriptionKey: "cc5.group.system_junk_xcode.desc",
    backendRuleIds: [],
    reasonKey: "cc5.unavailable.macos",
  },
  {
    id: "system_junk_language_files",
    category: "system_junk",
    labelKey: "cc5.group.system_junk_language_files",
    descriptionKey: "cc5.group.system_junk_language_files.desc",
    backendRuleIds: [],
    reasonKey: "cc5.unavailable.macos",
  },

  // --- Mail Attachments (3 groupes, spec §2.6)
  {
    id: "mail_downloads",
    category: "mail",
    labelKey: "cc5.group.mail_downloads",
    descriptionKey: "cc5.group.mail_downloads.desc",
    backendRuleIds: [],
    reasonKey: "cc5.unavailable.macos",
  },
  {
    id: "mail_cache",
    category: "mail",
    labelKey: "cc5.group.mail_cache",
    descriptionKey: "cc5.group.mail_cache.desc",
    backendRuleIds: [],
    reasonKey: "cc5.unavailable.macos",
  },
  {
    id: "mail_recipient_cache",
    category: "mail",
    labelKey: "cc5.group.mail_recipient_cache",
    descriptionKey: "cc5.group.mail_recipient_cache.desc",
    backendRuleIds: [],
    reasonKey: "cc5.unavailable.macos",
  },

  // --- Trash Bins (2 groupes)
  {
    id: "trash_user",
    category: "trash",
    labelKey: "cc5.group.trash_user",
    descriptionKey: "cc5.group.trash_user.desc",
    // Vidée à part (`RecycleBin.tsx`) : irréversible, jamais mêlée à la sélection de fichiers.
    backendRuleIds: [],
    reasonKey: "cc5.unavailable.bin",
  },
  {
    id: "trash_app",
    category: "trash",
    labelKey: "cc5.group.trash_app",
    descriptionKey: "cc5.group.trash_app.desc",
    backendRuleIds: [],
    reasonKey: "cc5.unavailable.macos",
  },
];

/** Vrai si le groupe reçoit des données réelles du backend (crates/core/). */
export function isGroupAvailable(g: CleanupGroup): boolean {
  return g.backendRuleIds.length > 0;
}

/** Retrouve le groupe modèle qui absorbe une règle backend donnée. `null` si aucune. */
export function groupForRule(ruleId: string): CleanupGroup | null {
  for (const g of CLEANUP_GROUPS) {
    if (g.backendRuleIds.includes(ruleId)) return g;
  }
  return null;
}

/** Tri stable par catégorie puis ordre de déclaration (ordre d'affichage modèle). */
export function groupsByCategory(cat: CleanupCategoryId): readonly CleanupGroup[] {
  return CLEANUP_GROUPS.filter((g) => g.category === cat);
}
