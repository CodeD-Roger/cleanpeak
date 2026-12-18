//! Journal préalable des modes sans manifeste (suppression définitive, Corbeille) — revue Codex
//! E16. Aucune mutation sans intention durable : chaque petit lot est écrit et synchronisé AVANT
//! d'être exécuté, puis son résultat. Après un arrêt brutal, la reprise constate l'état réel et le
//! consigne dans l'historique ; elle ne relance jamais une suppression.

use crate::history::{HistoryEntry, OpKind, OpStatus};
use crate::model::{count_skips, DeletionMode, FileIdentity, SkipReason};
use crate::safefs::{self, Expected};
use serde::{Deserialize, Serialize};
use std::io::Write;
use std::path::{Path, PathBuf};

const VERSION: u32 = 1;
/// Fichiers par intention : borne le nombre d'éléments indéterminés après une coupure.
pub const BATCH: usize = 64;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Intent {
    pub path: PathBuf,
    pub identity: FileIdentity,
    pub size: u64,
    pub precise_mtime: Option<i64>,
}

impl Intent {
    pub fn new(path: &Path, e: &Expected) -> Self {
        Self {
            path: path.to_path_buf(),
            identity: e.identity,
            size: e.size,
            precise_mtime: e.precise_mtime,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(tag = "kind", rename_all = "snake_case")]
enum Record {
    Start {
        version: u32,
        operation_id: String,
        at: i64,
        mode: DeletionMode,
        requested: u64,
        bytes_selected: u64,
    },
    Intent {
        items: Vec<Intent>,
    },
    /// Résultat de l'intention précédente, dans l'ordre : `None` = fait.
    Result {
        outcomes: Vec<Option<SkipReason>>,
    },
}

pub struct Journal {
    file: std::fs::File,
    path: PathBuf,
}

impl Journal {
    /// Crée le journal d'une opération. En cas d'échec, l'appelant ne doit toucher à rien.
    pub fn create(
        dir: &Path,
        operation_id: &str,
        at: i64,
        mode: DeletionMode,
        requested: u64,
        bytes_selected: u64,
    ) -> std::io::Result<Self> {
        std::fs::create_dir_all(dir)?;
        let _guard = safefs::DirGuard::open(dir)?;
        let path = dir.join(format!("{operation_id}.jsonl"));
        let file = std::fs::OpenOptions::new()
            .append(true)
            .create_new(true)
            .open(&path)?;
        let mut j = Self { file, path };
        j.write(&Record::Start {
            version: VERSION,
            operation_id: operation_id.into(),
            at,
            mode,
            requested,
            bytes_selected,
        })?;
        Ok(j)
    }

    fn write(&mut self, r: &Record) -> std::io::Result<()> {
        let mut line = serde_json::to_vec(r)?;
        line.push(b'\n');
        self.file.write_all(&line)?;
        self.file.sync_data()
    }

    pub fn intent(&mut self, items: Vec<Intent>) -> std::io::Result<()> {
        self.write(&Record::Intent { items })
    }

    pub fn result(&mut self, outcomes: Vec<Option<SkipReason>>) -> std::io::Result<()> {
        self.write(&Record::Result { outcomes })
    }

    /// L'opération figure dans l'historique : le journal n'a plus d'utilité.
    pub fn close(self) -> std::io::Result<()> {
        let Self { file, path } = self;
        drop(file);
        std::fs::remove_file(path)
    }
}

/// Reconstitue le bilan d'une opération interrompue en constatant l'état réel des fichiers.
fn summarize(raw: &[u8]) -> Option<HistoryEntry> {
    // Une dernière ligne tronquée par la coupure est normale : elle n'a été suivie d'aucune
    // mutation (l'intention est synchronisée avant). On s'arrête à la première ligne illisible.
    let mut records = raw
        .split(|b| *b == b'\n')
        .map_while(|l| serde_json::from_slice::<Record>(l).ok());
    let Some(Record::Start {
        version: VERSION,
        operation_id,
        at,
        mode,
        requested,
        bytes_selected,
    }) = records.next()
    else {
        return None;
    };
    let (mut done, mut bytes, mut gone, mut unknown) = (0u64, 0u64, 0u64, 0u64);
    let mut skipped = vec![];
    let mut open: Vec<Intent> = vec![];
    for r in records {
        match r {
            Record::Start { .. } => return None,
            Record::Intent { items } => open = items,
            Record::Result { outcomes } => {
                if outcomes.len() != open.len() {
                    return None;
                }
                for (it, o) in open.drain(..).zip(outcomes) {
                    match o {
                        None => {
                            done += 1;
                            bytes += it.size;
                        }
                        Some(reason) => skipped.push(reason),
                    }
                }
            }
        }
    }
    for it in &open {
        match safefs::probe(&it.path) {
            Ok(f)
                if f.identity == it.identity
                    && f.size == it.size
                    && f.precise_mtime == it.precise_mtime => {}
            // Absent, ou remplacé par un autre fichier : l'original n'est plus là.
            Ok(_) => gone += 1,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => gone += 1,
            Err(_) => unknown += 1,
        }
    }
    let left = requested.saturating_sub(done + gone + unknown + skipped.len() as u64);
    Some(HistoryEntry {
        id: operation_id,
        at,
        kind: OpKind::Cleanup,
        status: OpStatus::Partial,
        files: done,
        bytes_selected,
        bytes_moved: bytes,
        bytes_freed: if mode == DeletionMode::Permanent {
            bytes
        } else {
            0
        },
        skipped: count_skips(skipped),
        error: Some(format!(
            "nettoyage interrompu : {done} fichier(s) confirmé(s), {gone} absent(s) sans confirmation, {unknown} non vérifiable(s), {left} laissé(s) en place"
        )),
        mode: Some(mode),
    })
}

/// Au démarrage : consigne chaque opération interrompue (`record`), puis retire son journal.
/// `known` : opération déjà dans l'historique (coupure juste avant le retrait). Un journal
/// illisible est mis de côté et compté, jamais effacé. Renvoie (reprises, illisibles).
pub fn recover(
    dir: &Path,
    known: &dyn Fn(&str) -> bool,
    record: &dyn Fn(&HistoryEntry) -> std::io::Result<()>,
) -> std::io::Result<(usize, usize)> {
    let entries = match std::fs::read_dir(dir) {
        Ok(e) => e,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok((0, 0)),
        Err(e) => return Err(e),
    };
    let _guard = safefs::DirGuard::open(dir)?;
    let (mut recovered, mut invalid) = (0, 0);
    for e in entries {
        let path = e?.path();
        if path.extension().is_none_or(|x| x != "jsonl") {
            continue;
        }
        match summarize(&std::fs::read(&path)?) {
            Some(entry) => {
                if !known(&entry.id) {
                    record(&entry)?;
                    recovered += 1;
                }
                std::fs::remove_file(&path)?;
            }
            None => {
                std::fs::rename(&path, path.with_extension("illisible"))?;
                invalid += 1;
            }
        }
    }
    Ok((recovered, invalid))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    fn intent(p: &Path) -> Intent {
        Intent::new(p, &Expected::from_facts(&safefs::probe(p).unwrap()))
    }

    #[test]
    fn interrupted_operation_is_reported_from_the_real_state() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path().canonicalize().unwrap();
        let f = |n: &str| {
            let p = base.join(n);
            std::fs::write(&p, b"12345").unwrap();
            p
        };
        let (a, b, c) = (f("a"), f("b"), f("c"));
        let ops = base.join("operations");
        let mut j = Journal::create(&ops, "op-1", 5, DeletionMode::Permanent, 5, 25).unwrap();
        j.intent(vec![intent(&a)]).unwrap();
        std::fs::remove_file(&a).unwrap();
        j.result(vec![None]).unwrap();
        j.intent(vec![intent(&b), intent(&c)]).unwrap();
        std::fs::remove_file(&b).unwrap();
        // Coupure ici, au milieu d'une écriture.
        j.file.write_all(b"{\"kind\":\"res").unwrap();
        drop(j);

        let seen = RefCell::new(vec![]);
        let rec = |e: &HistoryEntry| {
            seen.borrow_mut().push(e.clone());
            Ok(())
        };
        assert_eq!(recover(&ops, &|_| false, &rec).unwrap(), (1, 0));
        let e = seen.borrow()[0].clone();
        assert_eq!((e.files, e.bytes_freed), (1, 5));
        assert_eq!(e.status, OpStatus::Partial);
        let msg = e.error.unwrap();
        assert!(msg.contains("1 absent(s)"), "{msg}");
        assert!(msg.contains("3 laissé(s)"), "{msg}");
        // Le fichier intact n'est jamais retouché, et la reprise ne se répète pas.
        assert!(c.exists());
        assert_eq!(recover(&ops, &|_| false, &rec).unwrap(), (0, 0));
    }

    #[test]
    fn known_operation_is_not_recorded_twice_and_garbage_is_kept_aside() {
        let d = tempfile::tempdir().unwrap();
        let ops = d.path().canonicalize().unwrap().join("operations");
        drop(Journal::create(&ops, "op-1", 5, DeletionMode::RecycleBin, 1, 1).unwrap());
        std::fs::write(ops.join("x.jsonl"), b"pas du json").unwrap();
        let never = |_: &HistoryEntry| -> std::io::Result<()> { panic!("déjà consignée") };
        assert_eq!(recover(&ops, &|id| id == "op-1", &never).unwrap(), (0, 1));
        assert!(ops.join("x.illisible").exists());
        assert!(!ops.join("op-1.jsonl").exists());
    }

    #[test]
    fn a_failed_history_write_keeps_the_journal() {
        let d = tempfile::tempdir().unwrap();
        let ops = d.path().canonicalize().unwrap().join("operations");
        drop(Journal::create(&ops, "op-1", 5, DeletionMode::Permanent, 1, 1).unwrap());
        let fail = |_: &HistoryEntry| Err(std::io::Error::other("disque plein"));
        assert!(recover(&ops, &|_| false, &fail).is_err());
        assert!(ops.join("op-1.jsonl").exists());
    }
}
