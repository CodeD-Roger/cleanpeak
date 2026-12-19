//! Fichiers personnels : recherche de doublons exacts et mise à la Corbeille d'éléments choisis un
//! par un. Jamais de suppression directe ; jamais un dossier du système ou des applications ; jamais
//! le dernier exemplaire intact d'un groupe de doublons (vérifié ici, pas seulement à l'écran).

use crate::model::{FileFacts, FileKind, SkipReason};
use crate::safefs::{self, canonical_root, is_within, Expected, RootError};
use crate::storage::{FileView, MAX_ENTRIES};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

/// En dessous, un doublon ne libère rien de visible et il y en a des milliers.
pub const MIN_SIZE: u64 = 100 * 1024;
/// Groupes rendus à l'interface, les plus lourds d'abord.
pub const MAX_GROUPS: usize = 500;
const EDGE: u64 = 64 * 1024;

/// Un fichier personnel relevé par une analyse, avec ce qui doit être inchangé au moment d'agir.
#[derive(Clone, Debug)]
pub struct PersonalFile {
    pub path: PathBuf,
    pub root: PathBuf,
    pub expected: Expected,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct DuplicateGroup {
    /// Taille d'UN exemplaire ; images similaires : celle de la plus lourde.
    pub size: u64,
    /// Du plus ancien au plus récent (images similaires : de la plus lourde à la plus légère) ; `id` unique dans toute l'analyse.
    pub files: Vec<FileView>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct DuplicateReport {
    pub scan_id: String,
    pub root_display: String,
    pub groups: Vec<DuplicateGroup>,
    /// Place occupée par les exemplaires en trop de TOUS les groupes trouvés.
    pub wasted_bytes: u64,
    pub total_groups: u64,
    pub unreadable: u64,
    pub truncated: bool,
    pub cancelled: bool,
}

impl DuplicateReport {
    pub(crate) fn empty(scan_id: String, root: &Path) -> Self {
        Self {
            scan_id,
            root_display: root
                .to_string_lossy()
                .trim_start_matches(r"\\?\")
                .to_string(),
            groups: vec![],
            wasted_bytes: 0,
            total_groups: 0,
            unreadable: 0,
            truncated: false,
            cancelled: false,
        }
    }
}

pub struct Duplicates {
    pub report: DuplicateReport,
    files: Vec<PersonalFile>,
    /// Groupe de chaque fichier, même index que `files`.
    group: Vec<usize>,
}

impl Duplicates {
    /// Copie les faits de l’analyse pour ouvrir le fichier hors du verrou de session.
    pub fn preview_file(&self, id: u32) -> Option<PersonalFile> {
        self.files.get(id as usize).cloned()
    }

    pub fn path(&self, id: u32) -> Option<PathBuf> {
        self.files.get(id as usize).map(|f| f.path.clone())
    }

    /// Marque les fichiers que l'application a le droit de mettre à la Corbeille.
    pub fn check_removable(&mut self, allowed: &dyn Fn(&Path) -> bool) {
        for f in self.report.groups.iter_mut().flat_map(|g| &mut g.files) {
            f.removable = allowed(&self.files[f.id as usize].path);
        }
    }

    /// Répartit une sélection : fichiers à traiter, et refus. Un groupe dont aucun exemplaire NON
    /// choisi n'est encore intact est refusé en entier.
    pub fn select(&self, ids: &[u32]) -> Option<(Vec<PersonalFile>, Vec<SkipReason>)> {
        let mut chosen = vec![false; self.files.len()];
        for id in ids {
            *chosen.get_mut(*id as usize)? = true;
        }
        let mut survivor: HashMap<usize, bool> = HashMap::new();
        let (mut ok, mut refused) = (vec![], vec![]);
        for i in (0..self.files.len()).filter(|i| chosen[*i]) {
            let g = self.group[i];
            let kept = *survivor.entry(g).or_insert_with(|| {
                (0..self.files.len())
                    .any(|j| self.group[j] == g && !chosen[j] && intact(&self.files[j]))
            });
            if kept {
                ok.push(self.files[i].clone());
            } else {
                refused.push(SkipReason::LastCopy);
            }
        }
        Some((ok, refused))
    }
}

fn intact(f: &PersonalFile) -> bool {
    safefs::probe(&f.path)
        .is_ok_and(|x| x.kind == FileKind::Regular && Expected::from_facts(&x) == f.expected)
}

/// Dossiers où un « doublon » est normal : dossiers cachés, dépendances, corbeilles.
fn skip_dir(name: &str) -> bool {
    name.starts_with('.') || name.starts_with('$') || name.eq_ignore_ascii_case("node_modules")
}

/// Composants de logiciels : deux copies identiques servent à deux programmes.
fn is_component(name: &str) -> bool {
    const EXT: [&str; 8] = ["dll", "sys", "ocx", "pyd", "so", "dylib", "lib", "node"];
    Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| EXT.iter().any(|x| x.eq_ignore_ascii_case(e)))
}

/// Empreinte des deux extrémités (`full` = faux) ou du contenu entier ; `None` si interrompu.
fn digest(
    path: &Path,
    size: u64,
    full: bool,
    cancel: &AtomicBool,
    read: &mut dyn FnMut(u64),
) -> std::io::Result<Option<[u8; 32]>> {
    let mut f = std::fs::File::open(path)?;
    let mut h = Sha256::new();
    let mut buf = vec![0u8; if full { 1 << 20 } else { EDGE as usize }];
    if !full {
        for from in [0, size.saturating_sub(EDGE)] {
            f.seek(SeekFrom::Start(from))?;
            let want = EDGE.min(size) as usize;
            f.read_exact(&mut buf[..want])?;
            h.update(&buf[..want]);
        }
        return Ok(Some(h.finalize().into()));
    }
    loop {
        if cancel.load(Ordering::Relaxed) {
            return Ok(None);
        }
        let n = f.read(&mut buf)?;
        if n == 0 {
            return Ok(Some(h.finalize().into()));
        }
        h.update(&buf[..n]);
        read(n as u64);
    }
}

/// Fichiers retenus par `keep` (nom, taille) sous `root`, et nombre d'entrées parcourues.
pub(crate) fn walk(
    root: &Path,
    r: &mut DuplicateReport,
    skip: &dyn Fn(&Path) -> bool,
    keep: &dyn Fn(&str, u64) -> bool,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(u64, u64),
) -> (Vec<(u64, PathBuf)>, u64) {
    let mut stack = vec![root.to_path_buf()];
    let (mut out, mut seen) = (vec![], 0u64);
    'walk: while let Some(dir) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else {
            r.unreadable += 1;
            continue;
        };
        let (mut files, mut dirs, mut project) = (vec![], vec![], false);
        for entry in entries {
            if cancel.load(Ordering::Relaxed) {
                r.cancelled = true;
                break 'walk;
            }
            seen += 1;
            if seen > MAX_ENTRIES {
                r.truncated = true;
                break 'walk;
            }
            if seen.is_multiple_of(2_000) {
                progress(seen, 0);
            }
            let Ok(entry) = entry else {
                r.unreadable += 1;
                continue;
            };
            let name = entry.file_name().to_string_lossy().into_owned();
            let Ok(meta) = std::fs::symlink_metadata(entry.path()) else {
                r.unreadable += 1;
                continue;
            };
            project |= name == ".git";
            match safefs::kind_of(&meta) {
                FileKind::Special => {}
                FileKind::Directory => {
                    if !skip_dir(&name) && !skip(&entry.path()) {
                        dirs.push(entry.path());
                    }
                }
                FileKind::Regular => {
                    if keep(&name, meta.len())
                        && !safefs::suspicious_name(&name)
                        && !skip(&entry.path())
                    {
                        files.push((meta.len(), entry.path()));
                    }
                }
            }
        }
        // Dépôt de code : ses fichiers répétés sont voulus.
        if !project {
            stack.extend(dirs);
            out.extend(files);
        }
    }
    (out, seen)
}

/// Cherche les fichiers au contenu strictement identique sous `root`. Lecture seule. `skip` :
/// dossiers à ne pas parcourir (système, applications, exclusions). `progress` : (fichiers
/// parcourus, octets comparés).
pub fn find_duplicates(
    root: &Path,
    scan_id: String,
    skip: &dyn Fn(&Path) -> bool,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(u64, u64),
) -> Result<Duplicates, RootError> {
    let root = canonical_root(root)?;
    let mut r = DuplicateReport::empty(scan_id, &root);
    let keep = |name: &str, size: u64| size >= MIN_SIZE && !is_component(name);
    let (files, seen) = walk(&root, &mut r, skip, &keep, cancel, progress);
    let mut by_size: HashMap<u64, Vec<PathBuf>> = HashMap::new();
    for (size, p) in files {
        by_size.entry(size).or_default().push(p);
    }

    let mut compared = 0u64;
    let mut found: Vec<Vec<(PathBuf, FileFacts)>> = vec![];
    let mut sizes: Vec<(u64, Vec<PathBuf>)> =
        by_size.into_iter().filter(|(_, v)| v.len() > 1).collect();
    // Les plus lourds d'abord : une analyse arrêtée a déjà trouvé l'essentiel.
    sizes.sort_by_key(|(s, _)| std::cmp::Reverse(*s));
    'sizes: for (size, paths) in sizes {
        let mut same: Vec<Vec<(PathBuf, FileFacts)>> = vec![paths
            .into_iter()
            .filter_map(|p| match safefs::probe(&p) {
                // Lien physique : le même fichier sous deux noms, rien à gagner.
                Ok(f) if f.kind == FileKind::Regular && f.links == 1 && f.size == size => {
                    Some((p, f))
                }
                Ok(_) => None,
                Err(_) => {
                    r.unreadable += 1;
                    None
                }
            })
            .collect()];
        for full in [false, true] {
            let mut next = vec![];
            for set in same.into_iter().filter(|s| s.len() > 1) {
                let mut by_hash: HashMap<[u8; 32], Vec<_>> = HashMap::new();
                for (p, f) in set {
                    if cancel.load(Ordering::Relaxed) {
                        r.cancelled = true;
                        break 'sizes;
                    }
                    let d = digest(&p, size, full, cancel, &mut |n| {
                        compared += n;
                        progress(seen, compared);
                    });
                    match d {
                        Ok(Some(d)) => by_hash.entry(d).or_default().push((p, f)),
                        Ok(None) => {
                            r.cancelled = true;
                            break 'sizes;
                        }
                        Err(_) => r.unreadable += 1,
                    }
                }
                next.extend(by_hash.into_values());
            }
            same = next;
        }
        for mut set in same {
            // Modifié pendant la lecture : son empreinte ne vaut plus rien.
            set.retain(|(p, f)| safefs::probe(p).is_ok_and(|x| x == *f));
            if set.len() > 1 {
                set.sort_by(|a, b| (a.1.precise_mtime, &a.0).cmp(&(b.1.precise_mtime, &b.0)));
                found.push(set);
            }
        }
    }

    progress(seen, compared);
    Ok(assemble(&root, r, found))
}

/// Rapport et index des fichiers, les groupes qui libèrent le plus d'abord. Le premier fichier de
/// chaque groupe est celui que l'on garde par défaut.
pub(crate) fn assemble(
    root: &Path,
    mut r: DuplicateReport,
    mut found: Vec<Vec<(PathBuf, FileFacts)>>,
) -> Duplicates {
    let extra = |l: &[(PathBuf, FileFacts)]| l.iter().skip(1).map(|(_, f)| f.size).sum::<u64>();
    found.sort_by_key(|l| std::cmp::Reverse(extra(l)));
    r.total_groups = found.len() as u64;
    r.wasted_bytes = found.iter().map(|l| extra(l)).sum();
    found.truncate(MAX_GROUPS);
    let (mut files, mut group) = (vec![], vec![]);
    for (g, set) in found.into_iter().enumerate() {
        let size = set[0].1.size;
        let mut views = vec![];
        for (path, facts) in set {
            let folder = path
                .parent()
                .and_then(|p| p.strip_prefix(root).ok())
                .map(|p| p.to_string_lossy().into_owned())
                .unwrap_or_default();
            views.push(FileView {
                id: files.len() as u32,
                name: path
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_default(),
                folder,
                size: facts.size,
                modified: facts.modified,
                removable: true,
            });
            files.push(PersonalFile {
                expected: Expected::from_facts(&facts),
                root: root.to_path_buf(),
                path,
            });
            group.push(g);
        }
        r.groups.push(DuplicateGroup { size, files: views });
    }
    Duplicates {
        report: r,
        files,
        group,
    }
}

/// Résout les dossiers intouchables. Un dossier absent est ignoré ; un dossier présent mais
/// illisible rend la liste inutilisable (`Err`) : sans elle, aucune mise à la Corbeille.
pub fn resolve_protected(dirs: &[PathBuf]) -> std::io::Result<Vec<PathBuf>> {
    let mut out = vec![];
    for d in dirs {
        match std::fs::canonicalize(d) {
            Ok(p) => out.push(p),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(e),
        }
    }
    Ok(out)
}

/// Ce chemin est-il à l'abri ? Sous un dossier protégé, ou dans une corbeille / un dossier système
/// (`$Recycle.Bin`, `System Volume Information`) de n'importe quel disque.
pub fn is_protected(protected: &[PathBuf], path: &Path) -> bool {
    protected.iter().any(|d| is_within(d, path))
        || path.components().any(|c| {
            let c = c.as_os_str().to_string_lossy();
            matches!(c, ref c if c.starts_with('$') || c.eq_ignore_ascii_case("System Volume Information"))
        })
}
