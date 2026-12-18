//! Opérations de fichiers « sûres » : inspection sans suivre de lien, et déplacement
//! vérifié au moment même de la mutation.
//!
//! Sous Windows, [`move_verified`] ouvre le fichier sans suivre les reparse points et en
//! accès exclusif, compare son identité physique et ses métadonnées à celles relevées à
//! l'analyse, vérifie son chemin final réel, puis le renomme **par le handle** : le fichier
//! renommé est forcément celui qui a été vérifié, même si un dossier parent a été remplacé
//! entre-temps.
//!
//! L'implémentation Unix sert aux tests du moteur ; le nettoyage est désactivé hors
//! Windows dans l'application (voir `Engine::mutation_enabled`).

use crate::model::{FileFacts, FileIdentity, FileKind, SkipReason};
use std::fs::Metadata;
use std::io;
use std::path::{Component, Path, PathBuf};

/// Ce que l'analyse a constaté et qui doit être identique au moment du déplacement.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Expected {
    pub identity: FileIdentity,
    pub size: u64,
    pub modified: Option<i64>,
    /// Comparées seulement si connues à l'analyse.
    pub precise_mtime: Option<i64>,
    pub birth: Option<i64>,
}

impl Expected {
    pub fn from_facts(f: &FileFacts) -> Self {
        Self {
            identity: f.identity,
            size: f.size,
            modified: f.modified,
            precise_mtime: f.precise_mtime,
            birth: f.birth,
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum RootError {
    Missing,
    NotLocal,
    NotADirectory,
    Special,
    Io(String),
}

/// Résout une racine : absolue, locale (pas de chemin réseau), dossier ordinaire.
pub fn canonical_root(path: &Path) -> Result<PathBuf, RootError> {
    if !path.is_absolute() {
        return Err(RootError::NotLocal);
    }
    let meta = match std::fs::symlink_metadata(path) {
        Ok(m) => m,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Err(RootError::Missing),
        Err(e) => return Err(RootError::Io(e.to_string())),
    };
    match kind_of(&meta) {
        FileKind::Directory => {}
        FileKind::Special => return Err(RootError::Special),
        FileKind::Regular => return Err(RootError::NotADirectory),
    }
    let canon = std::fs::canonicalize(path).map_err(|e| RootError::Io(e.to_string()))?;
    if is_network_path(&canon) {
        return Err(RootError::NotLocal);
    }
    Ok(canon)
}

/// Vrai si `path` est `root` ou se trouve dessous, composant par composant
/// (insensible à la casse sous Windows). Aucun `..` n'est accepté.
pub fn is_within(root: &Path, path: &Path) -> bool {
    if path
        .components()
        .any(|c| matches!(c, Component::ParentDir | Component::CurDir))
    {
        return false;
    }
    let mut r = root.components();
    let mut p = path.components();
    loop {
        match (r.next(), p.next()) {
            (None, _) => return true,
            (Some(_), None) => return false,
            (Some(a), Some(b)) => {
                if !component_eq(a.as_os_str(), b.as_os_str()) {
                    return false;
                }
            }
        }
    }
}

fn component_eq(a: &std::ffi::OsStr, b: &std::ffi::OsStr) -> bool {
    if cfg!(windows) {
        a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase()
    } else {
        a == b
    }
}

fn is_network_path(p: &Path) -> bool {
    let s = p.to_string_lossy();
    s.starts_with(r"\\?\UNC\") || (s.starts_with(r"\\") && !s.starts_with(r"\\?\"))
}

/// Nom de fichier refusé : flux de données alternatif, caractères de contrôle.
pub fn suspicious_name(name: &str) -> bool {
    name.contains(':') || name.chars().any(|c| c.is_control())
}

#[cfg(windows)]
mod attrs {
    pub const READONLY: u32 = 0x1;
    pub const SYSTEM: u32 = 0x4;
    pub const DIRECTORY: u32 = 0x10;
    pub const DEVICE: u32 = 0x40;
    pub const REPARSE_POINT: u32 = 0x400;
    pub const OFFLINE: u32 = 0x1000;
    pub const RECALL_ON_OPEN: u32 = 0x40000;
    pub const RECALL_ON_DATA_ACCESS: u32 = 0x400000;
    /// Attributs qui rendent un élément intouchable : liens, placeholders nuage,
    /// périphériques, fichiers système.
    pub const UNTOUCHABLE: u32 =
        SYSTEM | DEVICE | REPARSE_POINT | OFFLINE | RECALL_ON_OPEN | RECALL_ON_DATA_ACCESS;
    #[allow(dead_code)]
    pub const _RO: u32 = READONLY;
}

/// Classe une entrée à partir de `symlink_metadata` (ne suit jamais de lien).
pub fn kind_of(meta: &Metadata) -> FileKind {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        let a = meta.file_attributes();
        if a & attrs::UNTOUCHABLE != 0 {
            return FileKind::Special;
        }
        if a & attrs::DIRECTORY != 0 {
            return FileKind::Directory;
        }
        if meta.file_type().is_file() {
            return FileKind::Regular;
        }
        FileKind::Special
    }
    #[cfg(not(windows))]
    {
        let t = meta.file_type();
        if t.is_symlink() {
            FileKind::Special
        } else if t.is_dir() {
            FileKind::Directory
        } else if t.is_file() {
            FileKind::Regular
        } else {
            FileKind::Special
        }
    }
}

pub fn mtime_secs(meta: &Metadata) -> Option<i64> {
    let t = meta.modified().ok()?;
    match t.duration_since(std::time::UNIX_EPOCH) {
        Ok(d) => Some(d.as_secs() as i64),
        Err(e) => Some(-(e.duration().as_secs() as i64)),
    }
}

pub use imp::{move_verified, probe};

#[cfg(unix)]
mod imp {
    use super::*;
    use std::os::unix::fs::{MetadataExt, OpenOptionsExt};

    fn facts(meta: &Metadata) -> FileFacts {
        FileFacts {
            identity: FileIdentity {
                volume: meta.dev(),
                index: meta.ino(),
            },
            size: meta.len(),
            modified: mtime_secs(meta),
            links: meta.nlink() as u32,
            kind: kind_of(meta),
            precise_mtime: Some(meta.mtime().saturating_mul(1_000_000_000) + meta.mtime_nsec()),
            birth: None,
        }
    }

    /// Relève les faits d'un chemin sans suivre de lien.
    pub fn probe(path: &Path) -> io::Result<FileFacts> {
        Ok(facts(&std::fs::symlink_metadata(path)?))
    }

    /// Déplace `src` dans `dest_dir/dest_name` si et seulement si c'est toujours le fichier
    /// analysé et que le dossier de destination est un vrai dossier sous `dest_root`.
    /// Implémentation de test (Unix) : `renameat` relatif au descripteur du dossier vérifié.
    pub fn move_verified(
        src: &Path,
        expected: &Expected,
        root: &Path,
        dest_dir: &Path,
        dest_name: &str,
        dest_root: &Path,
    ) -> Result<FileIdentity, SkipReason> {
        use std::ffi::CString;
        use std::os::fd::AsRawFd;
        use std::os::unix::ffi::OsStrExt;
        if dest_name.is_empty() || dest_name.contains('/') || dest_name == "." || dest_name == ".."
        {
            return Err(SkipReason::OutsideRoot);
        }
        let file = std::fs::OpenOptions::new()
            .read(true)
            .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
            .open(src)
            .map_err(map_io)?;
        let f = facts(&file.metadata().map_err(map_io)?);
        check_facts(&f, expected)?;
        if !is_within(root, &real_path(file.as_raw_fd(), src)?) {
            return Err(SkipReason::OutsideRoot);
        }
        let dir = std::fs::OpenOptions::new()
            .read(true)
            .custom_flags(libc::O_NOFOLLOW | libc::O_DIRECTORY)
            .open(dest_dir)
            .map_err(map_io)?;
        if !is_within(dest_root, &real_path(dir.as_raw_fd(), dest_dir)?) {
            return Err(SkipReason::OutsideRoot);
        }
        let name = CString::new(dest_name).map_err(|_| SkipReason::Special)?;
        let src_c = CString::new(src.as_os_str().as_bytes()).map_err(|_| SkipReason::Special)?;
        let mut st: libc::stat = unsafe { std::mem::zeroed() };
        if unsafe {
            libc::fstatat(
                dir.as_raw_fd(),
                name.as_ptr(),
                &mut st,
                libc::AT_SYMLINK_NOFOLLOW,
            )
        } == 0
        {
            return Err(SkipReason::IoError);
        }
        drop(file);
        #[cfg(target_os = "linux")]
        let rc = unsafe {
            libc::renameat2(
                libc::AT_FDCWD,
                src_c.as_ptr(),
                dir.as_raw_fd(),
                name.as_ptr(),
                libc::RENAME_NOREPLACE,
            )
        };
        #[cfg(not(target_os = "linux"))]
        let rc = unsafe {
            libc::renameat(
                libc::AT_FDCWD,
                src_c.as_ptr(),
                dir.as_raw_fd(),
                name.as_ptr(),
            )
        };
        if rc != 0 {
            let e = io::Error::last_os_error();
            return Err(if e.raw_os_error() == Some(libc::EXDEV) {
                SkipReason::OtherVolume
            } else {
                map_io(e)
            });
        }
        Ok(f.identity)
    }

    fn real_path(fd: i32, fallback: &Path) -> Result<PathBuf, SkipReason> {
        #[cfg(target_os = "linux")]
        {
            let _ = fallback;
            std::fs::read_link(format!("/proc/self/fd/{fd}")).map_err(map_io)
        }
        #[cfg(not(target_os = "linux"))]
        {
            let _ = fd;
            std::fs::canonicalize(fallback).map_err(map_io)
        }
    }

    pub(super) fn map_io(e: io::Error) -> SkipReason {
        match e.kind() {
            io::ErrorKind::NotFound => SkipReason::Vanished,
            io::ErrorKind::PermissionDenied => SkipReason::AccessDenied,
            _ if e.raw_os_error() == Some(libc::ELOOP) => SkipReason::Special,
            _ => SkipReason::IoError,
        }
    }
}

/// Contrôles communs aux deux implémentations.
fn check_facts(f: &FileFacts, expected: &Expected) -> Result<(), SkipReason> {
    if f.kind != FileKind::Regular {
        return Err(SkipReason::Special);
    }
    if f.links > 1 {
        return Err(SkipReason::HardLinked);
    }
    if f.identity != expected.identity || f.size != expected.size || f.modified != expected.modified
    {
        return Err(SkipReason::Changed);
    }
    // Un fichier recréé peut réutiliser le même index (inode) avec la même taille et la même
    // seconde : les horodatages précis le trahissent.
    if expected.precise_mtime.is_some() && f.precise_mtime != expected.precise_mtime {
        return Err(SkipReason::Changed);
    }
    if expected.birth.is_some() && f.birth != expected.birth {
        return Err(SkipReason::Changed);
    }
    Ok(())
}

#[cfg(windows)]
mod imp {
    use super::*;
    use std::os::windows::ffi::{OsStrExt, OsStringExt};
    use windows_sys::Win32::Foundation::{
        CloseHandle, GetLastError, ERROR_ACCESS_DENIED, ERROR_FILE_NOT_FOUND, ERROR_LOCK_VIOLATION,
        ERROR_NOT_SAME_DEVICE, ERROR_PATH_NOT_FOUND, ERROR_SHARING_VIOLATION, FILETIME, HANDLE,
        INVALID_HANDLE_VALUE,
    };
    use windows_sys::Win32::Storage::FileSystem::{
        CreateFileW, FileRenameInfo, GetFileInformationByHandle, GetFinalPathNameByHandleW,
        SetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION, DELETE, FILE_FLAG_BACKUP_SEMANTICS,
        FILE_FLAG_OPEN_REPARSE_POINT, FILE_NAME_NORMALIZED, FILE_READ_ATTRIBUTES, FILE_RENAME_INFO,
        FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE, FILE_TRAVERSE, OPEN_EXISTING,
        SYNCHRONIZE, VOLUME_NAME_DOS,
    };

    struct Handle(HANDLE);
    impl Drop for Handle {
        fn drop(&mut self) {
            unsafe {
                CloseHandle(self.0);
            }
        }
    }

    fn wide(p: &Path) -> Vec<u16> {
        p.as_os_str()
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    }

    /// Préfixe `\\?\` pour lever la limite MAX_PATH et désactiver la normalisation Win32.
    fn verbatim(p: &Path) -> PathBuf {
        let s = p.as_os_str().to_string_lossy();
        if s.starts_with(r"\\?\") {
            p.to_path_buf()
        } else {
            PathBuf::from(format!(r"\\?\{}", s))
        }
    }

    fn open(path: &Path, access: u32, share: u32) -> Result<Handle, u32> {
        let w = wide(&verbatim(path));
        let h = unsafe {
            CreateFileW(
                w.as_ptr(),
                access,
                share,
                std::ptr::null(),
                OPEN_EXISTING,
                FILE_FLAG_OPEN_REPARSE_POINT | FILE_FLAG_BACKUP_SEMANTICS,
                std::ptr::null_mut(),
            )
        };
        if h == INVALID_HANDLE_VALUE {
            Err(unsafe { GetLastError() })
        } else {
            Ok(Handle(h))
        }
    }

    fn filetime_raw(t: FILETIME) -> i64 {
        (((t.dwHighDateTime as u64) << 32) | t.dwLowDateTime as u64) as i64
    }

    fn filetime_secs(t: FILETIME) -> Option<i64> {
        let v = ((t.dwHighDateTime as u64) << 32) | t.dwLowDateTime as u64;
        if v == 0 {
            return None;
        }
        Some((v as i64 - 116_444_736_000_000_000) / 10_000_000)
    }

    fn info(h: &Handle) -> Result<FileFacts, u32> {
        let mut i: BY_HANDLE_FILE_INFORMATION = unsafe { std::mem::zeroed() };
        if unsafe { GetFileInformationByHandle(h.0, &mut i) } == 0 {
            return Err(unsafe { GetLastError() });
        }
        let a = i.dwFileAttributes;
        let kind = if a & attrs::UNTOUCHABLE != 0 {
            FileKind::Special
        } else if a & attrs::DIRECTORY != 0 {
            FileKind::Directory
        } else {
            FileKind::Regular
        };
        Ok(FileFacts {
            identity: FileIdentity {
                volume: i.dwVolumeSerialNumber as u64,
                index: ((i.nFileIndexHigh as u64) << 32) | i.nFileIndexLow as u64,
            },
            size: ((i.nFileSizeHigh as u64) << 32) | i.nFileSizeLow as u64,
            modified: filetime_secs(i.ftLastWriteTime),
            links: i.nNumberOfLinks,
            kind,
            precise_mtime: Some(filetime_raw(i.ftLastWriteTime)),
            birth: Some(filetime_raw(i.ftCreationTime)),
        })
    }

    fn final_path(h: &Handle) -> Result<PathBuf, u32> {
        let mut buf = vec![0u16; 1024];
        loop {
            let n = unsafe {
                GetFinalPathNameByHandleW(
                    h.0,
                    buf.as_mut_ptr(),
                    buf.len() as u32,
                    FILE_NAME_NORMALIZED | VOLUME_NAME_DOS,
                )
            } as usize;
            if n == 0 {
                return Err(unsafe { GetLastError() });
            }
            if n < buf.len() {
                buf.truncate(n);
                return Ok(PathBuf::from(std::ffi::OsString::from_wide(&buf)));
            }
            buf.resize(n + 1, 0);
        }
    }

    fn map_err(code: u32) -> SkipReason {
        // Diagnostic des builds de test : le code Win32 exact.
        #[cfg(debug_assertions)]
        eprintln!("cleanpeak safefs: erreur Win32 {code}");
        match code {
            ERROR_SHARING_VIOLATION | ERROR_LOCK_VIOLATION => SkipReason::Locked,
            ERROR_ACCESS_DENIED => SkipReason::AccessDenied,
            ERROR_FILE_NOT_FOUND | ERROR_PATH_NOT_FOUND => SkipReason::Vanished,
            ERROR_NOT_SAME_DEVICE => SkipReason::OtherVolume,
            _ => SkipReason::IoError,
        }
    }

    pub fn probe(path: &Path) -> io::Result<FileFacts> {
        let h = open(
            path,
            FILE_READ_ATTRIBUTES,
            FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
        )
        .map_err(|c| io::Error::from_raw_os_error(c as i32))?;
        info(&h).map_err(|c| io::Error::from_raw_os_error(c as i32))
    }

    pub fn move_verified(
        src: &Path,
        expected: &Expected,
        root: &Path,
        dest_dir: &Path,
        dest_name: &str,
        dest_root: &Path,
    ) -> Result<FileIdentity, SkipReason> {
        if dest_name.is_empty()
            || dest_name.contains(['\\', '/', ':'])
            || dest_name == "."
            || dest_name == ".."
        {
            return Err(SkipReason::OutsideRoot);
        }
        // Partage nul : si un autre processus a le fichier ouvert, on n'y touche pas.
        let h = open(src, DELETE | FILE_READ_ATTRIBUTES | SYNCHRONIZE, 0).map_err(map_err)?;
        let f = info(&h).map_err(map_err)?;
        check_facts(&f, expected)?;
        let real = final_path(&h).map_err(map_err)?;
        if !is_within(root, &real) {
            return Err(SkipReason::OutsideRoot);
        }
        // Dossier de destination ouvert sans suivre de lien, sans partage de suppression :
        // il ne peut être ni renommé ni remplacé tant que le handle est tenu.
        let d = open(
            dest_dir,
            FILE_TRAVERSE | FILE_READ_ATTRIBUTES | SYNCHRONIZE,
            FILE_SHARE_READ | FILE_SHARE_WRITE,
        )
        .map_err(map_err)?;
        if info(&d).map_err(map_err)?.kind != FileKind::Directory {
            return Err(SkipReason::Special);
        }
        let dest_dir_real = final_path(&d).map_err(map_err)?;
        if !is_within(dest_root, &dest_dir_real) {
            return Err(SkipReason::OutsideRoot);
        }
        // Le wrapper Win32 n'accepte pas de nom relatif à `RootDirectory` : on renomme vers le
        // chemin absolu du dossier vérifié, que le handle `d` empêche de renommer ou remplacer.
        let target = dest_dir_real.join(dest_name);
        rename_by_handle(&h, &target).map_err(map_err)?;
        // À partir d'ici le fichier a bougé : tout échec est « incertain », jamais un simple refus
        // (sinon l'élément sortirait du suivi alors qu'il n'est plus à sa place — audit E3).
        let Ok(landed) = final_path(&h) else {
            return Err(SkipReason::Uncertain);
        };
        if !(is_within(&target, &landed) && is_within(&landed, &target)) {
            // Annule : remet le fichier à son emplacement réel d'avant, et le vérifie.
            let back = rename_by_handle(&h, &real).is_ok()
                && final_path(&h).is_ok_and(|p| is_within(&real, &p) && is_within(&p, &real));
            return Err(if back {
                SkipReason::OutsideRoot
            } else {
                SkipReason::Uncertain
            });
        }
        Ok(f.identity)
    }

    /// Renomme le fichier ouvert `h` vers le chemin absolu `dest` (préfixe `\\?\\` garanti).
    fn rename_by_handle(h: &Handle, dest: &Path) -> Result<(), u32> {
        let name: Vec<u16> = verbatim(dest).as_os_str().encode_wide().collect();
        let header = std::mem::size_of::<FILE_RENAME_INFO>();
        let bytes = header + name.len() * 2;
        // Tampon aligné sur 8 octets.
        let mut buf = vec![0u64; bytes.div_ceil(8) + 1];
        let info = buf.as_mut_ptr() as *mut FILE_RENAME_INFO;
        unsafe {
            (*info).Anonymous.ReplaceIfExists = false;
            (*info).RootDirectory = std::ptr::null_mut();
            (*info).FileNameLength = (name.len() * 2) as u32;
            let dst = std::ptr::addr_of_mut!((*info).FileName) as *mut u16;
            std::ptr::copy_nonoverlapping(name.as_ptr(), dst, name.len());
            if SetFileInformationByHandle(
                h.0,
                FileRenameInfo,
                info as *const _,
                (buf.len() * 8) as u32,
            ) == 0
            {
                return Err(GetLastError());
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn within_rejects_escape_and_prefix_tricks() {
        let root = Path::new("/a/b");
        assert!(is_within(root, Path::new("/a/b")));
        assert!(is_within(root, Path::new("/a/b/c/d")));
        assert!(!is_within(root, Path::new("/a/bc/d")));
        assert!(!is_within(root, Path::new("/a")));
        assert!(!is_within(root, Path::new("/a/b/../c")));
    }

    #[test]
    fn suspicious_names() {
        assert!(suspicious_name("file.txt:hidden"));
        assert!(suspicious_name("a\u{7}b"));
        assert!(!suspicious_name("été 2026 — notes.tmp"));
    }

    #[test]
    fn root_must_exist_and_be_a_directory() {
        let d = tempfile::tempdir().unwrap();
        assert_eq!(
            canonical_root(&d.path().join("absent")),
            Err(RootError::Missing)
        );
        let f = d.path().join("f");
        std::fs::write(&f, b"x").unwrap();
        assert_eq!(canonical_root(&f), Err(RootError::NotADirectory));
        assert_eq!(
            canonical_root(Path::new("relative")),
            Err(RootError::NotLocal)
        );
        assert!(canonical_root(d.path()).is_ok());
    }

    #[cfg(unix)]
    #[test]
    fn root_that_is_a_symlink_is_refused() {
        let d = tempfile::tempdir().unwrap();
        let real = d.path().join("real");
        std::fs::create_dir(&real).unwrap();
        let link = d.path().join("link");
        std::os::unix::fs::symlink(&real, &link).unwrap();
        assert_eq!(canonical_root(&link), Err(RootError::Special));
    }
}
