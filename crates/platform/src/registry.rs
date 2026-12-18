//! Réglages laissés dans `HKCU\Software` par une application désinstallée. Une clé n'est retirée
//! qu'après en avoir écrit une copie `.reg` : double-cliquer la copie remet tout en place.
//! `HKEY_LOCAL_MACHINE` n'est pas touché (droits administrateur).
#![cfg_attr(not(windows), allow(dead_code))]
use crate::types::PlatformError;
use cleanpeak_core::leftovers::AppIdentity;
use std::path::{Path, PathBuf};

/// Clés au nom de l'application, relatives à `HKCU\Software`.
pub fn find(app: &AppIdentity, others: &[AppIdentity]) -> Result<Vec<String>, PlatformError> {
    #[cfg(windows)]
    {
        win::find(app, others)
    }
    #[cfg(not(windows))]
    {
        let _ = (app, others);
        Err(PlatformError::Unsupported)
    }
}

/// Copie la clé dans `dir`, puis la supprime. Renvoie le fichier de copie.
pub fn remove(key: &str, dir: &Path) -> Result<PathBuf, PlatformError> {
    if !valid(key) {
        return Err(PlatformError::Failed("clé de registre refusée".into()));
    }
    #[cfg(windows)]
    {
        win::remove(key, dir)
    }
    #[cfg(not(windows))]
    {
        let _ = dir;
        Err(PlatformError::Unsupported)
    }
}

/// `nom` ou `éditeur\nom`, jamais une clé du système ni une racine.
fn valid(key: &str) -> bool {
    let parts: Vec<&str> = key.split('\\').collect();
    parts.len() <= 2
        && parts.iter().all(|p| {
            !p.trim().is_empty() && !p.contains(['"', '/']) && !p.contains(char::is_control)
        })
        && !["microsoft", "classes", "policies", "clients", "wow6432node"]
            .contains(&parts[0].trim().to_lowercase().as_str())
}

/// Nom de fichier sûr, tiré de la clé.
fn file_name(key: &str, at: i64, n: u32) -> String {
    let safe: String = key
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { '-' })
        .take(60)
        .collect();
    format!("{at}-{n}-{safe}.reg")
}

#[cfg(windows)]
mod win {
    use super::*;
    use crate::apps::win::open_read;
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    fn failed(what: &str, e: impl std::fmt::Display) -> PlatformError {
        PlatformError::Failed(format!("{what} : {e}"))
    }

    pub(super) fn find(
        app: &AppIdentity,
        others: &[AppIdentity],
    ) -> Result<Vec<String>, PlatformError> {
        let error = std::cell::RefCell::new(None);
        let keys = cleanpeak_core::leftovers::find_keys(app, others, &|sub| {
            let path = sub.map_or("Software".to_string(), |s| format!(r"Software\{s}"));
            match open_read(HKEY_CURRENT_USER, &path, 0) {
                Ok(Some(k)) => k.enum_keys().flatten().collect(),
                Ok(None) => vec![],
                Err(e) => {
                    // Racine illisible : le dire ; une clé protégée ailleurs est seulement ignorée.
                    if sub.is_none() {
                        *error.borrow_mut() = Some(e);
                    }
                    vec![]
                }
            }
        });
        match error.into_inner() {
            Some(e) => Err(failed("registre illisible", e)),
            None => Ok(keys),
        }
    }

    pub(super) fn remove(key: &str, dir: &Path) -> Result<PathBuf, PlatformError> {
        std::fs::create_dir_all(dir).map_err(|e| failed("copie impossible", e))?;
        // `reg.exe` ne comprend pas la forme `\\?\C:\…` des chemins canoniques.
        let plain = dir.to_string_lossy();
        let dir = Path::new(plain.strip_prefix(r"\\?\").unwrap_or(&plain));
        let at = cleanpeak_core::model::now_secs();
        let file = (0..1000)
            .map(|n| dir.join(file_name(key, at, n)))
            .find(|p| !p.exists())
            .ok_or_else(|| failed("copie impossible", "nom déjà pris"))?;
        let path = format!(r"Software\{key}");
        let windows = std::env::var_os("SystemRoot")
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
            .unwrap_or_else(|| r"C:\Windows".into());
        let status = Command::new(windows.join(r"System32\reg.exe"))
            .arg("export")
            .arg(format!(r"HKCU\{path}"))
            .arg(&file)
            .arg("/y")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|e| failed("copie impossible", e))?;
        // Copie relue avant toute suppression : en-tête et nom de la clé (UTF-16).
        let text: String = std::fs::read(&file)
            .map(|b| {
                let u: Vec<u16> = b
                    .as_chunks::<2>()
                    .0
                    .iter()
                    .map(|c| u16::from_le_bytes(*c))
                    .collect();
                String::from_utf16_lossy(&u).to_lowercase()
            })
            .unwrap_or_default();
        let header = format!(r"[hkey_current_user\{}]", path.to_lowercase());
        if !status.success() || !text.contains(&header) {
            return Err(PlatformError::Failed(format!(
                "{key} laissée en place : copie impossible"
            )));
        }
        RegKey::predef(HKEY_CURRENT_USER)
            .delete_subkey_all(&path)
            .map_err(|e| failed("suppression refusée par Windows", e))?;
        Ok(file)
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn removed_after_a_copy_that_restores_it() {
            let name = format!("CleanPeak Essai {}", std::process::id());
            let hkcu = RegKey::predef(HKEY_CURRENT_USER);
            let path = format!(r"Software\{name}");
            let (k, _) = hkcu.create_subkey(format!(r"{path}\sous")).unwrap();
            k.set_value("valeur", &"é").unwrap();
            let app = AppIdentity {
                name: name.clone(),
                ..Default::default()
            };
            assert_eq!(
                super::super::find(&app, &[]).unwrap(),
                std::slice::from_ref(&name)
            );
            let dir = std::env::temp_dir().join(format!("cleanpeak-reg-{}", std::process::id()));
            std::fs::create_dir_all(&dir).unwrap();
            // Forme canonique, comme le dossier de données de l'application.
            let file = super::super::remove(&name, &std::fs::canonicalize(&dir).unwrap()).unwrap();
            assert!(hkcu.open_subkey(&path).is_err());
            let ok = Command::new("reg.exe")
                .arg("import")
                .arg(&file)
                .status()
                .unwrap();
            assert!(ok.success());
            let v: String = hkcu
                .open_subkey(format!(r"{path}\sous"))
                .unwrap()
                .get_value("valeur")
                .unwrap();
            assert_eq!(v, "é");
            hkcu.delete_subkey_all(&path).unwrap();
            std::fs::remove_dir_all(dir).unwrap();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_app_keys_are_accepted() {
        assert!(valid("Truc") && valid(r"Acme\Truc 2"));
        for bad in [
            "",
            " ",
            r"\Truc",
            r"Truc\",
            r"a\b\c",
            "Microsoft",
            r"microsoft\Windows",
            "Classes",
            "a\"b",
            "a/b",
            "a\nb",
        ] {
            assert!(!valid(bad), "{bad:?}");
        }
        assert_eq!(file_name(r"Acme\Truc:2", 5, 0), "5-0-Acme-Truc-2.reg");
    }
}
