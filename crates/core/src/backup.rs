//! Une sauvegarde a une identité de dossier et une empreinte de son inventaire.
//! Aucun champ libre du plist n'entre dans le manifeste.
use crate::{
    model::{FileKind, SkipReason},
    safefs::{self, DirGuard, Expected},
};
use plist::Value;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

pub const SYNC: &[&str] = &[
    "iTunes.exe",
    "AppleDevices.exe",
    "AppleDevicesApp.exe",
    "AppleMobileBackup.exe",
    "AppleMobileSync.exe",
    "MobileBackup.exe",
    "SyncServer.exe",
    "MDCrashReportTool.exe",
    "ATH.exe",
    "AppleMobileDeviceHelper.exe",
];

#[derive(Serialize, Default)]
pub struct Device {
    pub name: Option<String>,
    pub model: Option<String>,
    pub version: Option<String>,
    pub date: Option<String>,
    pub encrypted: Option<bool>,
    pub last: bool,
    pub unreadable: bool,
    #[serde(skip)]
    pub key: Option<String>,
}
fn plist(dir: &Path, name: &str) -> Option<plist::Dictionary> {
    let path = dir.join(name);
    let f = safefs::probe(&path).ok()?;
    if f.size > 32 * 1024 * 1024 {
        return None;
    }
    let handle = safefs::read_verified(&path, &Expected::from_facts(&f), dir).ok()?;
    Value::from_reader(handle).ok()?.into_dictionary()
}
pub fn device(dir: &Path) -> Device {
    let info = plist(dir, "Info.plist");
    let manifest = plist(dir, "Manifest.plist");
    let lock = manifest
        .as_ref()
        .and_then(|d| d.get("Lockdown")?.as_dictionary());
    let field = |a: &str, b: &str| {
        info.as_ref()
            .and_then(|d| d.get(a))
            .or_else(|| lock?.get(b))
            .and_then(Value::as_string)
            .filter(|s| !s.trim().is_empty() && s.len() <= 256 && !s.chars().any(char::is_control))
            .map(str::to_owned)
    };
    let date = info
        .as_ref()
        .and_then(|d| d.get("Last Backup Date"))
        .or_else(|| manifest.as_ref()?.get("Date"))
        .and_then(Value::as_date)
        .map(|d| d.to_xml_format());
    Device {
        name: field("Device Name", "DeviceName"),
        model: field("Product Type", "ProductType"),
        version: field("Product Version", "ProductVersion"),
        date,
        encrypted: manifest
            .as_ref()
            .and_then(|d| d.get("IsEncrypted")?.as_boolean()),
        key: field("Target Identifier", "UniqueDeviceID")
            .or_else(|| field("Unique Identifier", "UniqueDeviceID"))
            .map(|s| s.to_ascii_lowercase()),
        unreadable: info.is_none() || manifest.is_none(),
        last: true,
    }
}
pub fn valid_name(s: &str) -> bool {
    // UDID historique ou moderne, éventuellement archivé par iTunes.
    let main = if s.len() >= 16
        && s.is_ascii()
        && s.as_bytes()[s.len() - 16] == b'-'
        && s.as_bytes()[s.len() - 7] == b'-'
        && s[s.len() - 15..]
            .bytes()
            .enumerate()
            .all(|(i, b)| i == 8 || b.is_ascii_digit())
    {
        &s[..s.len() - 16]
    } else {
        s
    };
    (main.len() == 40 && main.bytes().all(|b| b.is_ascii_hexdigit()))
        || (main.len() == 25
            && main.bytes().enumerate().all(|(i, b)| {
                if i == 8 {
                    b == b'-'
                } else {
                    b.is_ascii_hexdigit()
                }
            }))
}
pub struct Tree {
    pub digest: [u8; 32],
    pub bytes: u64,
    entries: Vec<(PathBuf, Expected, bool)>,
}
pub fn tree(dir: &Path, exclusive: bool) -> Result<Tree, SkipReason> {
    let mut t = Tree {
        digest: [0; 32],
        bytes: 0,
        entries: vec![],
    };
    let mut hash = Sha256::new();
    walk(dir, 0, exclusive, &mut t, &mut hash)?;
    t.digest = hash.finalize().into();
    Ok(t)
}
fn walk(
    dir: &Path,
    depth: u32,
    exclusive: bool,
    t: &mut Tree,
    hash: &mut Sha256,
) -> Result<(), SkipReason> {
    if depth > 16 {
        return Err(SkipReason::LimitReached);
    }
    let _guard = DirGuard::open(dir).map_err(|_| SkipReason::OutsideRoot)?;
    let mut paths = Vec::new();
    for e in std::fs::read_dir(dir).map_err(|_| SkipReason::AccessDenied)? {
        if paths.len() + t.entries.len() >= 1_000_000 {
            return Err(SkipReason::LimitReached);
        }
        paths.push(e.map_err(|_| SkipReason::IoError)?.path());
    }
    paths.sort();
    for p in paths {
        let n = p
            .file_name()
            .and_then(|n| n.to_str())
            .filter(|s| !safefs::suspicious_name(s))
            .ok_or(SkipReason::Special)?;
        let f = safefs::probe(&p).map_err(|_| SkipReason::IoError)?;
        let exp = Expected::from_facts(&f);
        // Encodage stable entre versions, indépendant du format Debug de Rust.
        hash.update(depth.to_le_bytes());
        hash.update((n.len() as u64).to_le_bytes());
        hash.update(n.as_bytes());
        hash.update([u8::from(f.kind == FileKind::Directory)]);
        hash.update(exp.identity.volume.to_le_bytes());
        hash.update(exp.identity.index.to_le_bytes());
        hash.update(exp.size.to_le_bytes());
        for stamp in [exp.precise_mtime, exp.birth] {
            hash.update(stamp.unwrap_or(i64::MIN).to_le_bytes());
        }
        match f.kind {
            FileKind::Directory => walk(&p, depth + 1, exclusive, t, hash)?,
            FileKind::Regular if f.links == 1 => {
                if exclusive {
                    safefs::exclusive(&p, &exp, dir)?
                }
                t.bytes = t
                    .bytes
                    .checked_add(f.size)
                    .ok_or(SkipReason::LimitReached)?;
            }
            _ => return Err(SkipReason::Special),
        }
        t.entries.push((p, exp, f.kind == FileKind::Directory));
    }
    Ok(())
}

pub fn verify(path: &Path, it: &crate::quarantine::Item) -> Result<Tree, SkipReason> {
    let f = safefs::probe(path).map_err(|_| SkipReason::IoError)?;
    if f.kind != FileKind::Directory || f.identity != it.identity || f.birth != it.birth {
        return Err(SkipReason::Changed);
    }
    let t = tree(path, true)?;
    if Some(t.digest) != it.inventory || t.bytes != it.size {
        return Err(SkipReason::Changed);
    }
    Ok(t)
}
pub fn purge(path: &Path, it: &crate::quarantine::Item, root: &Path) -> Result<(), SkipReason> {
    let guard = DirGuard::open(path).map_err(|_| SkipReason::OutsideRoot)?;
    let t = verify(path, it)?;
    for (p, e, dir) in t.entries {
        if dir {
            safefs::remove_empty(&p, &e, path)
        } else {
            safefs::delete_verified(&p, &e, path)
        }
        .map_err(|_| SkipReason::Uncertain)?;
    }
    drop(guard);
    safefs::remove_empty(path, &it.expected(), root).map_err(|_| SkipReason::Uncertain)
}
