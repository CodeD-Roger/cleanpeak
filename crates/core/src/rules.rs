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

    pub fn is_old_enough(&self, modified: Option<i64>, now: i64) -> bool {
        match modified {
            // Date inconnue : on ne prend pas le risque.
            None => false,
            Some(m) => now.saturating_sub(m) >= i64::from(self.min_age_days) * 86_400,
        }
    }
}

/// Version du jeu de règles intégré.
pub const RULESET_VERSION: u32 = 1;

/// Jeu de règles Windows v1. Volontairement court : chaque entrée a été choisie
/// parce que son contenu est reconstruit automatiquement ou purement diagnostique.
pub fn builtin_rules() -> Vec<Rule> {
    vec![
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
        },
    ]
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
            if let RootKind::LocalAppData(sub) = r.root {
                let s = sub.to_lowercase();
                for forbidden in [
                    "packages",
                    "microsoft\\onedrive",
                    "google\\chrome",
                    "mozilla",
                ] {
                    assert!(!s.starts_with(forbidden), "{} vise {}", r.id, sub);
                }
                assert!(!sub.contains(".."), "{} contient ..", r.id);
            }
        }
    }
}
