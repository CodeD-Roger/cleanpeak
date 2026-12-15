//! Orchestration : session d'analyse à usage unique, nettoyage réversible, historique.

use crate::history::{History, HistoryEntry, OpKind, OpStatus};
use crate::model::{
    count_skips, now_secs, CandidateView, CleanupOutcome, ScanProgress, ScanReport, SkipReason,
    CONTRACT_VERSION,
};
use crate::quarantine::{new_manifest, Item, ItemStatus, OpState, Quarantine};
use crate::rules::{builtin_rules, Rule};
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

pub struct Engine {
    roots: Roots,
    quarantine: Quarantine,
    history: History,
    protected: Vec<PathBuf>,
    mutation_enabled: bool,
    ttl: Duration,
    session: Mutex<Option<Session>>,
    op_lock: Mutex<()>,
    rules: Vec<Rule>,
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

impl Engine {
    /// `data_dir` : dossier de données d'Ardoise (quarantaine, historique).
    pub fn new(roots: Roots, data_dir: &Path, mutation_enabled: bool) -> std::io::Result<Self> {
        std::fs::create_dir_all(data_dir)?;
        let quarantine = Quarantine::open(&data_dir.join("quarantine"))?;
        let data_canon = std::fs::canonicalize(data_dir)?;
        let engine = Self {
            roots,
            history: History::new(&data_canon),
            protected: vec![data_canon, quarantine.base().to_path_buf()],
            quarantine,
            mutation_enabled,
            ttl: Duration::from_secs(30 * 60),
            session: Mutex::new(None),
            op_lock: Mutex::new(()),
            rules: builtin_rules(),
        };
        let repaired = engine.quarantine.recover();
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
            });
        }
        Ok(engine)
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

    /// Analyse en lecture seule. Remplace (et invalide) toute session précédente.
    pub fn scan(
        &self,
        settings: &Settings,
        cancel: &AtomicBool,
        progress: &mut dyn FnMut(ScanProgress),
    ) -> ScanReport {
        let started_at = now_secs();
        let ctx = ScanContext {
            roots: &self.roots,
            excluded: &settings.excluded_paths,
            protected: &self.protected,
            now: started_at,
            cancel,
        };
        let session_id = random_id();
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
                let id = format!("c{}", records.len());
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
        });
        report
    }

    /// Déplace en quarantaine les candidats choisis. La session est consommée,
    /// qu'il y ait succès ou non : un plan ne s'exécute qu'une fois.
    pub fn clean(
        &self,
        session_id: &str,
        ids: &[String],
        settings: &Settings,
    ) -> Result<CleanupOutcome, EngineError> {
        if !self.mutation_enabled {
            return Err(EngineError::Unsupported);
        }
        let _guard = self.op_lock.try_lock().map_err(|_| EngineError::Busy)?;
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
        selected.sort_by(|a, b| a.path.cmp(&b.path));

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
        for rec in &selected {
            let check = self
                .rules
                .iter()
                .find(|r| r.id == rec.rule_id)
                .ok_or(SkipReason::Changed)
                .and_then(|rule| {
                    if settings.disabled_rules.iter().any(|d| d == rule.id) {
                        Err(SkipReason::Excluded)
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
                    status: ItemStatus::Pending,
                }),
                Err(r) => skipped.push(r),
            }
        }

        let op = operation_id();
        let mut outcome = CleanupOutcome {
            contract: CONTRACT_VERSION,
            operation_id: op.clone(),
            requested: unique.len() as u64,
            moved: 0,
            bytes_selected,
            bytes_moved: 0,
            bytes_freed: 0,
            skipped: vec![],
        };
        if !items.is_empty() {
            let mut manifest = new_manifest(op.clone(), items);
            self.quarantine
                .begin(&manifest)
                .map_err(|e| EngineError::Io(e.to_string()))?;
            for i in 0..manifest.items.len() {
                match self.quarantine.move_in(&mut manifest, i) {
                    Ok(()) => {
                        outcome.moved += 1;
                        outcome.bytes_moved += manifest.items[i].size;
                    }
                    Err(r) => skipped.push(r),
                }
            }
            manifest.state = OpState::Complete;
            self.quarantine
                .save(&manifest)
                .map_err(|e| EngineError::Io(e.to_string()))?;
        }
        outcome.skipped = count_skips(skipped);
        let status = if outcome.moved == outcome.requested {
            OpStatus::Ok
        } else if outcome.moved == 0 {
            OpStatus::Failed
        } else {
            OpStatus::Partial
        };
        let _ = self.history.append(&HistoryEntry {
            id: op,
            at: now_secs(),
            kind: OpKind::Cleanup,
            status,
            files: outcome.moved,
            bytes_selected,
            bytes_moved: outcome.bytes_moved,
            bytes_freed: 0,
            skipped: outcome.skipped.clone(),
            error: None,
        });
        Ok(outcome)
    }

    pub fn restore(
        &self,
        operation_id: &str,
        only: Option<&[u32]>,
    ) -> Result<crate::model::RestoreOutcome, EngineError> {
        if !self.mutation_enabled {
            return Err(EngineError::Unsupported);
        }
        let _guard = self.op_lock.try_lock().map_err(|_| EngineError::Busy)?;
        let out = self
            .quarantine
            .restore(operation_id, only)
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
