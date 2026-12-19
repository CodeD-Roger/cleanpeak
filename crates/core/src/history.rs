//! Journal local des opérations (JSON Lines, ajout seul).

use crate::model::SkipCount;
use serde::{Deserialize, Serialize};
use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum OpKind {
    Scan,
    Cleanup,
    Restore,
    Recovery,
    /// Purge de la quarantaine (manuelle ou automatique).
    Purge,
    /// Corbeille de Windows vidée.
    EmptyBin,
    SystemCleanup,
    /// Clés de registre laissées par une application désinstallée, retirées après copie.
    Registry,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum OpStatus {
    Ok,
    Partial,
    Failed,
    Cancelled,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct HistoryEntry {
    pub id: String,
    pub at: i64,
    pub kind: OpKind,
    pub status: OpStatus,
    pub files: u64,
    pub bytes_selected: u64,
    pub bytes_moved: u64,
    pub bytes_freed: u64,
    #[serde(default)]
    pub skipped: Vec<SkipCount>,
    #[serde(default)]
    pub error: Option<String>,
    /// Mode d'un nettoyage ; absent dans les historiques d'avant le 2026-12-18 (= quarantaine).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mode: Option<crate::model::DeletionMode>,
}

pub struct History {
    path: PathBuf,
}

impl History {
    pub fn new(dir: &Path) -> Self {
        Self {
            path: dir.join("history.jsonl"),
        }
    }

    pub fn append(&self, e: &HistoryEntry) -> std::io::Result<()> {
        if let Some(p) = self.path.parent() {
            std::fs::create_dir_all(p)?;
        }
        let mut f = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&self.path)?;
        let mut line = serde_json::to_vec(e)?;
        line.push(b'\n');
        f.write_all(&line)?;
        f.sync_data()
    }

    /// Les `limit` dernières entrées, la plus récente d'abord. Une ligne illisible est
    /// comptée, pas ignorée en silence.
    pub fn recent(&self, limit: usize) -> std::io::Result<(Vec<HistoryEntry>, usize)> {
        let f = match std::fs::File::open(&self.path) {
            Ok(f) => f,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok((vec![], 0)),
            Err(e) => return Err(e),
        };
        let mut all = vec![];
        let mut corrupt = 0;
        for line in std::io::BufReader::new(f).lines() {
            let line = line?;
            if line.trim().is_empty() {
                continue;
            }
            match serde_json::from_str::<HistoryEntry>(&line) {
                Ok(e) => all.push(e),
                Err(_) => corrupt += 1,
            }
        }
        all.reverse();
        all.truncate(limit);
        Ok((all, corrupt))
    }
}
