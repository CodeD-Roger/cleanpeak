//! Quarantaine restaurable, avec manifeste transactionnel.
//!
//! Protocole : le manifeste est écrit (état `in_progress`, éléments `pending`) **avant**
//! le premier déplacement, puis réécrit atomiquement après chaque élément. Au démarrage,
//! [`Quarantine::recover`] réconcilie une opération interrompue : un élément `pending`
//! présent dans la quarantaine avec la bonne identité devient `moved`, sinon `skipped`.
//! Aucune purge n'existe en alpha.

use crate::model::{now_secs, FileIdentity, RestoreOutcome, SkipReason};
use crate::safefs::{self, canonical_root, is_within, move_verified, Expected};
use serde::{Deserialize, Serialize};
use std::io::Write;
use std::path::{Path, PathBuf};

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum OpState {
    InProgress,
    Complete,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "snake_case", tag = "kind")]
pub enum ItemStatus {
    Pending,
    Moved,
    Skipped { reason: SkipReason },
    Restored { to: PathBuf },
    RestoreFailed { reason: SkipReason },
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Item {
    pub n: u32,
    pub rule_id: String,
    pub root: PathBuf,
    pub original: PathBuf,
    pub size: u64,
    pub modified: Option<i64>,
    pub identity: FileIdentity,
    pub status: ItemStatus,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Manifest {
    pub version: u32,
    pub operation_id: String,
    pub created_at: i64,
    pub state: OpState,
    pub items: Vec<Item>,
}

/// Vue d'une opération pour l'interface.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct OperationView {
    pub operation_id: String,
    pub created_at: i64,
    pub in_quarantine: u64,
    pub bytes_in_quarantine: u64,
    pub restored: u64,
    pub items: Vec<ItemView>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct ItemView {
    pub n: u32,
    pub rule_id: String,
    /// Chemin d'origine, pour affichage seulement.
    pub original: String,
    pub size: u64,
    pub status: String,
}

pub struct Quarantine {
    base: PathBuf,
}

impl Quarantine {
    /// Ouvre (et crée si besoin) la quarantaine. Refuse une base qui serait un lien.
    pub fn open(base: &Path) -> std::io::Result<Self> {
        std::fs::create_dir_all(base)?;
        let canon = canonical_root(base)
            .map_err(|e| std::io::Error::other(format!("quarantaine invalide : {e:?}")))?;
        Ok(Self { base: canon })
    }

    pub fn base(&self) -> &Path {
        &self.base
    }

    fn op_dir(&self, op: &str) -> PathBuf {
        self.base.join(op)
    }

    fn file_path(&self, op: &str, n: u32) -> PathBuf {
        self.op_dir(op).join("files").join(n.to_string())
    }

    pub fn begin(&self, manifest: &Manifest) -> std::io::Result<()> {
        valid_op_id(&manifest.operation_id)?;
        std::fs::create_dir_all(self.op_dir(&manifest.operation_id).join("files"))?;
        self.save(manifest)
    }

    /// Écriture atomique : fichier temporaire synchronisé puis renommage.
    pub fn save(&self, m: &Manifest) -> std::io::Result<()> {
        let dir = self.op_dir(&m.operation_id);
        let tmp = dir.join("manifest.json.tmp");
        let mut f = std::fs::File::create(&tmp)?;
        f.write_all(&serde_json::to_vec_pretty(m)?)?;
        f.sync_all()?;
        drop(f);
        std::fs::rename(&tmp, dir.join("manifest.json"))
    }

    pub fn load(&self, op: &str) -> std::io::Result<Manifest> {
        valid_op_id(op)?;
        let raw = std::fs::read(self.op_dir(op).join("manifest.json"))?;
        serde_json::from_slice(&raw).map_err(std::io::Error::other)
    }

    /// Déplace un élément en quarantaine. L'appelant a déjà revalidé la règle.
    pub fn move_in(&self, m: &mut Manifest, idx: usize) -> Result<(), SkipReason> {
        let item = &m.items[idx];
        let expected = Expected {
            identity: item.identity,
            size: item.size,
            modified: item.modified,
        };
        let dest = self.file_path(&m.operation_id, item.n);
        let res = move_verified(&item.original, &expected, &item.root, &dest);
        m.items[idx].status = match res {
            Ok(_) => ItemStatus::Moved,
            Err(reason) => ItemStatus::Skipped { reason },
        };
        self.save(m).map_err(|_| SkipReason::IoError)?;
        res.map(|_| ())
    }

    pub fn list(&self) -> Vec<OperationView> {
        let mut out = vec![];
        let Ok(entries) = std::fs::read_dir(&self.base) else {
            return out;
        };
        for e in entries.flatten() {
            let Some(name) = e.file_name().to_str().map(str::to_owned) else {
                continue;
            };
            let Ok(m) = self.load(&name) else { continue };
            let mut v = OperationView {
                operation_id: m.operation_id.clone(),
                created_at: m.created_at,
                in_quarantine: 0,
                bytes_in_quarantine: 0,
                restored: 0,
                items: vec![],
            };
            for it in &m.items {
                let status = match &it.status {
                    ItemStatus::Moved => {
                        v.in_quarantine += 1;
                        v.bytes_in_quarantine += it.size;
                        "moved"
                    }
                    ItemStatus::Restored { .. } => {
                        v.restored += 1;
                        "restored"
                    }
                    ItemStatus::Pending => "pending",
                    ItemStatus::Skipped { .. } => continue,
                    ItemStatus::RestoreFailed { .. } => {
                        v.in_quarantine += 1;
                        v.bytes_in_quarantine += it.size;
                        "restore_failed"
                    }
                };
                v.items.push(ItemView {
                    n: it.n,
                    rule_id: it.rule_id.clone(),
                    original: it.original.to_string_lossy().into_owned(),
                    size: it.size,
                    status: status.into(),
                });
            }
            if !v.items.is_empty() {
                out.push(v);
            }
        }
        out.sort_by_key(|o| std::cmp::Reverse(o.created_at));
        out
    }

    /// Réconcilie les opérations interrompues. Renvoie le nombre d'opérations réparées.
    pub fn recover(&self) -> usize {
        let mut repaired = 0;
        let Ok(entries) = std::fs::read_dir(&self.base) else {
            return 0;
        };
        for e in entries.flatten() {
            let Some(name) = e.file_name().to_str().map(str::to_owned) else {
                continue;
            };
            let Ok(mut m) = self.load(&name) else {
                continue;
            };
            if m.state != OpState::InProgress {
                continue;
            }
            for i in 0..m.items.len() {
                if m.items[i].status != ItemStatus::Pending {
                    continue;
                }
                let q = self.file_path(&m.operation_id, m.items[i].n);
                let in_quarantine = safefs::probe(&q)
                    .map(|f| f.identity == m.items[i].identity && f.size == m.items[i].size)
                    .unwrap_or(false);
                m.items[i].status = if in_quarantine {
                    ItemStatus::Moved
                } else {
                    ItemStatus::Skipped {
                        reason: SkipReason::IoError,
                    }
                };
            }
            m.state = OpState::Complete;
            if self.save(&m).is_ok() {
                repaired += 1;
            }
        }
        repaired
    }

    /// Restaure tout ou partie d'une opération. Jamais d'écrasement : en cas de
    /// collision, le fichier revient sous un nom « (restauré N) ».
    pub fn restore(&self, op: &str, only: Option<&[u32]>) -> std::io::Result<RestoreOutcome> {
        let mut m = self.load(op)?;
        let mut out = RestoreOutcome {
            operation_id: op.into(),
            restored: 0,
            renamed_on_collision: 0,
            failed: vec![],
        };
        let mut failures = vec![];
        for i in 0..m.items.len() {
            let it = m.items[i].clone();
            if let Some(sel) = only {
                if !sel.contains(&it.n) {
                    continue;
                }
            }
            if !matches!(
                it.status,
                ItemStatus::Moved | ItemStatus::RestoreFailed { .. }
            ) {
                continue;
            }
            match self.restore_one(&m.operation_id, &it) {
                Ok((to, renamed)) => {
                    out.restored += 1;
                    if renamed {
                        out.renamed_on_collision += 1;
                    }
                    m.items[i].status = ItemStatus::Restored { to };
                }
                Err(reason) => {
                    failures.push(reason);
                    m.items[i].status = ItemStatus::RestoreFailed { reason };
                }
            }
            self.save(&m)?;
        }
        out.failed = crate::model::count_skips(failures);
        Ok(out)
    }

    fn restore_one(&self, op: &str, it: &Item) -> Result<(PathBuf, bool), SkipReason> {
        let src = self.file_path(op, it.n);
        let parent = it.original.parent().ok_or(SkipReason::OutsideRoot)?;
        let name = it.original.file_name().ok_or(SkipReason::OutsideRoot)?;
        // La racine d'origine doit toujours exister et être un vrai dossier.
        let root = canonical_root(&it.root).map_err(|_| SkipReason::Vanished)?;
        if root != it.root || !is_within(&root, parent) {
            return Err(SkipReason::OutsideRoot);
        }
        std::fs::create_dir_all(parent).map_err(|_| SkipReason::AccessDenied)?;
        // Aucun ancêtre ne doit avoir été remplacé par un lien vers ailleurs.
        let real_parent = std::fs::canonicalize(parent).map_err(|_| SkipReason::IoError)?;
        if !is_within(&root, &real_parent) {
            return Err(SkipReason::OutsideRoot);
        }
        let expected = Expected {
            identity: it.identity,
            size: it.size,
            modified: it.modified,
        };
        let mut target = real_parent.join(name);
        let mut renamed = false;
        for attempt in 1..=50u32 {
            if std::fs::symlink_metadata(&target).is_err() {
                match move_verified(&src, &expected, &self.base, &target) {
                    Ok(_) => return Ok((target, renamed)),
                    // Collision apparue entre-temps : on essaie le nom suivant.
                    Err(SkipReason::IoError) if std::fs::symlink_metadata(&target).is_ok() => {}
                    Err(e) => return Err(e),
                }
            }
            renamed = true;
            target = real_parent.join(collision_name(&name.to_string_lossy(), attempt));
        }
        Err(SkipReason::IoError)
    }
}

fn valid_op_id(op: &str) -> std::io::Result<()> {
    if !op.is_empty()
        && op.len() <= 64
        && op.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
    {
        Ok(())
    } else {
        Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "identifiant d'opération invalide",
        ))
    }
}

pub fn collision_name(name: &str, n: u32) -> String {
    let suffix = if n == 1 {
        " (restored)".to_string()
    } else {
        format!(" (restored {n})")
    };
    match name.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => format!("{stem}{suffix}.{ext}"),
        _ => format!("{name}{suffix}"),
    }
}

pub fn new_manifest(operation_id: String, items: Vec<Item>) -> Manifest {
    Manifest {
        version: 1,
        operation_id,
        created_at: now_secs(),
        state: OpState::InProgress,
        items,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn collision_names() {
        assert_eq!(collision_name("a.tmp", 1), "a (restored).tmp");
        assert_eq!(collision_name("a.tmp", 3), "a (restored 3).tmp");
        assert_eq!(collision_name(".hidden", 1), ".hidden (restored)");
        assert_eq!(collision_name("noext", 2), "noext (restored 2)");
    }

    #[test]
    fn op_ids_cannot_traverse() {
        assert!(valid_op_id("20261215-abc").is_ok());
        assert!(valid_op_id("../x").is_err());
        assert!(valid_op_id("a\\b").is_err());
        assert!(valid_op_id("").is_err());
    }
}
