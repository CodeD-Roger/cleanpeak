//! Restes d'une application qui vient d'être désinstallée : dossiers à SON nom, aux endroits où les
//! applications rangent leurs données. Correspondance exacte seulement (nom, ou éditeur\nom) : un
//! reste oublié vaut mieux qu'un dossier étranger proposé. Rien n'est coché ni retiré d'office.

use crate::model::FileKind;
use crate::personal::PersonalFile;
use crate::safefs::{self, canonical_root, is_within, Expected};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

/// Au-delà, le dossier n'est pas proposé : il ne peut pas être relevé en entier.
pub const MAX_FILES: usize = 50_000;

/// Application désinstallée, relevée AVANT de lancer son désinstalleur.
#[derive(Clone, Debug, Default)]
pub struct AppIdentity {
    pub name: String,
    pub publisher: Option<String>,
    pub install_location: Option<PathBuf>,
}

/// Emplacement connu : identifiant stable (écrit dans la quarantaine, utile à la restauration).
#[derive(Clone, Debug)]
pub struct LeftoverRoot {
    pub id: &'static str,
    pub path: PathBuf,
    /// Dossier de programmes : seul le dossier d'installation déclaré y est cherché.
    pub programs: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct LeftoverView {
    pub id: u32,
    pub display_path: String,
    pub bytes: u64,
    pub files: u64,
}

#[derive(Clone, Debug)]
pub struct Leftover {
    pub view: LeftoverView,
    pub root_id: &'static str,
    pub dir: PathBuf,
    pub files: Vec<PersonalFile>,
    /// Sous-dossiers parcourus, parents d'abord (`dir` compris).
    pub dirs: Vec<PathBuf>,
}

/// Noms partagés par plusieurs logiciels : jamais proposés, quel que soit le nom déclaré.
const SHARED: [&str; 16] = [
    "microsoft",
    "windows",
    "windowsapps",
    "packages",
    "programs",
    "temp",
    "common",
    "commonfiles",
    "google",
    "mozilla",
    "adobe",
    "apple",
    "intel",
    "nvidia",
    "amd",
    "cache",
];

/// Minuscules et chiffres seulement, sans version ni architecture (« Truc 2.1 (x64) » → « truc »).
fn norm(s: &str) -> String {
    let noise = |w: &str| {
        let w = w
            .trim_matches(|c: char| !c.is_alphanumeric())
            .to_lowercase();
        matches!(
            w.as_str(),
            "x64" | "x86" | "64bit" | "32bit" | "64-bit" | "32-bit" | "version"
        ) || (w.contains('.')
            && w.trim_start_matches('v')
                .chars()
                .all(|c| c.is_ascii_digit() || c == '.'))
    };
    s.split_whitespace()
        .filter(|w| !noise(w))
        .flat_map(|w| w.chars().filter(|c| c.is_alphanumeric()))
        .flat_map(char::to_lowercase)
        .collect()
}

fn norm_publisher(s: &str) -> String {
    const LEGAL: [&str; 14] = [
        "inc",
        "llc",
        "ltd",
        "gmbh",
        "corp",
        "corporation",
        "co",
        "sa",
        "sas",
        "sarl",
        "ag",
        "bv",
        "limited",
        "srl",
    ];
    let words: Vec<&str> = s
        .split(|c: char| c.is_whitespace() || c == ',')
        .filter(|w| !LEGAL.contains(&w.trim_matches('.').to_lowercase().as_str()))
        .collect();
    norm(&words.join(" "))
}

/// Raccourci relevé par la plateforme, avec sa cible déclarée.
#[derive(Clone, Debug)]
pub struct Shortcut {
    pub path: PathBuf,
    pub target: PathBuf,
}

struct Names {
    /// Nom seul : `X\<nom>`.
    name: String,
    publisher: Option<String>,
}

impl Names {
    fn of(app: &AppIdentity) -> Self {
        Names {
            name: norm(&app.name),
            publisher: app
                .publisher
                .as_deref()
                .map(norm_publisher)
                .filter(|p| !p.is_empty()),
        }
    }
    fn top(&self, dir: &str) -> bool {
        usable(&self.name) && norm(dir) == self.name
    }
    /// `X\<éditeur>\<nom>` ou `X\Mozilla\Firefox` pour « Mozilla Firefox ».
    fn nested(&self, parent: &str, child: &str) -> bool {
        let (p, c) = (norm(parent), norm(child));
        if c.len() < 3 || p.is_empty() || !self.name_is_specific() {
            return false;
        }
        format!("{p}{c}") == self.name || (Some(&p) == self.publisher.as_ref() && c == self.name)
    }
    fn name_is_specific(&self) -> bool {
        self.name.len() >= 3 && self.name.chars().any(char::is_alphabetic)
    }
}

fn usable(n: &str) -> bool {
    n.len() >= 3 && n.chars().any(char::is_alphabetic) && !SHARED.contains(&n)
}

fn subdirs(dir: &Path) -> Vec<(String, PathBuf)> {
    std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| {
            std::fs::symlink_metadata(e.path())
                .is_ok_and(|m| safefs::kind_of(&m) == FileKind::Directory)
        })
        .filter_map(|e| Some((e.file_name().to_str()?.to_owned(), e.path())))
        .collect()
}

/// Cherche les restes de `app`. `others` : applications encore installées ; si l'une porte le même
/// nom ou occupe le dossier, celui-ci n'est pas proposé. `skip` : dossiers protégés ou exclus.
pub fn find(
    app: &AppIdentity,
    roots: &[LeftoverRoot],
    others: &[AppIdentity],
    skip: &dyn Fn(&Path) -> bool,
) -> Vec<Leftover> {
    let names = Names::of(app);
    let same_name = others.iter().any(|o| norm(&o.name) == names.name);
    let installed: Vec<PathBuf> = others
        .iter()
        .filter_map(|o| std::fs::canonicalize(o.install_location.as_ref()?).ok())
        .collect();
    let location = app
        .install_location
        .as_ref()
        .filter(|p| p.is_absolute())
        .and_then(|p| canonical_root(p).ok());

    let mut dirs: Vec<(&'static str, PathBuf, PathBuf)> = vec![];
    for r in roots {
        let Ok(root) = canonical_root(&r.path) else {
            continue;
        };
        if let Some(l) = &location {
            // Strictement sous la racine, jamais la racine ni un dossier partagé.
            let shared = l
                .file_name()
                .is_none_or(|n| SHARED.contains(&norm(&n.to_string_lossy()).as_str()));
            if is_within(&root, l) && *l != root && !shared {
                dirs.push((r.id, root.clone(), l.clone()));
            }
        }
        if r.programs || same_name {
            continue;
        }
        for (name, path) in subdirs(&root) {
            if names.top(&name) {
                dirs.push((r.id, root.clone(), path));
            } else if names.name.starts_with(&norm(&name)) || names.publisher == Some(norm(&name)) {
                for (child, path) in subdirs(&path) {
                    if names.nested(&name, &child) {
                        dirs.push((r.id, root.clone(), path));
                    }
                }
            }
        }
    }
    dirs.sort_by(|a, b| a.2.cmp(&b.2));
    // Un dossier déjà contenu dans un autre ferait double emploi.
    let mut kept: Vec<(&'static str, PathBuf, PathBuf)> = vec![];
    for d in dirs {
        let taken = kept.iter().any(|k| is_within(&k.2, &d.2));
        let used = installed
            .iter()
            .any(|i| is_within(i, &d.2) || is_within(&d.2, i));
        if !taken && !used && !skip(&d.2) {
            kept.push(d);
        }
    }
    kept.into_iter()
        .filter_map(|(root_id, root, dir)| collect(root_id, root, dir))
        .enumerate()
        .map(|(i, mut l)| {
            l.view.id = i as u32;
            l
        })
        .collect()
}

/// Raccourcis morts de `app` : leur cible a disparu, et elle était dans son dossier d'installation
/// déclaré (ou, sans dossier déclaré, le raccourci porte exactement son nom). Numérotés à partir de
/// `first`. Un raccourci qui marche encore n'est jamais proposé.
pub fn find_shortcuts(
    app: &AppIdentity,
    shortcuts: &[Shortcut],
    roots: &[LeftoverRoot],
    others: &[AppIdentity],
    skip: &dyn Fn(&Path) -> bool,
    first: u32,
) -> Vec<Leftover> {
    let names = Names::of(app);
    let same_name = others.iter().any(|o| norm(&o.name) == names.name);
    let dead = |t: &Path| {
        // Lecteur débranché ou partage absent : la cible n'a pas disparu pour autant.
        t.is_absolute()
            && t.ancestors().last().is_some_and(Path::exists)
            && std::fs::symlink_metadata(t).is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound)
    };
    let within = |dir: &Option<PathBuf>, t: &Path| {
        dir.as_ref()
            .is_some_and(|d| d.is_absolute() && d.parent().is_some() && is_within(d, t))
    };
    let mut out: Vec<Leftover> = vec![];
    for s in shortcuts {
        let mine = match &app.install_location {
            Some(_) => within(&app.install_location, &s.target),
            None => {
                !same_name
                    && s.path
                        .file_stem()
                        .is_some_and(|n| names.top(&n.to_string_lossy()))
            }
        };
        let used = others
            .iter()
            .any(|o| within(&o.install_location, &s.target));
        if !mine || used || !dead(&s.target) {
            continue;
        }
        let Some((root, path)) = roots.iter().find_map(|r| {
            let root = canonical_root(&r.path).ok()?;
            let path = std::fs::canonicalize(s.path.parent()?)
                .ok()?
                .join(s.path.file_name()?);
            (is_within(&root, &path) && path != root).then_some(((r.id, root), path))
        }) else {
            continue;
        };
        let Ok(facts) = safefs::probe(&path) else {
            continue;
        };
        if skip(&path) || out.iter().any(|l| l.dir == path) {
            continue;
        }
        // Son dossier du menu Démarrer part aussi s'il devient vide ; jamais la racine.
        let mut dirs: Vec<PathBuf> = path
            .ancestors()
            .skip(1)
            .take_while(|p| *p != root.1 && is_within(&root.1, p))
            .map(Path::to_path_buf)
            .collect();
        dirs.reverse();
        out.push(Leftover {
            view: LeftoverView {
                id: first + out.len() as u32,
                display_path: display(&path),
                bytes: facts.size,
                files: 1,
            },
            root_id: root.0,
            files: vec![PersonalFile {
                path: path.clone(),
                root: root.1,
                expected: Expected::from_facts(&facts),
            }],
            dir: path,
            dirs,
        });
    }
    out
}

/// Clés de réglages au nom de `app` sous une racine (`HKCU\Software`) : `nom` ou `éditeur\nom`, mêmes
/// règles que les dossiers. `children(None)` liste la racine, `children(Some(clé))` une clé.
pub fn find_keys(
    app: &AppIdentity,
    others: &[AppIdentity],
    children: &dyn Fn(Option<&str>) -> Vec<String>,
) -> Vec<String> {
    const SYSTEM: [&str; 6] = [
        "microsoft",
        "classes",
        "policies",
        "clients",
        "wow6432node",
        "registeredapplications",
    ];
    let names = Names::of(app);
    let mut out = vec![];
    if others.iter().any(|o| norm(&o.name) == names.name) {
        return out;
    }
    for k in children(None) {
        let n = norm(&k);
        if n.is_empty() || SYSTEM.contains(&n.as_str()) {
            continue;
        }
        if names.top(&k) {
            out.push(k);
        } else if names.name.starts_with(&n) || names.publisher.as_ref() == Some(&n) {
            for c in children(Some(&k)) {
                if names.nested(&k, &c) {
                    out.push(format!(r"{k}\{c}"));
                }
            }
        }
    }
    out
}

fn display(p: &Path) -> String {
    p.to_string_lossy().trim_start_matches(r"\\?\").to_string()
}

/// Relève tout le contenu ; `None` si le dossier est trop gros ou illisible par endroits.
fn collect(root_id: &'static str, root: PathBuf, dir: PathBuf) -> Option<Leftover> {
    let (mut files, mut dirs, mut bytes) = (vec![], vec![dir.clone()], 0);
    let mut next = 0;
    while next < dirs.len() {
        for e in std::fs::read_dir(&dirs[next]).ok()? {
            let path = e.ok()?.path();
            let meta = std::fs::symlink_metadata(&path).ok()?;
            match safefs::kind_of(&meta) {
                // Lien ou fichier système : laissé en place, son dossier restera donc aussi.
                FileKind::Special => {}
                FileKind::Directory => dirs.push(path),
                FileKind::Regular => {
                    let facts = safefs::probe(&path).ok()?;
                    bytes += facts.size;
                    files.push(PersonalFile {
                        path,
                        root: root.clone(),
                        expected: Expected::from_facts(&facts),
                    });
                }
            }
            if files.len() + dirs.len() > MAX_FILES {
                return None;
            }
        }
        next += 1;
    }
    Some(Leftover {
        view: LeftoverView {
            id: 0,
            display_path: display(&dir),
            bytes,
            files: files.len() as u64,
        },
        root_id,
        dir,
        files,
        dirs,
    })
}

/// Retire les dossiers devenus VIDES, du plus profond au plus haut (`remove_dir` refuse les autres).
/// Renvoie vrai si le dossier entier a disparu.
pub fn remove_empty_dirs(l: &Leftover) -> bool {
    for d in l.dirs.iter().rev() {
        let plain =
            std::fs::symlink_metadata(d).is_ok_and(|m| safefs::kind_of(&m) == FileKind::Directory);
        if plain {
            // Non vide (fichier ignoré ou apparu depuis) : il reste, c'est voulu.
            let _ = std::fs::remove_dir(d);
        }
    }
    std::fs::symlink_metadata(&l.dir).is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_ignore_version_and_architecture() {
        for (raw, want) in [
            ("7-Zip 24.08 (x64)", "7zip"),
            ("Mozilla Firefox (x64 fr)", "mozillafirefoxfr"),
            ("Notepad++ (64-bit x64)", "notepad"),
            ("VLC media player", "vlcmediaplayer"),
            ("Truc v2.1", "truc"),
        ] {
            assert_eq!(norm(raw), want, "{raw}");
        }
        assert_eq!(norm_publisher("Exemple Corp."), "exemple");
        assert_eq!(norm_publisher("Google LLC"), "google");
    }
}
