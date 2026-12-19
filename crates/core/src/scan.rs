//! Analyse en lecture seule : parcourt les racines des règles sans suivre de lien et
//! produit des candidats accompagnés des faits nécessaires à la revalidation.

use crate::model::{FileKind, RuleStatus, RuleView, ScanProgress, SkipReason};
use crate::rules::{RootKind, Rule};
use crate::safefs::{self, canonical_root, is_within, Expected, RootError};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

/// Racines résolues par la plateforme. `None` = inconnue sur ce système.
#[derive(Clone, Debug, Default)]
pub struct Roots {
    pub local_app_data: Option<PathBuf>,
    pub roaming_app_data: Option<PathBuf>,
    pub temp: Option<PathBuf>,
}

impl Roots {
    /// Résout une racine de règle, **strictement** : chaque composant sous `%LOCALAPPDATA%` (ou `%APPDATA%`)
    /// doit être un dossier ordinaire (ni jonction, ni lien, ni point de montage), et la racine
    /// canonique doit être exactement le sous-dossier attendu. `%TEMP%` n'est accepté que s'il
    /// est exactement `%LOCALAPPDATA%\Temp`. `None` = non pris en charge ici.
    pub fn resolve(&self, kind: RootKind) -> Option<PathBuf> {
        let lad_raw = match kind {
            RootKind::RoamingAppData(_) => self.roaming_app_data.as_ref()?,
            _ => self.local_app_data.as_ref()?,
        };
        let lad_meta = std::fs::symlink_metadata(lad_raw).ok()?;
        if safefs::kind_of(&lad_meta) != FileKind::Directory {
            return None;
        }
        let lad = std::fs::canonicalize(lad_raw).ok()?;
        let parts: Vec<&str> = match kind {
            RootKind::LocalAppData(sub) | RootKind::RoamingAppData(sub) => {
                sub.split('\\').collect()
            }
            RootKind::UserTemp => {
                let temp = std::fs::canonicalize(self.temp.as_ref()?).ok()?;
                let expected = lad.join("Temp");
                if !(is_within(&expected, &temp) && is_within(&temp, &expected)) {
                    return None;
                }
                vec!["Temp"]
            }
        };
        let mut p = lad.clone();
        for part in &parts {
            p.push(part);
            match std::fs::symlink_metadata(&p) {
                Ok(m) if safefs::kind_of(&m) == FileKind::Directory => {}
                // Un composant qui est un lien ou une jonction : refusé.
                Ok(_) => return None,
                // Absent : la règle sera « dossier absent », rien à parcourir.
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                    return Some(lad.join(parts.join(std::path::MAIN_SEPARATOR_STR)))
                }
                Err(_) => return None,
            }
        }
        let canon = std::fs::canonicalize(&p).ok()?;
        if is_within(&p, &canon) && is_within(&canon, &p) {
            Some(canon)
        } else {
            None
        }
    }

    pub fn display(kind: RootKind) -> String {
        match kind {
            RootKind::UserTemp => "%TEMP%".into(),
            RootKind::LocalAppData(sub) => format!("%LOCALAPPDATA%\\{sub}"),
            RootKind::RoamingAppData(sub) => format!("%APPDATA%\\{sub}"),
        }
    }
}

/// Fichier retenu, avec tout ce qu'il faut pour le revalider avant mutation.
#[derive(Clone, Debug)]
pub struct CandidateRecord {
    pub rule_id: &'static str,
    pub rule_version: u32,
    pub root: PathBuf,
    pub path: PathBuf,
    pub display_path: String,
    pub expected: Expected,
}

pub struct RuleScan {
    pub view: RuleView,
    pub records: Vec<CandidateRecord>,
    pub skipped: Vec<SkipReason>,
}

/// Plafond d'entrées visitées par règle, pour borner temps et mémoire.
pub const MAX_ENTRIES_PER_RULE: u64 = 300_000;

pub struct ScanContext<'a> {
    pub roots: &'a Roots,
    pub excluded: &'a [PathBuf],
    /// Dossiers de CleanPeak (quarantaine, données) : jamais analysés.
    pub protected: &'a [PathBuf],
    pub now: i64,
    pub cancel: &'a AtomicBool,
}

pub fn scan_rule(
    rule: &Rule,
    ctx: &ScanContext,
    progress: &mut dyn FnMut(ScanProgress),
    index: usize,
    count: usize,
) -> RuleScan {
    let mut view = RuleView {
        id: rule.id.into(),
        version: rule.version,
        category: rule.category,
        risk: rule.risk,
        label_key: rule.label_key(),
        reason_key: rule.reason_key(),
        min_age_days: rule.min_age_days,
        root_display: Roots::display(rule.root),
        status: RuleStatus::Unsupported,
    };
    let mut out = RuleScan {
        view: view.clone(),
        records: vec![],
        skipped: vec![],
    };
    let Some(root_path) = ctx.roots.resolve(rule.root) else {
        return out;
    };
    let root = match canonical_root(&root_path) {
        Ok(r) => r,
        Err(RootError::Missing) => {
            view.status = RuleStatus::RootMissing;
            out.view = view;
            return out;
        }
        Err(e) => {
            view.status = RuleStatus::Failed {
                message: format!("{e:?}"),
            };
            out.view = view;
            return out;
        }
    };

    let mut seen: u64 = 0;
    let mut bytes: u64 = 0;
    let mut truncated = false;
    let mut stack: Vec<(PathBuf, usize)> = vec![(root.clone(), 0)];
    let emit = |seen: u64,
                n: u64,
                bytes: u64,
                current: Option<String>,
                progress: &mut dyn FnMut(ScanProgress)| {
        progress(ScanProgress {
            rule_id: rule.id.into(),
            rule_index: index,
            rule_count: count,
            files_seen: seen,
            candidates: n,
            bytes,
            current,
        })
    };
    // Rythme d'émission : au plus toutes les ~33 ms (l'interface lisse entre deux), et au
    // moins un événement par règle au départ, pour que la progression suive le travail réel.
    let mut last_emit = std::time::Instant::now();
    emit(0, 0, 0, None, progress);

    'walk: while let Some((dir, depth)) = stack.pop() {
        let entries = match std::fs::read_dir(&dir) {
            Ok(e) => e,
            Err(e) => {
                out.skipped
                    .push(if e.kind() == std::io::ErrorKind::PermissionDenied {
                        SkipReason::AccessDenied
                    } else {
                        SkipReason::IoError
                    });
                continue;
            }
        };
        for entry in entries {
            if ctx.cancel.load(Ordering::Relaxed) {
                break 'walk;
            }
            seen += 1;
            if seen > MAX_ENTRIES_PER_RULE {
                truncated = true;
                out.skipped.push(SkipReason::LimitReached);
                break 'walk;
            }
            if seen.is_multiple_of(64) && last_emit.elapsed().as_millis() >= 33 {
                last_emit = std::time::Instant::now();
                emit(
                    seen,
                    out.records.len() as u64,
                    bytes,
                    display_dir(&root, &dir),
                    progress,
                );
            }
            let Ok(entry) = entry else {
                out.skipped.push(SkipReason::IoError);
                continue;
            };
            let path = entry.path();
            let Some(name) = entry.file_name().to_str().map(str::to_owned) else {
                out.skipped.push(SkipReason::Special);
                continue;
            };
            if safefs::suspicious_name(&name) {
                out.skipped.push(SkipReason::Special);
                continue;
            }
            if ctx
                .excluded
                .iter()
                .chain(ctx.protected)
                .any(|x| is_within(x, &path))
            {
                out.skipped.push(SkipReason::Excluded);
                continue;
            }
            let meta = match std::fs::symlink_metadata(&path) {
                Ok(m) => m,
                Err(_) => {
                    out.skipped.push(SkipReason::Vanished);
                    continue;
                }
            };
            match safefs::kind_of(&meta) {
                FileKind::Special => out.skipped.push(SkipReason::Special),
                FileKind::Directory => {
                    if depth < rule.max_depth
                        && rule.accepts_dir(&name)
                        && accepts_rel(rule, &root, &path, false)
                    {
                        stack.push((path, depth + 1));
                    }
                }
                FileKind::Regular => {
                    if !rule.accepts_name(&name) || !accepts_rel(rule, &root, &path, true) {
                        continue;
                    }
                    if !rule.is_old_enough(safefs::mtime_secs(&meta), ctx.now) {
                        out.skipped.push(SkipReason::TooRecent);
                        continue;
                    }
                    let facts = match safefs::probe(&path) {
                        Ok(f) => f,
                        Err(e) => {
                            out.skipped
                                .push(if e.kind() == std::io::ErrorKind::PermissionDenied {
                                    SkipReason::AccessDenied
                                } else {
                                    SkipReason::Vanished
                                });
                            continue;
                        }
                    };
                    if facts.kind != FileKind::Regular {
                        out.skipped.push(SkipReason::Special);
                        continue;
                    }
                    if facts.links > 1 {
                        out.skipped.push(SkipReason::HardLinked);
                        continue;
                    }
                    if !rule.is_old_enough(facts.modified, ctx.now) {
                        out.skipped.push(SkipReason::TooRecent);
                        continue;
                    }
                    if out.records.len() >= rule.max_candidates {
                        truncated = true;
                        out.skipped.push(SkipReason::LimitReached);
                        continue;
                    }
                    let display_path = path
                        .strip_prefix(&root)
                        .map(|p| p.to_string_lossy().into_owned())
                        .unwrap_or_else(|_| name.clone());
                    bytes += facts.size;
                    out.records.push(CandidateRecord {
                        rule_id: rule.id,
                        rule_version: rule.version,
                        root: root.clone(),
                        path,
                        display_path,
                        expected: Expected::from_facts(&facts),
                    });
                }
            }
        }
    }
    emit(seen, out.records.len() as u64, bytes, None, progress);
    view.status = RuleStatus::Scanned {
        files: out.records.len() as u64,
        bytes,
        truncated,
    };
    out.view = view;
    out
}

impl Rule {
    /// Les dossiers exclus par nom ne sont pas parcourus.
    pub fn accepts_dir(&self, name: &str) -> bool {
        let lower = name.to_lowercase();
        !self.excluded_names.iter().any(|n| *n == lower)
    }
}

/// `path` est-il dans les sous-dossiers autorisés par la règle ?
fn accepts_rel(rule: &Rule, root: &Path, path: &Path, is_file: bool) -> bool {
    path.strip_prefix(root).is_ok_and(|rel| {
        rule.accepts_path(
            rel.components().filter_map(|c| c.as_os_str().to_str()),
            is_file,
        )
    })
}

/// Deux derniers composants de `dir` sous `root`, pour l'affichage (jamais le chemin complet).
fn display_dir(root: &Path, dir: &Path) -> Option<String> {
    let rel = dir.strip_prefix(root).ok()?;
    let parts: Vec<_> = rel
        .components()
        .filter_map(|c| c.as_os_str().to_str())
        .collect();
    if parts.is_empty() {
        return None;
    }
    let tail = &parts[parts.len().saturating_sub(2)..];
    Some(tail.join(std::path::MAIN_SEPARATOR_STR))
}

/// Revalide une règle sur un enregistrement juste avant la mutation.
pub fn revalidate(rule: &Rule, rec: &CandidateRecord, ctx: &ScanContext) -> Result<(), SkipReason> {
    if rule.version != rec.rule_version {
        return Err(SkipReason::Changed);
    }
    let root_path = ctx
        .roots
        .resolve(rule.root)
        .ok_or(SkipReason::Unsupported)?;
    let root = canonical_root(&root_path).map_err(|_| SkipReason::Changed)?;
    if root != rec.root || !is_within(&root, &rec.path) {
        return Err(SkipReason::OutsideRoot);
    }
    if ctx
        .excluded
        .iter()
        .chain(ctx.protected)
        .any(|x| is_within(x, &rec.path))
    {
        return Err(SkipReason::Excluded);
    }
    let name = rec
        .path
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or(SkipReason::Special)?;
    if !rule.accepts_name(name)
        || safefs::suspicious_name(name)
        || !accepts_rel(rule, &root, &rec.path, true)
    {
        return Err(SkipReason::Changed);
    }
    let depth = rec
        .path
        .strip_prefix(&root)
        .map(|p| p.components().count())
        .unwrap_or(usize::MAX);
    if depth == 0 || depth - 1 > rule.max_depth {
        return Err(SkipReason::OutsideRoot);
    }
    if !rule.is_old_enough(rec.expected.modified, ctx.now) {
        return Err(SkipReason::TooRecent);
    }
    Ok(())
}

pub fn path_is_protected(protected: &[PathBuf], p: &Path) -> bool {
    protected.iter().any(|x| is_within(x, p))
}
