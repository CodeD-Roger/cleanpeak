//! Règles de nettoyage déclaratives, positives et versionnées.
//!
//! Une règle ne dit jamais « tout ce dossier est jetable » : elle désigne une racine
//! précise, une profondeur bornée, un âge minimum, des exclusions, et justifie son
//! niveau de risque. Le backend résout les racines ; l'interface ne les fournit jamais.

use crate::model::{Category, Risk};

/// Racines connues, résolues par l'adaptateur de la plateforme.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum RootKind {
    /// Dossier temporaire de l'utilisateur (`%TEMP%`), uniquement s'il est sous
    /// `%LOCALAPPDATA%`.
    UserTemp,
    /// Sous-dossier de `%LOCALAPPDATA%`.
    LocalAppData(&'static str),
    /// Sous-dossier de `%APPDATA%` (itinérant).
    RoamingAppData(&'static str),
}

#[derive(Clone, Debug)]
pub struct Rule {
    pub id: &'static str,
    pub version: u32,
    pub category: Category,
    pub risk: Risk,
    pub root: RootKind,
    /// Profondeur maximale sous la racine (0 = fichiers directement dans la racine).
    pub max_depth: usize,
    pub min_age_days: u32,
    /// Extensions acceptées, en minuscules, sans point. Vide = toutes.
    pub extensions: &'static [&'static str],
    /// Noms (fichier ou dossier, insensible à la casse) jamais touchés.
    pub excluded_names: &'static [&'static str],
    /// Nombre maximal de fichiers proposés pour cette règle.
    pub max_candidates: usize,
    /// Seuls sous-dossiers autorisés, relatifs à la racine (`*` = un nom quelconque, ex. profil
    /// d'un navigateur). Vide = toute la racine. Contrôlé au parcours ET avant chaque action.
    pub within: &'static [&'static str],
    /// Fichiers précis autorisés en plus de `within`, mêmes motifs (`*\\History`).
    pub files: &'static [&'static str],
    /// Exécutables qui doivent être fermés pour nettoyer (leur cache est ouvert en écriture).
    pub closed_apps: &'static [&'static str],
}

impl Rule {
    pub fn label_key(&self) -> String {
        format!("rule.{}.label", self.id)
    }
    pub fn reason_key(&self) -> String {
        format!("rule.{}.reason", self.id)
    }

    pub fn accepts_name(&self, name: &str) -> bool {
        let lower = name.to_lowercase();
        if self.excluded_names.iter().any(|n| *n == lower) {
            return false;
        }
        if self.extensions.is_empty() {
            return true;
        }
        match lower.rsplit_once('.') {
            Some((_, ext)) => self.extensions.contains(&ext),
            None => false,
        }
    }

    /// `rel` : composants sous la racine. `is_file` : le fichier doit être DANS un sous-dossier
    /// autorisé, ou désigné par `files` ; un dossier peut aussi être sur le chemin qui y mène.
    pub fn accepts_path<'a>(&self, rel: impl Iterator<Item = &'a str>, is_file: bool) -> bool {
        if self.within.is_empty() && self.files.is_empty() {
            return true;
        }
        let rel: Vec<String> = rel.map(str::to_lowercase).collect();
        let matches = |pattern: &str, fits: &dyn Fn(usize) -> bool| {
            let parts: Vec<String> = pattern.split('\\').map(str::to_lowercase).collect();
            fits(parts.len()) && parts.iter().zip(&rel).all(|(p, r)| p == "*" || p == r)
        };
        let n = rel.len();
        self.within
            .iter()
            .any(|p| matches(p, &|len| !is_file || n > len))
            || self
                .files
                .iter()
                .any(|p| matches(p, &|len| if is_file { n == len } else { n < len }))
    }

    pub fn is_old_enough(&self, modified: Option<i64>, now: i64) -> bool {
        match modified {
            // Date inconnue : on ne prend pas le risque.
            None => false,
            Some(m) => now.saturating_sub(m) >= i64::from(self.min_age_days) * 86_400,
        }
    }
}

/// Dossiers de cache d'une application Electron ou Chromium, sous son dossier de données.
const CHROMIUM: &[&str] = &["Cache\\Cache_Data", "Code Cache", "GPUCache"];
const PROFILES: &[&str] = &["*\\Cache\\Cache_Data", "*\\Code Cache", "*\\GPUCache"];

/// Cache reconstruit par l'application, nettoyé seulement quand elle est fermée.
const fn cache(
    id: &'static str,
    category: Category,
    risk: Risk,
    root: RootKind,
    within: &'static [&'static str],
    closed_apps: &'static [&'static str],
) -> Rule {
    Rule {
        id,
        version: 1,
        category,
        risk,
        root,
        max_depth: 10,
        min_age_days: 0,
        extensions: &[],
        excluded_names: &[],
        max_candidates: 50_000,
        within,
        files: &[],
        closed_apps,
    }
}

/// Historique ou cookies d'un navigateur : des fichiers précis, jamais cochés d'avance. Firefox
/// range l'historique AVEC les favoris (`places.sqlite`) : ce fichier n'est jamais proposé.
const fn traces(
    id: &'static str,
    root: RootKind,
    files: &'static [&'static str],
    closed_apps: &'static [&'static str],
) -> Rule {
    let mut r = cache(
        id,
        Category::BrowserTraces,
        Risk::Medium,
        root,
        &[],
        closed_apps,
    );
    r.files = files;
    r.max_depth = 2;
    r
}

const HISTORY: &[&str] = &[
    "*\\History",
    "*\\History-journal",
    "*\\Visited Links",
    "*\\Top Sites",
    "*\\Top Sites-journal",
];
const COOKIES: &[&str] = &["*\\Network\\Cookies", "*\\Network\\Cookies-journal"];
const CHROME: RootKind = RootKind::LocalAppData("Google\\Chrome\\User Data");
const EDGE: RootKind = RootKind::LocalAppData("Microsoft\\Edge\\User Data");
const BRAVE: RootKind = RootKind::LocalAppData("BraveSoftware\\Brave-Browser\\User Data");

/// Applications courantes, outils de développement et traces de navigation. Emplacements : documentation
/// de l'éditeur (Teams, Adobe, NuGet, Yarn, Go) ou dossiers standard de Chromium/Electron. Volontairement
/// absents : Spotify `Storage`/`Data` (titres hors connexion), magasin pnpm (liens physiques).
fn app_rules() -> Vec<Rule> {
    use Category::{AppCaches, BrowserCaches};
    use Risk::{Low, Medium};
    use RootKind::{LocalAppData, RoamingAppData};
    vec![
        cache(
            "discord_cache",
            AppCaches,
            Low,
            RoamingAppData("discord"),
            CHROMIUM,
            &["discord.exe"],
        ),
        cache(
            "slack_cache",
            AppCaches,
            Low,
            RoamingAppData("Slack"),
            CHROMIUM,
            &["slack.exe"],
        ),
        cache(
            "teams_classic_cache",
            AppCaches,
            Low,
            RoamingAppData("Microsoft\\Teams"),
            CHROMIUM,
            &["teams.exe"],
        ),
        cache(
            "teams_cache",
            AppCaches,
            Low,
            LocalAppData(
                "Packages\\MSTeams_8wekyb3d8bbwe\\LocalCache\\Microsoft\\MSTeams\\EBWebView",
            ),
            PROFILES,
            &["ms-teams.exe"],
        ),
        cache(
            "vscode_cache",
            AppCaches,
            Low,
            RoamingAppData("Code"),
            &["Cache\\Cache_Data", "Code Cache", "GPUCache", "CachedData"],
            &["code.exe"],
        ),
        cache(
            "spotify_cache",
            AppCaches,
            Low,
            LocalAppData("Spotify\\Browser"),
            &[
                "Cache\\Cache_Data",
                "Code Cache",
                "GPUCache",
                "*\\Cache\\Cache_Data",
                "*\\Code Cache",
                "*\\GPUCache",
            ],
            &["spotify.exe"],
        ),
        cache(
            "steam_web_cache",
            AppCaches,
            Low,
            LocalAppData("Steam\\htmlcache"),
            &[
                "Cache\\Cache_Data",
                "Code Cache",
                "GPUCache",
                "*\\Cache\\Cache_Data",
                "*\\Code Cache",
                "*\\GPUCache",
            ],
            &["steam.exe", "steamwebhelper.exe"],
        ),
        cache(
            "adobe_media_cache",
            AppCaches,
            Medium,
            RoamingAppData("Adobe\\Common"),
            &["Media Cache", "Media Cache Files"],
            &[
                "Adobe Premiere Pro.exe",
                "AfterFX.exe",
                "Adobe Media Encoder.exe",
                "Adobe Audition.exe",
            ],
        ),
        cache(
            "vivaldi_cache",
            BrowserCaches,
            Low,
            LocalAppData("Vivaldi\\User Data"),
            PROFILES,
            &["vivaldi.exe"],
        ),
        cache(
            "opera_cache",
            BrowserCaches,
            Low,
            LocalAppData("Opera Software\\Opera Stable"),
            &[
                "Cache\\Cache_Data",
                "Code Cache",
                "GPUCache",
                "*\\Cache\\Cache_Data",
                "*\\Code Cache",
                "*\\GPUCache",
            ],
            &["opera.exe"],
        ),
        cache(
            "nuget_cache",
            AppCaches,
            Medium,
            LocalAppData("NuGet\\v3-cache"),
            &[],
            &["dotnet.exe", "nuget.exe", "devenv.exe", "msbuild.exe"],
        ),
        cache(
            "yarn_cache",
            AppCaches,
            Medium,
            LocalAppData("Yarn\\Cache"),
            &[],
            &["node.exe"],
        ),
        cache(
            "go_cache",
            AppCaches,
            Medium,
            LocalAppData("go-build"),
            &[],
            &["go.exe", "gopls.exe"],
        ),
        traces("chrome_history", CHROME, HISTORY, &["chrome.exe"]),
        traces("chrome_cookies", CHROME, COOKIES, &["chrome.exe"]),
        traces("edge_history", EDGE, HISTORY, &["msedge.exe"]),
        traces("edge_cookies", EDGE, COOKIES, &["msedge.exe"]),
        traces("brave_history", BRAVE, HISTORY, &["brave.exe"]),
        traces("brave_cookies", BRAVE, COOKIES, &["brave.exe"]),
        traces(
            "firefox_cookies",
            RootKind::RoamingAppData("Mozilla\\Firefox\\Profiles"),
            &[
                "*\\cookies.sqlite",
                "*\\cookies.sqlite-wal",
                "*\\cookies.sqlite-shm",
            ],
            &["firefox.exe"],
        ),
    ]
}

/// Version du jeu de règles intégré.
pub const RULESET_VERSION: u32 = 2;

/// Jeu de règles Windows v1. Volontairement court : chaque entrée a été choisie
/// parce que son contenu est reconstruit automatiquement ou purement diagnostique.
pub fn builtin_rules() -> Vec<Rule> {
    let mut rules = vec![
        Rule {
            id: "user_temp",
            version: 1,
            category: Category::TempFiles,
            risk: Risk::Low,
            root: RootKind::UserTemp,
            max_depth: 6,
            min_age_days: 7,
            extensions: &[],
            excluded_names: &["desktop.ini"],
            max_candidates: 20_000,
            within: &[],
            files: &[],
            closed_apps: &[],
        },
        Rule {
            id: "d3d_shader_cache",
            version: 1,
            category: Category::AppCaches,
            risk: Risk::Low,
            root: RootKind::LocalAppData("D3DSCache"),
            max_depth: 3,
            min_age_days: 14,
            extensions: &[],
            excluded_names: &[],
            max_candidates: 20_000,
            within: &[],
            files: &[],
            closed_apps: &[],
        },
        Rule {
            id: "nvidia_shader_cache",
            version: 1,
            category: Category::AppCaches,
            risk: Risk::Low,
            root: RootKind::LocalAppData("NVIDIA\\DXCache"),
            max_depth: 2,
            min_age_days: 14,
            extensions: &[],
            excluded_names: &[],
            max_candidates: 20_000,
            within: &[],
            files: &[],
            closed_apps: &[],
        },
        Rule {
            id: "nvidia_gl_cache",
            version: 1,
            category: Category::AppCaches,
            risk: Risk::Low,
            root: RootKind::LocalAppData("NVIDIA\\GLCache"),
            max_depth: 3,
            min_age_days: 14,
            extensions: &[],
            excluded_names: &[],
            max_candidates: 20_000,
            within: &[],
            files: &[],
            closed_apps: &[],
        },
        Rule {
            id: "amd_shader_cache",
            version: 1,
            category: Category::AppCaches,
            risk: Risk::Low,
            root: RootKind::LocalAppData("AMD\\DxCache"),
            max_depth: 2,
            min_age_days: 14,
            extensions: &[],
            excluded_names: &[],
            max_candidates: 20_000,
            within: &[],
            files: &[],
            closed_apps: &[],
        },
        Rule {
            id: "user_crash_dumps",
            version: 1,
            category: Category::CrashReports,
            risk: Risk::Medium,
            root: RootKind::LocalAppData("CrashDumps"),
            max_depth: 0,
            min_age_days: 14,
            extensions: &["dmp"],
            excluded_names: &[],
            max_candidates: 5_000,
            within: &[],
            files: &[],
            closed_apps: &[],
        },
        Rule {
            id: "wer_report_archive",
            version: 1,
            category: Category::CrashReports,
            risk: Risk::Medium,
            root: RootKind::LocalAppData("Microsoft\\Windows\\WER\\ReportArchive"),
            max_depth: 2,
            min_age_days: 30,
            extensions: &[],
            excluded_names: &[],
            max_candidates: 5_000,
            within: &[],
            files: &[],
            closed_apps: &[],
        },
        Rule {
            id: "chrome_cache",
            version: 1,
            category: Category::BrowserCaches,
            risk: Risk::Low,
            root: RootKind::LocalAppData("Google\\Chrome\\User Data"),
            max_depth: 8,
            min_age_days: 0,
            extensions: &[],
            excluded_names: &[],
            max_candidates: 50_000,
            within: &["*\\Cache\\Cache_Data", "*\\Code Cache", "*\\GPUCache"],
            files: &[],
            closed_apps: &["chrome.exe"],
        },
        Rule {
            id: "edge_cache",
            version: 1,
            category: Category::BrowserCaches,
            risk: Risk::Low,
            root: RootKind::LocalAppData("Microsoft\\Edge\\User Data"),
            max_depth: 8,
            min_age_days: 0,
            extensions: &[],
            excluded_names: &[],
            max_candidates: 50_000,
            within: &["*\\Cache\\Cache_Data", "*\\Code Cache", "*\\GPUCache"],
            files: &[],
            closed_apps: &["msedge.exe"],
        },
        Rule {
            id: "brave_cache",
            version: 1,
            category: Category::BrowserCaches,
            risk: Risk::Low,
            root: RootKind::LocalAppData("BraveSoftware\\Brave-Browser\\User Data"),
            max_depth: 8,
            min_age_days: 0,
            extensions: &[],
            excluded_names: &[],
            max_candidates: 50_000,
            within: &["*\\Cache\\Cache_Data", "*\\Code Cache", "*\\GPUCache"],
            files: &[],
            closed_apps: &["brave.exe"],
        },
        Rule {
            id: "firefox_cache",
            version: 1,
            category: Category::BrowserCaches,
            risk: Risk::Low,
            root: RootKind::LocalAppData("Mozilla\\Firefox\\Profiles"),
            max_depth: 8,
            min_age_days: 0,
            extensions: &[],
            excluded_names: &[],
            max_candidates: 50_000,
            within: &["*\\cache2"],
            files: &[],
            closed_apps: &["firefox.exe"],
        },
        Rule {
            id: "npm_cache",
            version: 1,
            category: Category::AppCaches,
            risk: Risk::Medium,
            root: RootKind::LocalAppData("npm-cache"),
            max_depth: 8,
            min_age_days: 0,
            extensions: &[],
            excluded_names: &[],
            max_candidates: 50_000,
            within: &["_cacache"],
            files: &[],
            closed_apps: &["node.exe"],
        },
        Rule {
            id: "pip_cache",
            version: 1,
            category: Category::AppCaches,
            risk: Risk::Medium,
            root: RootKind::LocalAppData("pip\\cache"),
            max_depth: 8,
            min_age_days: 0,
            extensions: &[],
            excluded_names: &[],
            max_candidates: 50_000,
            within: &[],
            files: &[],
            closed_apps: &["python.exe", "pip.exe"],
        },
        Rule {
            id: "dotnet_logs",
            version: 1,
            category: Category::Logs,
            risk: Risk::Low,
            root: RootKind::LocalAppData("Microsoft\\CLR_v4.0\\UsageLogs"),
            max_depth: 0,
            min_age_days: 14,
            extensions: &["log"],
            excluded_names: &[],
            max_candidates: 5_000,
            within: &[],
            files: &[],
            closed_apps: &[],
        },
        Rule {
            id: "dotnet32_logs",
            version: 1,
            category: Category::Logs,
            risk: Risk::Low,
            root: RootKind::LocalAppData("Microsoft\\CLR_v4.0_32\\UsageLogs"),
            max_depth: 0,
            min_age_days: 14,
            extensions: &["log"],
            excluded_names: &[],
            max_candidates: 5_000,
            within: &[],
            files: &[],
            closed_apps: &[],
        },
        Rule {
            id: "npm_logs",
            version: 1,
            category: Category::Logs,
            risk: Risk::Low,
            root: RootKind::LocalAppData("npm-cache\\_logs"),
            max_depth: 0,
            min_age_days: 7,
            extensions: &["log"],
            excluded_names: &[],
            max_candidates: 5_000,
            within: &[],
            files: &[],
            closed_apps: &[],
        },
        Rule {
            id: "app_update_logs",
            version: 1,
            category: Category::Logs,
            risk: Risk::Low,
            root: RootKind::LocalAppData("SquirrelTemp"),
            max_depth: 0,
            min_age_days: 14,
            extensions: &["log"],
            excluded_names: &[],
            max_candidates: 5_000,
            within: &[],
            files: &[],
            closed_apps: &[],
        },
    ];
    rules.extend(app_rules());
    rules
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_are_unique_and_keys_stable() {
        let rules = builtin_rules();
        let mut ids: Vec<_> = rules.iter().map(|r| r.id).collect();
        ids.sort();
        ids.dedup();
        assert_eq!(ids.len(), rules.len());
        assert_eq!(rules[0].label_key(), "rule.user_temp.label");
    }

    #[test]
    fn extension_filter_and_exclusions() {
        let dumps = builtin_rules()
            .into_iter()
            .find(|r| r.id == "user_crash_dumps")
            .unwrap();
        assert!(dumps.accepts_name("app.exe.1234.DMP"));
        assert!(!dumps.accepts_name("notes.txt"));
        assert!(!dumps.accepts_name("noextension"));
        let temp = &builtin_rules()[0];
        assert!(!temp.accepts_name("Desktop.INI"));
        assert!(temp.accepts_name("anything.tmp"));
    }

    #[test]
    fn age_threshold_is_inclusive_and_unknown_date_refused() {
        let r = &builtin_rules()[0];
        let now = 1_000_000_000;
        assert!(r.is_old_enough(Some(now - 7 * 86_400), now));
        assert!(!r.is_old_enough(Some(now - 7 * 86_400 + 1), now));
        assert!(!r.is_old_enough(None, now));
        // Date dans le futur : jamais assez vieille.
        assert!(!r.is_old_enough(Some(now + 10), now));
    }

    #[test]
    fn no_rule_targets_personal_or_system_folders() {
        for r in builtin_rules() {
            if let RootKind::LocalAppData(sub) | RootKind::RoamingAppData(sub) = r.root {
                // Traces : fichiers nommés un à un, navigateur fermé, jamais cochées d'avance.
                if r.category == Category::BrowserTraces {
                    assert!(r.within.is_empty() && !r.files.is_empty());
                    assert!(!r.closed_apps.is_empty() && r.risk == Risk::Medium);
                    for f in r.files {
                        let f = f.to_lowercase();
                        for precious in ["login", "places", "bookmark", "key4", "preferences"] {
                            assert!(!f.contains(precious), "{} vise {f}", r.id);
                        }
                    }
                    continue;
                }
                let s = sub.to_lowercase();
                for forbidden in [
                    "packages",
                    "microsoft\\onedrive",
                    "microsoft\\edge",
                    "bravesoftware",
                    "google\\chrome",
                    "mozilla",
                ] {
                    // Profil d'un navigateur : seulement ses dossiers de cache, navigateur fermé.
                    let caches_only = !r.within.is_empty()
                        && !r.closed_apps.is_empty()
                        && r.within.iter().all(|w| {
                            w.to_lowercase()
                                .rsplit('\\')
                                .next()
                                .is_some_and(|l| l.contains("cache"))
                        });
                    assert!(
                        !s.starts_with(forbidden) || caches_only,
                        "{} vise {}",
                        r.id,
                        sub
                    );
                }
                assert!(!sub.contains(".."), "{} contient ..", r.id);
            }
        }
    }

    #[test]
    fn browser_rules_only_reach_cache_folders() {
        let rules = builtin_rules();
        let chrome = rules.iter().find(|r| r.id == "chrome_cache").unwrap();
        let ok = |p: &str, file: bool| chrome.accepts_path(p.split('/'), file);
        assert!(ok("Default/Cache/Cache_Data/f_0001", true));
        assert!(ok("Profile 2/code cache/js/x", true));
        assert!(ok("Default", false) && ok("Default/Cache", false));
        for personal in [
            "Default/Login Data",
            "Default/Network/Cookies",
            "Default/Cache",
            "Default/Cache/x",
            "Local State",
            "Default/Extensions/a/b/c",
        ] {
            assert!(!ok(personal, true), "{personal}");
        }
        assert!(!ok("Default/Extensions", false));
    }
    #[test]
    fn traces_reach_only_the_named_files() {
        let rules = builtin_rules();
        let get = |id: &str| rules.iter().find(|r| r.id == id).unwrap();
        let ok = |id: &str, p: &str, file| get(id).accepts_path(p.split('/'), file);
        assert!(ok("chrome_history", "Default/History", true));
        assert!(ok("chrome_history", "Default", false));
        assert!(!ok("chrome_history", "Default/Network", false));
        assert!(ok("chrome_cookies", "Profile 1/Network/Cookies", true));
        assert!(ok("chrome_cookies", "Default/Network", false));
        for (id, p) in [
            ("chrome_history", "Default/Bookmarks"),
            ("chrome_history", "Default/Login Data"),
            ("chrome_history", "Default/History/x"),
            ("chrome_cookies", "Default/Network/Trust Tokens"),
            ("firefox_cookies", "abc.default/places.sqlite"),
            ("firefox_cookies", "abc.default/key4.db"),
            ("discord_cache", "Local Storage/leveldb/1.log"),
            ("teams_cache", "WV2Profile_tfw/Cookies"),
        ] {
            assert!(!ok(id, p, true), "{id} {p}");
        }
        assert!(ok(
            "teams_cache",
            "WV2Profile_tfw/Cache/Cache_Data/f_1",
            true
        ));
    }
}
