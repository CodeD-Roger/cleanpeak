//! Analyse de l'occupation d'un dossier : arborescence agrégée et plus gros fichiers.
//! Lecture seule, sans suivre de lien, sans lire le contenu des fichiers.

use crate::model::FileKind;
use crate::personal::PersonalFile;
use crate::safefs::{self, canonical_root, Expected, RootError};
use serde::{Deserialize, Serialize};
use std::cmp::Reverse;
use std::collections::{BTreeMap, BinaryHeap};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

pub const MAX_ENTRIES: u64 = 2_000_000;
pub const TOP_FILES: usize = 200;
/// Fichiers rendus pour un dossier (les plus gros), et total gardé en mémoire.
pub const FOLDER_FILES: usize = 500;
const LISTED_MAX: usize = 10_000;

#[derive(Clone, Debug)]
struct Node {
    parent: Option<u32>,
    name: String,
    size: u64,
    files: u64,
    children: Vec<u32>,
}

#[derive(Clone, Debug)]
struct BigFile {
    size: u64,
    parent: u32,
    name: String,
    modified: Option<i64>,
}

impl PartialEq for BigFile {
    fn eq(&self, o: &Self) -> bool {
        self.size == o.size
    }
}
impl Eq for BigFile {}
impl PartialOrd for BigFile {
    fn partial_cmp(&self, o: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(o))
    }
}
impl Ord for BigFile {
    fn cmp(&self, o: &Self) -> std::cmp::Ordering {
        self.size.cmp(&o.size)
    }
}

pub struct StorageTree {
    root: PathBuf,
    nodes: Vec<Node>,
    top: Vec<BigFile>,
    /// État constaté à l'analyse, même index que `top` ; `None` : fichier non relu.
    facts: Vec<Option<Expected>>,
    /// Fichiers listés dossier par dossier après l'analyse. Un numéro ne resservira jamais à un autre.
    listed: BTreeMap<u32, (u32, String, Expected)>,
    next: u32,
    pub summary: StorageSummary,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct StorageSummary {
    /// Identifie cette analyse : une action demandée pour une autre est refusée.
    pub scan_id: String,
    pub root_display: String,
    pub root_id: u32,
    pub total_bytes: u64,
    pub files: u64,
    pub dirs: u64,
    pub skipped_special: u64,
    pub unreadable: u64,
    pub truncated: bool,
    pub cancelled: bool,
    pub duration_ms: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct NodeView {
    pub id: u32,
    pub name: String,
    pub size: u64,
    pub files: u64,
    pub has_children: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct FileView {
    /// Index dans la liste des plus gros fichiers.
    pub id: u32,
    pub name: String,
    pub folder: String,
    pub size: u64,
    pub modified: Option<i64>,
    /// Peut être mis à la Corbeille depuis l'application.
    pub removable: bool,
}

#[derive(Debug, PartialEq, Eq)]
pub enum StorageError {
    Root(RootError),
}

pub fn analyze(
    root: &Path,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(u64, u64),
) -> Result<StorageTree, StorageError> {
    let started = std::time::Instant::now();
    let root = canonical_root(root).map_err(StorageError::Root)?;
    let mut nodes = vec![Node {
        parent: None,
        name: root
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| root.to_string_lossy().into_owned()),
        size: 0,
        files: 0,
        children: vec![],
    }];
    let mut heap: BinaryHeap<Reverse<BigFile>> = BinaryHeap::new();
    let mut s = StorageSummary {
        scan_id: crate::engine::random_id(),
        root_display: root
            .to_string_lossy()
            .trim_start_matches(r"\\?\")
            .to_string(),
        root_id: 0,
        total_bytes: 0,
        files: 0,
        dirs: 0,
        skipped_special: 0,
        unreadable: 0,
        truncated: false,
        cancelled: false,
        duration_ms: 0,
    };
    let mut stack: Vec<(PathBuf, u32)> = vec![(root.clone(), 0)];
    let mut seen = 0u64;
    'walk: while let Some((dir, id)) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else {
            s.unreadable += 1;
            continue;
        };
        for entry in entries {
            if cancel.load(Ordering::Relaxed) {
                s.cancelled = true;
                break 'walk;
            }
            seen += 1;
            if seen > MAX_ENTRIES {
                s.truncated = true;
                break 'walk;
            }
            if seen.is_multiple_of(2_000) {
                progress(seen, s.total_bytes);
            }
            let Ok(entry) = entry else {
                s.unreadable += 1;
                continue;
            };
            let name = entry.file_name().to_string_lossy().into_owned();
            let Ok(meta) = std::fs::symlink_metadata(entry.path()) else {
                s.unreadable += 1;
                continue;
            };
            match safefs::kind_of(&meta) {
                FileKind::Special => s.skipped_special += 1,
                FileKind::Directory => {
                    let child = nodes.len() as u32;
                    nodes.push(Node {
                        parent: Some(id),
                        name,
                        size: 0,
                        files: 0,
                        children: vec![],
                    });
                    nodes[id as usize].children.push(child);
                    s.dirs += 1;
                    stack.push((entry.path(), child));
                }
                FileKind::Regular => {
                    let size = meta.len();
                    nodes[id as usize].size += size;
                    nodes[id as usize].files += 1;
                    s.files += 1;
                    s.total_bytes += size;
                    let f = BigFile {
                        size,
                        parent: id,
                        name,
                        modified: safefs::mtime_secs(&meta),
                    };
                    if heap.len() < TOP_FILES {
                        heap.push(Reverse(f));
                    } else if heap.peek().is_some_and(|m| m.0.size < size) {
                        heap.pop();
                        heap.push(Reverse(f));
                    }
                }
            }
        }
    }
    // Les enfants ont toujours un index supérieur à leur parent : un parcours inverse agrège.
    for i in (1..nodes.len()).rev() {
        let (size, files) = (nodes[i].size, nodes[i].files);
        let p = nodes[i].parent.expect("non racine") as usize;
        nodes[p].size += size;
        nodes[p].files += files;
    }
    let mut top: Vec<BigFile> = heap.into_iter().map(|r| r.0).collect();
    top.sort_by_key(|f| std::cmp::Reverse(f.size));
    s.duration_ms = started.elapsed().as_millis() as u64;
    progress(seen, s.total_bytes);
    let mut tree = StorageTree {
        root,
        nodes,
        top,
        facts: vec![],
        listed: BTreeMap::new(),
        next: TOP_FILES as u32,
        summary: s,
    };
    tree.facts = (0..tree.top.len() as u32)
        .map(|i| {
            let f = safefs::probe(&tree.file_path(i)?).ok()?;
            (f.kind == FileKind::Regular).then(|| Expected::from_facts(&f))
        })
        .collect();
    Ok(tree)
}

impl StorageTree {
    pub fn children(&self, id: u32) -> Option<Vec<NodeView>> {
        let n = self.nodes.get(id as usize)?;
        let mut v: Vec<NodeView> = n
            .children
            .iter()
            .map(|&c| {
                let c_node = &self.nodes[c as usize];
                NodeView {
                    id: c,
                    name: c_node.name.clone(),
                    size: c_node.size,
                    files: c_node.files,
                    has_children: !c_node.children.is_empty(),
                }
            })
            .collect();
        v.sort_by(|a, b| b.size.cmp(&a.size).then(a.name.cmp(&b.name)));
        Some(v)
    }

    pub fn node(&self, id: u32) -> Option<NodeView> {
        let n = self.nodes.get(id as usize)?;
        Some(NodeView {
            id,
            name: n.name.clone(),
            size: n.size,
            files: n.files,
            has_children: !n.children.is_empty(),
        })
    }

    /// Fichiers directement dans le dossier `id` : taille et nombre (agrégat).
    pub fn own_files(&self, id: u32) -> Option<(u64, u64)> {
        let n = self.nodes.get(id as usize)?;
        let child_size: u64 = n
            .children
            .iter()
            .map(|&c| self.nodes[c as usize].size)
            .sum();
        let child_files: u64 = n
            .children
            .iter()
            .map(|&c| self.nodes[c as usize].files)
            .sum();
        Some((n.size - child_size, n.files - child_files))
    }

    pub fn breadcrumb(&self, id: u32) -> Vec<NodeView> {
        let mut out = vec![];
        let mut cur = Some(id);
        while let Some(i) = cur {
            if let Some(v) = self.node(i) {
                out.push(v);
            }
            cur = self.nodes.get(i as usize).and_then(|n| n.parent);
        }
        out.reverse();
        out
    }

    pub fn top_files(&self) -> Vec<FileView> {
        self.top
            .iter()
            .enumerate()
            .map(|(i, f)| FileView {
                id: i as u32,
                name: f.name.clone(),
                folder: self.relative(f.parent),
                size: f.size,
                modified: f.modified,
                removable: self.facts[i].is_some(),
            })
            .collect()
    }

    fn relative(&self, id: u32) -> String {
        let crumbs = self.breadcrumb(id);
        crumbs
            .iter()
            .skip(1)
            .map(|n| n.name.as_str())
            .collect::<Vec<_>>()
            .join(std::path::MAIN_SEPARATOR_STR)
    }

    /// Chemin réel d'un dossier, pour « afficher dans l'explorateur » uniquement.
    pub fn node_path(&self, id: u32) -> Option<PathBuf> {
        self.nodes.get(id as usize)?;
        let mut p = self.root.clone();
        for n in self.breadcrumb(id).iter().skip(1) {
            p.push(&n.name);
        }
        Some(p)
    }

    /// Fichier à mettre à la Corbeille, avec son état constaté à l'analyse.
    pub fn personal(&self, id: u32) -> Option<PersonalFile> {
        let expected = match self.listed.get(&id) {
            Some((_, _, e)) => *e,
            None => (*self.facts.get(id as usize)?)?,
        };
        Some(PersonalFile {
            path: self.file_path(id)?,
            root: self.root.clone(),
            expected,
        })
    }

    /// Dossier de l'arbre situé à ce chemin.
    pub fn node_at(&self, path: &Path) -> Option<u32> {
        let path = std::fs::canonicalize(path).ok()?;
        let mut id = 0;
        for part in path.strip_prefix(&self.root).ok()?.components() {
            let name = part.as_os_str().to_string_lossy();
            id = *self.nodes[id as usize]
                .children
                .iter()
                .find(|c| self.nodes[**c as usize].name == name)?;
        }
        Some(id)
    }

    /// Plus gros fichiers d'un dossier (et de ses sous-dossiers si `deep`), relus sur le disque avec leur
    /// état actuel. `bool` : liste incomplète (plafond atteint ou dossier illisible).
    pub fn folder_files(&mut self, id: u32, deep: bool) -> Option<(Vec<FileView>, bool)> {
        self.nodes.get(id as usize)?;
        let mut found: Vec<(u32, String, Expected)> = vec![];
        let (mut partial, mut seen) = (false, 0u32);
        let mut stack = vec![id];
        'all: while let Some(dir) = stack.pop() {
            if deep {
                stack.extend(&self.nodes[dir as usize].children);
            }
            let path = self.node_path(dir)?;
            // Un dossier remplacé par un lien depuis l'analyse n'est pas suivi.
            let real = std::fs::symlink_metadata(&path)
                .is_ok_and(|m| safefs::kind_of(&m) == FileKind::Directory);
            let Some(entries) = real.then(|| std::fs::read_dir(&path).ok()).flatten() else {
                partial = true;
                continue;
            };
            for entry in entries {
                seen += 1;
                if seen > 50_000 {
                    partial = true;
                    break 'all;
                }
                let Ok(entry) = entry else {
                    partial = true;
                    continue;
                };
                let Ok(meta) = std::fs::symlink_metadata(entry.path()) else {
                    partial = true;
                    continue;
                };
                if safefs::kind_of(&meta) != FileKind::Regular {
                    continue;
                }
                match (safefs::probe(&entry.path()), entry.file_name().to_str()) {
                    (Ok(f), Some(name)) if f.kind == FileKind::Regular => {
                        found.push((dir, name.to_string(), Expected::from_facts(&f)))
                    }
                    _ => partial = true,
                }
            }
        }
        found.sort_by_key(|f| Reverse(f.2.size));
        partial |= found.len() > FOLDER_FILES;
        found.truncate(FOLDER_FILES);
        let mut out = vec![];
        for f in found {
            let id = self.next;
            self.next = self.next.checked_add(1)?;
            self.listed.insert(id, f);
            out.push(id);
        }
        while self.listed.len() > LISTED_MAX {
            self.listed.pop_first();
        }
        let views = out
            .into_iter()
            .filter_map(|id| {
                let (parent, name, e) = self.listed.get(&id)?;
                Some(FileView {
                    id,
                    name: name.clone(),
                    folder: self.relative(*parent),
                    size: e.size,
                    modified: std::fs::symlink_metadata(self.file_path(id)?)
                        .ok()
                        .and_then(|m| safefs::mtime_secs(&m)),
                    removable: true,
                })
            })
            .collect();
        Some((views, partial))
    }

    pub fn file_path(&self, id: u32) -> Option<PathBuf> {
        if let Some((parent, name, _)) = self.listed.get(&id) {
            return Some(self.node_path(*parent)?.join(name));
        }
        let f = self.top.get(id as usize)?;
        Some(self.node_path(f.parent)?.join(&f.name))
    }
}
