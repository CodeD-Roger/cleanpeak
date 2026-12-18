//! Vie privée Windows. ConsentStore est une trace, pas une API de révocation.
//! Les noms de clés et les chemins restent dans le moteur.
use crate::PlatformError;
use serde::Serialize;

#[derive(Debug, Serialize, PartialEq)]
pub struct AppPermission {
    pub id: String,
    pub device: &'static str,
    pub name: String,
    /// Valeur enregistrée pour cette entrée, sans présumer des stratégies globales.
    pub allowed: Option<bool>,
    pub last_used: Option<u64>,
    pub in_use: bool,
    pub revocable: bool,
}

#[derive(Debug, Serialize, PartialEq)]
pub struct BrowserStatus {
    pub id: &'static str,
    /// Vrai même si seul un processus sans fenêtre subsiste.
    pub still_open: bool,
}

#[cfg(windows)]
mod win;
#[cfg(windows)]
pub use win::{clear_recent, close_app, open, open_apps, permissions, recent_count};

#[cfg(not(windows))]
mod unsupported {
    use super::*;
    pub fn permissions() -> Result<Vec<AppPermission>, PlatformError> {
        Err(PlatformError::Unsupported)
    }
    pub fn open(_: &str) -> Result<(), PlatformError> {
        Err(PlatformError::Unsupported)
    }
    pub fn recent_count() -> Result<usize, PlatformError> {
        Err(PlatformError::Unsupported)
    }
    pub fn clear_recent() -> Result<usize, PlatformError> {
        Err(PlatformError::Unsupported)
    }
    pub fn open_apps(_: &[String]) -> Result<Vec<&'static str>, PlatformError> {
        Err(PlatformError::Unsupported)
    }
    pub fn close_app(_: &str) -> Result<BrowserStatus, PlatformError> {
        Err(PlatformError::Unsupported)
    }
}
#[cfg(not(windows))]
pub use unsupported::*;

pub fn revoke(id: &str) -> Result<AppPermission, PlatformError> {
    refuse_revoke(permissions()?, id)
}

// Windows documente le réglage individuel dans Paramètres pour le Store,
// mais pas l'application d'un Deny écrit directement sous HKCU. Aucun droit d'écriture.
fn refuse_revoke(entries: Vec<AppPermission>, id: &str) -> Result<AppPermission, PlatformError> {
    let message = if entries.iter().any(|entry| entry.id == id) {
        "autorisation non révocable ici : utilisez les paramètres de Windows"
    } else {
        "cette autorisation n'existe plus : actualisez la liste"
    };
    Err(PlatformError::Failed(message.into()))
}

#[cfg(any(windows, test))]
mod rules {
    use super::*;
    use sha2::{Digest, Sha256};

    pub const DEVICES: [(&str, &str); 2] = [("camera", "webcam"), ("microphone", "microphone")];

    pub fn panel(device: &str) -> Result<&'static str, PlatformError> {
        match device {
            "camera" => Ok("ms-settings:privacy-webcam"),
            "microphone" => Ok("ms-settings:privacy-microphone"),
            _ => Err(PlatformError::Failed("invalid_panel".into())),
        }
    }

    pub fn label(key: &str, desktop: bool, display: Option<String>) -> String {
        if !desktop {
            if let Some(name) =
                display.filter(|s| !s.trim().is_empty() && !s.contains(['/', '\\', '#']))
            {
                return name;
            }
        }
        // Ne jamais ouvrir l'exécutable désigné par le registre, même pour ses métadonnées.
        let leaf = key
            .rsplit(['#', '\\', '/', ':'])
            .next()
            .unwrap_or("")
            .trim();
        let name = if desktop {
            leaf
        } else {
            let family = leaf.split_once('_').map_or(leaf, |(name, _)| name);
            family.rsplit_once('.').map_or(family, |(_, name)| name)
        };
        if name.is_empty() {
            "Application inconnue".into()
        } else {
            name.into()
        }
    }

    pub fn permission(
        device: &'static str,
        key: &str,
        desktop: bool,
        display: Option<String>,
        value: Option<&str>,
        start: Option<u64>,
        stop: Option<u64>,
    ) -> AppPermission {
        let hash = Sha256::new()
            .chain_update(device)
            .chain_update([u8::from(desktop)])
            .chain_update(key.to_lowercase())
            .finalize();
        AppPermission {
            id: {
                use std::fmt::Write;
                let mut id = String::with_capacity(64);
                for byte in hash {
                    write!(id, "{byte:02x}").unwrap();
                }
                id
            },
            device,
            name: label(key, desktop, display),
            allowed: match value {
                Some("Allow") => Some(true),
                Some("Deny") => Some(false),
                _ => None,
            },
            last_used: stop
                .filter(|v| *v <= i64::MAX as u64)
                .and_then(|v| (v / 10_000_000).checked_sub(11_644_473_600)),
            in_use: stop == Some(0) && start.is_some_and(|v| v != 0),
            revocable: false,
        }
    }

    pub fn count_links(dir: &std::path::Path) -> std::io::Result<usize> {
        let mut count = 0;
        for entry in std::fs::read_dir(dir)? {
            let entry = entry?;
            // DirEntry::metadata ne suit pas les liens. Aucun raccourci n'est ouvert.
            let meta = entry.metadata()?;
            #[cfg(windows)]
            let reparse = {
                use std::os::windows::fs::MetadataExt;
                use windows_sys::Win32::Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT;
                meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
            };
            #[cfg(not(windows))]
            let reparse = meta.is_symlink();
            if shortcut(&entry.path(), meta.is_file(), reparse) {
                count += 1;
            }
        }
        Ok(count)
    }

    pub fn shortcut(path: &std::path::Path, regular: bool, reparse: bool) -> bool {
        regular
            && !reparse
            && path
                .extension()
                .is_some_and(|x| x.eq_ignore_ascii_case("lnk"))
    }

    pub type Browser = (&'static str, &'static str);
    const BROWSERS: [Browser; 4] = [
        ("chrome", "chrome.exe"),
        ("edge", "msedge.exe"),
        ("brave", "brave.exe"),
        ("firefox", "firefox.exe"),
    ];
    pub fn browser(id: &str) -> Result<Browser, PlatformError> {
        BROWSERS
            .into_iter()
            .find(|b| b.0 == id)
            .ok_or_else(|| PlatformError::Failed("navigateur inconnu".into()))
    }
    pub fn selection(names: &[String]) -> Result<Vec<Browser>, PlatformError> {
        let mut selected = Vec::new();
        for name in names {
            let item = browser(name)?;
            if !selected.contains(&item) {
                selected.push(item);
            }
        }
        Ok(selected)
    }
    pub fn matching_process(
        selected: &[Browser],
        image: &std::ffi::OsStr,
        session: u32,
        process_session: impl FnOnce() -> Option<u32>,
    ) -> Result<Option<&'static str>, PlatformError> {
        let Some(&(id, _)) = selected
            .iter()
            .find(|(_, exe)| image.eq_ignore_ascii_case(exe))
        else {
            return Ok(None);
        };
        let actual = process_session()
            .ok_or_else(|| PlatformError::Failed("session du navigateur indéterminée".into()))?;
        Ok((actual == session).then_some(id))
    }

    pub fn close_result(
        id: &'static str,
        reading: Result<bool, PlatformError>,
        wait: bool,
    ) -> Result<Option<BrowserStatus>, PlatformError> {
        match reading {
            Ok(true) | Err(_) if wait => Ok(None),
            other => other.map(|still_open| Some(BrowserStatus { id, still_open })),
        }
    }

    pub fn main_window(visible: bool, owned: bool, tool: bool) -> bool {
        visible && !owned && !tool
    }
}

#[cfg(test)]
mod tests {
    use super::{rules::*, *};

    #[test]
    fn noms_sans_chemins() {
        assert_eq!(label("C:#Users#Zoé#zoom.exe", true, None), "zoom.exe");
        assert_eq!(label(r"C:\Privé/test.exe", true, None), "test.exe");
        assert_eq!(
            label("Exemple.Photos_xyz", false, Some("Mes photos".into())),
            "Mes photos"
        );
        assert_eq!(
            label("Exemple.Photos_xyz", false, Some(r"C:\privé".into())),
            "Photos"
        );
    }

    #[test]
    fn consentement_et_filetime() {
        let read = |value, start, stop| permission("camera", "A", false, None, value, start, stop);
        let epoch = 116_444_736_000_000_000;
        let absent = read(None, None, None);
        assert_eq!(
            (absent.allowed, absent.last_used, absent.in_use),
            (None, None, false)
        );
        let active = read(Some("Allow"), Some(1), Some(0));
        assert_eq!(
            (active.allowed, active.last_used, active.in_use),
            (Some(true), None, true)
        );
        let past = read(Some("Deny"), None, Some(epoch + 19_999_999));
        assert_eq!(
            (past.allowed, past.last_used, past.in_use),
            (Some(false), Some(1), false)
        );
        assert_eq!(read(None, None, Some(epoch)).last_used, Some(0));
        for stop in [None, Some(0), Some(epoch - 1), Some(u64::MAX)] {
            let item = read(Some("Prompt"), Some(0), stop);
            assert_eq!(
                (item.allowed, item.last_used, item.in_use),
                (None, None, false)
            );
        }
        assert!(!read(None, Some(1), None).in_use);
        assert!(!read(None, None, Some(0)).in_use);
    }

    #[test]
    fn identifiants_et_refus() {
        let entry = |device, desktop| {
            permission(device, "C:#Privé#app.exe", desktop, None, None, None, None)
        };
        let app = entry("camera", true);
        assert!(!app.revocable && !entry("camera", false).revocable);
        assert_eq!(app.id.len(), 64);
        assert!(app.id.bytes().all(|b| b.is_ascii_hexdigit()));
        assert_eq!(app.id, entry("camera", true).id);
        assert_ne!(app.id, entry("microphone", true).id);
        assert_ne!(app.id, entry("camera", false).id);
        let unknown = refuse_revoke(vec![entry("camera", true)], "C:#Privé#app.exe").unwrap_err();
        let id = app.id.clone();
        let denied = refuse_revoke(vec![app], &id).unwrap_err();
        assert_ne!(unknown, denied);
    }

    #[test]
    fn listes_fermees() {
        for (device, branch) in DEVICES {
            assert_eq!(
                panel(device).unwrap(),
                format!("ms-settings:privacy-{branch}")
            );
        }
        assert!(panel("ms-settings:privacy-webcam").is_err());
        let names = ["edge", "chrome", "brave", "firefox", "chrome"].map(String::from);
        assert_eq!(
            selection(&names).unwrap(),
            [
                ("edge", "msedge.exe"),
                ("chrome", "chrome.exe"),
                ("brave", "brave.exe"),
                ("firefox", "firefox.exe")
            ]
        );
        for invalid in [
            "",
            "chrome.exe",
            "msedgewebview2",
            r"C:\firefox.exe",
            "explorer",
        ] {
            assert!(selection(&["edge".into(), invalid.into()]).is_err());
        }
        assert!(selection(&[]).unwrap().is_empty());
    }

    #[test]
    fn processus_de_la_session_et_attente_bornee() {
        let selected = [browser("edge").unwrap()];
        let identify =
            |name: &str, session| matching_process(&selected, name.as_ref(), 4, || session);
        assert_eq!(identify("MSEdge.exe", Some(4)), Ok(Some("edge")));
        assert_eq!(identify("msedge.exe", Some(3)), Ok(None));
        assert_eq!(identify("msedgewebview2.exe", None), Ok(None));
        assert!(identify("msedge.exe", None).is_err());
        assert_eq!(close_result("edge", Ok(true), true), Ok(None));
        assert!(
            close_result("edge", Ok(true), false)
                .unwrap()
                .unwrap()
                .still_open
        );
        assert!(
            !close_result("edge", Ok(false), true)
                .unwrap()
                .unwrap()
                .still_open
        );
        let missing = || Err(PlatformError::Failed("session".into()));
        assert_eq!(close_result("edge", missing(), true), Ok(None));
        assert!(close_result("edge", missing(), false).is_err());
    }

    #[test]
    fn raccourcis_a_la_racine_seulement() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::create_dir(root.join("dossier.lnk")).unwrap();
        for file in ["document.LNK", "dossier.lnk/enfant.lnk", "desktop.ini"] {
            std::fs::write(root.join(file), []).unwrap();
        }
        #[cfg(unix)]
        std::os::unix::fs::symlink(root.join("document.LNK"), root.join("lien.lnk")).unwrap();
        assert_eq!(count_links(root).unwrap(), 1);
    }

    #[test]
    fn fenetres_et_raccourcis() {
        assert!(main_window(true, false, false));
        assert!(!main_window(false, false, false));
        assert!(!main_window(true, true, false));
        assert!(!main_window(true, false, true));
        let path = std::path::Path::new("Exemple.LnK");
        assert!(shortcut(path, true, false));
        assert!(!shortcut(path, false, false));
        assert!(!shortcut(path, true, true));
        assert!(!shortcut(std::path::Path::new("a.lnk.bak"), true, false));
    }

    #[cfg(not(windows))]
    #[test]
    fn non_pris_en_charge() {
        use PlatformError::Unsupported;
        assert_eq!(permissions(), Err(Unsupported));
        assert_eq!(revoke("x"), Err(Unsupported));
        assert_eq!(open("camera"), Err(Unsupported));
        assert_eq!(recent_count(), Err(Unsupported));
        assert_eq!(clear_recent(), Err(Unsupported));
        assert_eq!(open_apps(&[]), Err(Unsupported));
        assert_eq!(close_app("edge"), Err(Unsupported));
    }
}
