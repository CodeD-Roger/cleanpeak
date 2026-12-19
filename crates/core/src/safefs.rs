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

pub(crate) fn cache_parent(meta: &Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        meta.is_dir() && meta.file_attributes() & (attrs::UNTOUCHABLE & !attrs::SYSTEM) == 0
    }
    #[cfg(not(windows))]
    {
        kind_of(meta) == FileKind::Directory
    }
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

pub use imp::read_verified;
pub(crate) use imp::{exclusive, remove_empty, shred};
pub(crate) fn move_folder(
    src: &Path,
    expected: &Expected,
    root: &Path,
    dest_dir: &Path,
    dest_name: &str,
    dest_root: &Path,
) -> Result<FileIdentity, SkipReason> {
    imp::move_entry(src, expected, root, dest_dir, dest_name, dest_root, true)
}
fn check_folder(f: &FileFacts, expected: &Expected) -> Result<(), SkipReason> {
    if f.kind != FileKind::Directory
        || f.identity != expected.identity
        || f.birth != expected.birth
        || f.precise_mtime != expected.precise_mtime
    {
        return Err(SkipReason::Changed);
    }
    Ok(())
}

pub use imp::{delete_verified, move_verified, probe, recycle_verified, DirGuard};

/// Le chemin réel d'un fichier ouvert est-il exactement celui qu'on attend ? Plus strict que « sous
/// la racine » : un dossier intermédiaire redirigé entre l'analyse et l'action est refusé, donc les
/// exclusions vérifiées sur le chemin analysé valent pour le fichier réel (revue Codex E12).
pub(crate) fn same_path(a: &Path, b: &Path) -> bool {
    fn plain(p: &Path) -> std::ffi::OsString {
        #[cfg(windows)]
        if let Some(s) = p.to_str().and_then(|s| s.strip_prefix(r"\\?\")) {
            return s.into();
        }
        p.as_os_str().to_owned()
    }
    plain(a) == plain(b)
}

/// Fichier d'information `$I` de la Corbeille Windows (format 2, Windows 10 et suivants) :
/// version (2), taille, date de suppression (FILETIME), longueur du chemin en caractères UTF-16
/// zéro final compris, puis le chemin d'origine. Fonction pure, testée sur toutes les plateformes.
pub fn recycle_info_v2(size: u64, deleted_filetime: i64, original: &str) -> Vec<u8> {
    let path: Vec<u16> = original.encode_utf16().chain(std::iter::once(0)).collect();
    let mut out = Vec::with_capacity(28 + path.len() * 2);
    out.extend_from_slice(&2i64.to_le_bytes());
    out.extend_from_slice(&size.to_le_bytes());
    out.extend_from_slice(&deleted_filetime.to_le_bytes());
    out.extend_from_slice(&(path.len() as u32).to_le_bytes());
    for u in path {
        out.extend_from_slice(&u.to_le_bytes());
    }
    out
}

/// Suffixe `$R`/`$I` : 6 caractères `[0-9A-Z]` + extension d'origine (comme l'Explorateur).
pub fn recycle_suffix(random: &[u8; 6], original_name: &str) -> String {
    const A: &[u8; 36] = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    let mut s: String = random
        .iter()
        .map(|b| A[(*b as usize) % 36] as char)
        .collect();
    if let Some((_, ext)) = original_name.rsplit_once('.') {
        if !ext.is_empty() && ext.len() <= 16 && !ext.contains(['\\', '/', ':']) {
            s.push('.');
            s.push_str(ext);
        }
    }
    s
}

#[cfg(unix)]
mod imp {
    use super::*;
    use std::os::fd::AsRawFd;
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

    /// Dossier vérifié (vrai dossier, au chemin exact attendu). Unix : contrôle à l'ouverture.
    pub struct DirGuard(#[allow(dead_code)] std::fs::File);
    impl DirGuard {
        pub fn open(dir: &Path) -> io::Result<Self> {
            let f = std::fs::OpenOptions::new()
                .read(true)
                .custom_flags(libc::O_NOFOLLOW | libc::O_DIRECTORY)
                .open(dir)?;
            match real_path(f.as_raw_fd(), dir) {
                Ok(real) if same_path(dir, &real) => Ok(Self(f)),
                _ => Err(io::Error::other("dossier redirigé")),
            }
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
        move_entry(src, expected, root, dest_dir, dest_name, dest_root, false)
    }
    pub(crate) fn move_entry(
        src: &Path,
        expected: &Expected,
        root: &Path,
        dest_dir: &Path,
        dest_name: &str,
        dest_root: &Path,
        folder: bool,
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
        if folder {
            check_folder(&f, expected)?
        } else {
            check_facts(&f, expected)?
        }
        let real = real_path(file.as_raw_fd(), src)?;
        if !is_within(root, &real) || !same_path(src, &real) {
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

    pub fn read_verified(
        src: &Path,
        expected: &Expected,
        root: &Path,
    ) -> Result<std::fs::File, SkipReason> {
        let file = std::fs::OpenOptions::new()
            .read(true)
            .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
            .open(src)
            .map_err(map_io)?;
        check_facts(&facts(&file.metadata().map_err(map_io)?), expected)?;
        let real = real_path(file.as_raw_fd(), src)?;
        if !is_within(root, &real) || !same_path(src, &real) {
            return Err(SkipReason::OutsideRoot);
        }
        Ok(file)
    }

    /// Supprime `src` définitivement si c'est toujours le fichier analysé, sous `root`.
    /// Unix = tests du moteur seulement (fenêtre entre contrôle et `unlink`).
    pub fn delete_verified(src: &Path, expected: &Expected, root: &Path) -> Result<(), SkipReason> {
        let file = read_verified(src, expected, root)?;
        drop(file);
        std::fs::remove_file(src).map_err(map_io)
    }

    pub(crate) fn remove_empty(
        path: &Path,
        expected: &Expected,
        root: &Path,
    ) -> Result<(), SkipReason> {
        let f = probe(path).map_err(map_io)?;
        if !is_within(root, path)
            || f.identity != expected.identity
            || f.kind != FileKind::Directory
        {
            return Err(SkipReason::Changed);
        }
        std::fs::remove_dir(path).map_err(map_io)
    }
    pub(crate) fn exclusive(
        src: &Path,
        expected: &Expected,
        root: &Path,
    ) -> Result<(), SkipReason> {
        read_verified(src, expected, root).map(drop)
    }
    pub(crate) fn shred(_: &Path, _: &Expected, _: &Path) -> Result<(), SkipReason> {
        Err(SkipReason::Unsupported)
    }
    /// La Corbeille n'existe que sous Windows.
    pub fn recycle_verified(
        _src: &Path,
        _expected: &Expected,
        _root: &Path,
        _now_filetime: i64,
    ) -> Result<PathBuf, SkipReason> {
        Err(SkipReason::Unsupported)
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
    use std::io::Write;
    use std::os::windows::ffi::{OsStrExt, OsStringExt};
    use std::os::windows::fs::OpenOptionsExt;
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Foundation::{
        CloseHandle, GetLastError, ERROR_ACCESS_DENIED, ERROR_ALREADY_EXISTS, ERROR_FILE_EXISTS,
        ERROR_FILE_NOT_FOUND, ERROR_LOCK_VIOLATION, ERROR_NOT_SAME_DEVICE, ERROR_PATH_NOT_FOUND,
        ERROR_SHARING_VIOLATION, FILETIME, GENERIC_WRITE, HANDLE, INVALID_HANDLE_VALUE,
    };
    use windows_sys::Win32::Storage::FileSystem::{
        CreateFileW, FileDispositionInfo, FileRenameInfo, GetFileInformationByHandle,
        GetFinalPathNameByHandleW, SetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION, DELETE,
        FILE_DISPOSITION_INFO, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
        FILE_NAME_NORMALIZED, FILE_READ_ATTRIBUTES, FILE_RENAME_INFO, FILE_SHARE_DELETE,
        FILE_SHARE_READ, FILE_SHARE_WRITE, FILE_TRAVERSE, OPEN_EXISTING, SYNCHRONIZE,
        VOLUME_NAME_DOS,
    };

    struct Handle(HANDLE);
    impl Drop for Handle {
        fn drop(&mut self) {
            unsafe {
                CloseHandle(self.0);
            }
        }
    }

    /// Dossier tenu ouvert sans partage de suppression : tant que la garde vit, ni lui ni ses
    /// parents ne peuvent être renommés ou remplacés par une jonction (revue Codex E20).
    pub struct DirGuard(#[allow(dead_code)] Handle);
    // Un HANDLE de fichier peut être utilisé et fermé depuis n'importe quel fil.
    unsafe impl Send for DirGuard {}
    impl DirGuard {
        pub fn open(dir: &Path) -> io::Result<Self> {
            let os = |c: u32| io::Error::from_raw_os_error(c as i32);
            let h = open(
                dir,
                FILE_TRAVERSE | FILE_READ_ATTRIBUTES | SYNCHRONIZE,
                FILE_SHARE_READ | FILE_SHARE_WRITE,
            )
            .map_err(os)?;
            if info(&h).map_err(os)?.kind != FileKind::Directory
                || !same_path(dir, &final_path(&h).map_err(os)?)
            {
                return Err(io::Error::other("dossier redirigé"));
            }
            Ok(Self(h))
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

    fn raw_attributes(h: &Handle) -> Result<u32, u32> {
        let mut i: BY_HANDLE_FILE_INFORMATION = unsafe { std::mem::zeroed() };
        if unsafe { GetFileInformationByHandle(h.0, &mut i) } == 0 {
            return Err(unsafe { GetLastError() });
        }
        Ok(i.dwFileAttributes)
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
        move_entry(src, expected, root, dest_dir, dest_name, dest_root, false)
    }
    pub(crate) fn move_entry(
        src: &Path,
        expected: &Expected,
        root: &Path,
        dest_dir: &Path,
        dest_name: &str,
        dest_root: &Path,
        folder: bool,
    ) -> Result<FileIdentity, SkipReason> {
        if dest_name.is_empty()
            || dest_name.contains(['\\', '/', ':'])
            || dest_name == "."
            || dest_name == ".."
        {
            return Err(SkipReason::OutsideRoot);
        }
        let (h, f, real) = if folder {
            let h = open(src, DELETE | FILE_READ_ATTRIBUTES | SYNCHRONIZE, 0).map_err(map_err)?;
            let f = info(&h).map_err(map_err)?;
            check_folder(&f, expected)?;
            let real = final_path(&h).map_err(map_err)?;
            if !is_within(root, &real) || !same_path(src, &real) {
                return Err(SkipReason::OutsideRoot);
            }
            (h, f, real)
        } else {
            open_verified(src, expected, root)?
        };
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

    /// Ouvre `src` sans suivre de reparse point, en accès exclusif (partage nul : si un autre
    /// processus l'a ouvert, on n'y touche pas), et vérifie que c'est toujours le fichier
    /// analysé, réellement situé sous `root`. Le handle rendu est celui qu'on mutera.
    fn open_verified(
        src: &Path,
        expected: &Expected,
        root: &Path,
    ) -> Result<(Handle, FileFacts, PathBuf), SkipReason> {
        let h = open(src, DELETE | FILE_READ_ATTRIBUTES | SYNCHRONIZE, 0).map_err(map_err)?;
        let f = info(&h).map_err(map_err)?;
        check_facts(&f, expected)?;
        let real = final_path(&h).map_err(map_err)?;
        if !is_within(root, &real) || !same_path(src, &real) {
            return Err(SkipReason::OutsideRoot);
        }
        Ok((h, f, real))
    }

    /// Fournit au scanner le handle dont l'identité et le chemin ont été contrôlés.
    /// Le partage interdit les écritures et les renommages pendant cette lecture.
    pub fn read_verified(
        src: &Path,
        expected: &Expected,
        root: &Path,
    ) -> Result<std::fs::File, SkipReason> {
        use std::os::windows::io::FromRawHandle;
        use windows_sys::Win32::Foundation::GENERIC_READ;
        let h = open(src, GENERIC_READ, FILE_SHARE_READ).map_err(map_err)?;
        check_facts(&info(&h).map_err(map_err)?, expected)?;
        let real = final_path(&h).map_err(map_err)?;
        if !is_within(root, &real) || !same_path(src, &real) {
            return Err(SkipReason::OutsideRoot);
        }
        let h = std::mem::ManuallyDrop::new(h);
        // SAFETY: CreateFileW a réussi et la propriété passe intégralement à File.
        Ok(unsafe { std::fs::File::from_raw_handle(h.0) })
    }

    /// Suppression définitive PAR LE HANDLE vérifié (`FileDispositionInfo`) : aucune fenêtre
    /// entre le contrôle et la suppression. Un fichier en lecture seule est refusé (on ne force
    /// pas ses attributs). Le fichier disparaît à la fermeture du handle, unique (partage nul).
    pub fn delete_verified(src: &Path, expected: &Expected, root: &Path) -> Result<(), SkipReason> {
        let (h, _, _) = open_verified(src, expected, root)?;
        dispose(h.0).map_err(map_err)
    }

    pub(crate) fn remove_empty(
        path: &Path,
        expected: &Expected,
        root: &Path,
    ) -> Result<(), SkipReason> {
        let h = open(path, DELETE | FILE_READ_ATTRIBUTES | SYNCHRONIZE, 0).map_err(map_err)?;
        let f = info(&h).map_err(map_err)?;
        let real = final_path(&h).map_err(map_err)?;
        if !is_within(root, &real)
            || !same_path(path, &real)
            || f.kind != FileKind::Directory
            || f.identity != expected.identity
            || f.birth != expected.birth
        {
            return Err(SkipReason::Changed);
        }
        dispose(h.0).map_err(map_err)
    }
    pub(crate) fn exclusive(
        src: &Path,
        expected: &Expected,
        root: &Path,
    ) -> Result<(), SkipReason> {
        let h = open(src, windows_sys::Win32::Foundation::GENERIC_READ, 0).map_err(map_err)?;
        check_facts(&info(&h).map_err(map_err)?, expected)?;
        let real = final_path(&h).map_err(map_err)?;
        if !is_within(root, &real) || !same_path(src, &real) {
            return Err(SkipReason::OutsideRoot);
        }
        Ok(())
    }
    pub(crate) fn shred(src: &Path, expected: &Expected, root: &Path) -> Result<(), SkipReason> {
        use std::os::windows::io::FromRawHandle;
        let h = open(
            src,
            DELETE | GENERIC_WRITE | FILE_READ_ATTRIBUTES | SYNCHRONIZE,
            0,
        )
        .map_err(map_err)?;
        check_facts(&info(&h).map_err(map_err)?, expected)?;
        let real = final_path(&h).map_err(map_err)?;
        if !is_within(root, &real) || !same_path(src, &real) {
            return Err(SkipReason::OutsideRoot);
        }
        // Un seul propriétaire et le même handle de la première écriture à la disposition.
        let h = std::mem::ManuallyDrop::new(h);
        let mut file = unsafe { std::fs::File::from_raw_handle(h.0) };
        let mut left = expected.size;
        let block = vec![0; 1024 * 1024];
        while left > 0 {
            let n = left.min(block.len() as u64) as usize;
            file.write_all(&block[..n])
                .map_err(|_| SkipReason::Uncertain)?;
            left -= n as u64;
        }
        file.sync_all().map_err(|_| SkipReason::Uncertain)?;
        dispose(file.as_raw_handle()).map_err(|_| SkipReason::Uncertain)
    }
    /// Marque pour suppression le fichier ouvert ; il disparaît à la fermeture du handle.
    fn dispose(h: HANDLE) -> Result<(), u32> {
        let disp = FILE_DISPOSITION_INFO { DeleteFile: true };
        let ok = unsafe {
            SetFileInformationByHandle(
                h,
                FileDispositionInfo,
                &disp as *const _ as *const _,
                std::mem::size_of::<FILE_DISPOSITION_INFO>() as u32,
            )
        };
        if ok == 0 {
            return Err(unsafe { GetLastError() });
        }
        Ok(())
    }

    /// Envoie `src` dans la Corbeille de SON volume, comme l'Explorateur : écrit `$I<suffixe>`
    /// (chemin d'origine, taille, date) puis renomme le fichier vérifié, par son handle, en
    /// `$R<suffixe>` dans `<lecteur>\$Recycle.Bin\<SID>`. Jamais de suppression définitive : si
    /// la Corbeille du volume n'existe pas ou refuse, le fichier reste en place.
    pub fn recycle_verified(
        src: &Path,
        expected: &Expected,
        root: &Path,
        now_filetime: i64,
    ) -> Result<PathBuf, SkipReason> {
        let (h, f, real) = open_verified(src, expected, root)?;
        // `real` = `\\?\C:\…` (VOLUME_NAME_DOS) : le lecteur est le premier composant utile.
        let plain = real
            .to_string_lossy()
            .trim_start_matches(r"\\?\")
            .to_string();
        let drive = plain
            .get(..3)
            .filter(|d| d.as_bytes()[1] == b':' && d.as_bytes()[2] == b'\\')
            .ok_or(SkipReason::Unsupported)?;
        let sid = user_sid().ok_or(SkipReason::Unsupported)?;
        let bin_root = PathBuf::from(format!(r"{drive}$Recycle.Bin"));
        let bin = bin_root.join(&sid);
        // Dossier de la Corbeille ouvert sans suivre de lien, tenu pendant l'opération.
        let d = open(
            &bin,
            FILE_TRAVERSE | FILE_READ_ATTRIBUTES | SYNCHRONIZE,
            FILE_SHARE_READ | FILE_SHARE_WRITE,
        )
        .map_err(|c| match map_err(c) {
            // Corbeille jamais initialisée sur ce volume (aucune suppression encore faite).
            SkipReason::Vanished => SkipReason::Unsupported,
            other => other,
        })?;
        // Le dossier de la Corbeille porte l'attribut SYSTÈME (normal) : on exige seulement un
        // vrai dossier, sans reparse point (vu en CI Windows le 2026-12-18).
        let a = raw_attributes(&d).map_err(map_err)?;
        if a & attrs::DIRECTORY == 0 || a & attrs::REPARSE_POINT != 0 {
            return Err(SkipReason::Special);
        }
        let bin_real = final_path(&d).map_err(map_err)?;
        if !is_within(&verbatim(&bin), &bin_real) && !is_within(&bin, &bin_real) {
            return Err(SkipReason::OutsideRoot);
        }
        let name = real
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        for _ in 0..8 {
            let mut rnd = [0u8; 6];
            getrandom::fill(&mut rnd).map_err(|_| SkipReason::IoError)?;
            let suffix = recycle_suffix(&rnd, &name);
            let i_path = bin_real.join(format!("$I{suffix}"));
            let r_path = bin_real.join(format!("$R{suffix}"));
            // `$I` d'abord (création exclusive) : sans lui l'Explorateur ne verrait pas l'élément.
            let info_bytes = recycle_info_v2(f.size, now_filetime, &plain);
            // Le handle de `$I` reste ouvert, sans partage d'écriture ni de suppression, jusqu'à la
            // fin : personne ne peut le retirer ou le modifier avant l'arrivée de `$R`, et un `$I`
            // orphelin est retiré par CE handle, jamais par son chemin (revue Codex E13).
            let mut info_file = match std::fs::OpenOptions::new()
                .write(true)
                .access_mode(GENERIC_WRITE | DELETE)
                .share_mode(FILE_SHARE_READ)
                .create_new(true)
                .open(&i_path)
            {
                Ok(file) => file,
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(_) => return Err(SkipReason::AccessDenied),
            };
            let written = info_file
                .write_all(&info_bytes)
                .and_then(|_| info_file.sync_all());
            let drop_info = |file: &std::fs::File| {
                // Échec sans conséquence pour le fichier : un `$I` seul est ignoré par Windows.
                if let Err(c) = dispose(file.as_raw_handle() as HANDLE) {
                    eprintln!("cleanpeak: $I orphelin non retiré (erreur Win32 {c})");
                }
            };
            if written.is_err() {
                drop_info(&info_file);
                return Err(SkipReason::IoError);
            }
            if let Err(c) = rename_by_handle(&h, &r_path) {
                // Rien n'a bougé : on retire le `$I` orphelin.
                drop_info(&info_file);
                if c == ERROR_ALREADY_EXISTS || c == ERROR_FILE_EXISTS {
                    continue;
                }
                return Err(map_err(c));
            }
            // Le fichier a bougé : un échec de vérification est « incertain ».
            let Ok(landed) = final_path(&h) else {
                return Err(SkipReason::Uncertain);
            };
            if !(is_within(&r_path, &landed) && is_within(&landed, &r_path)) {
                return Err(SkipReason::Uncertain);
            }
            drop(d);
            return Ok(r_path);
        }
        Err(SkipReason::IoError)
    }

    /// SID texte de l'utilisateur courant (`S-1-5-21-…`), nom du dossier de sa Corbeille.
    fn user_sid() -> Option<String> {
        use windows_sys::Win32::Foundation::LocalFree;
        use windows_sys::Win32::Security::Authorization::ConvertSidToStringSidW;
        use windows_sys::Win32::Security::{
            GetTokenInformation, TokenUser, TOKEN_QUERY, TOKEN_USER,
        };
        use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};
        unsafe {
            let mut token: HANDLE = std::ptr::null_mut();
            if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 {
                return None;
            }
            let token = Handle(token);
            let mut len = 0u32;
            GetTokenInformation(token.0, TokenUser, std::ptr::null_mut(), 0, &mut len);
            if len == 0 {
                return None;
            }
            let mut buf = vec![0u64; (len as usize).div_ceil(8)];
            if GetTokenInformation(
                token.0,
                TokenUser,
                buf.as_mut_ptr() as *mut _,
                len,
                &mut len,
            ) == 0
            {
                return None;
            }
            let user = &*(buf.as_ptr() as *const TOKEN_USER);
            let mut text: *mut u16 = std::ptr::null_mut();
            if ConvertSidToStringSidW(user.User.Sid, &mut text) == 0 || text.is_null() {
                return None;
            }
            let mut n = 0;
            while *text.add(n) != 0 {
                n += 1;
            }
            let sid = String::from_utf16_lossy(std::slice::from_raw_parts(text, n));
            LocalFree(text as *mut _);
            Some(sid)
        }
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
