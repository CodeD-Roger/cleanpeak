//! Verbes statiques par utilisateur. Aucun passage par cmd, PowerShell ou le shell
//! pour interpréter le nom reçu. Seuls les dossiers locaux sont pris en charge.
use serde::{Deserialize, Serialize};
#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum Verb {
    Scan,
    Uninstall,
}

pub fn parse(args: &[String]) -> Option<(Verb, String)> {
    let [_, flag, path] = args else { return None };
    Some((
        match flag.as_str() {
            "--explorer-scan" => Verb::Scan,
            "--explorer-uninstall" => Verb::Uninstall,
            _ => return None,
        },
        path.clone(),
    ))
}

#[cfg(any(test, windows))]
fn local(s: &str) -> bool {
    let b = s.as_bytes();
    if b.len() < 4 || b.len() > 4096 || !b[0].is_ascii_alphabetic() || &b[1..3] != b":\\" {
        return false;
    }
    s[3..].split('\\').all(|c| {
        let stem = c
            .split('.')
            .next()
            .unwrap_or_default()
            .trim()
            .to_ascii_uppercase();
        !c.is_empty()
            && !c.ends_with(['.', ' '])
            && !c.contains(['/', ':', '"', '*', '?', '<', '>', '|', '%', '\u{fffd}'])
            && !c.chars().any(|x| {
                x.is_control() || matches!(x,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}')
            })
            && !matches!(
                stem.as_str(),
                "CON" | "PRN" | "NUL" | "AUX" | "CONIN$" | "CONOUT$"
            )
            && !(stem.len() == 4 && (stem.starts_with("COM") || stem.starts_with("LPT")))
    })
}

#[cfg(windows)]
pub use win::*;
#[cfg(windows)]
mod win {
    use super::*;
    use cleanpeak_core::safefs::DirGuard;
    use std::{io, path::Path};
    use winreg::{enums::HKEY_CURRENT_USER, RegKey};
    fn spec(v: Verb) -> io::Result<(String, String)> {
        let exe = std::env::current_exe()?;
        let exe = exe.to_str().ok_or(io::ErrorKind::InvalidData)?;
        if exe.contains(['%', '"']) {
            return Err(io::ErrorKind::InvalidData.into());
        }
        let (key, flag) = match v {
            Verb::Scan => ("CleanPeak.Scan", "scan"),
            Verb::Uninstall => ("CleanPeak.Uninstall", "uninstall"),
        };
        Ok((
            format!(r"Software\Classes\Directory\shell\{key}"),
            format!(r#""{exe}" --explorer-{flag} "%1""#),
        ))
    }
    pub fn enabled(v: Verb) -> io::Result<bool> {
        let (path, cmd) = spec(v)?;
        match RegKey::predef(HKEY_CURRENT_USER).open_subkey(format!(r"{path}\command")) {
            Ok(key) => Ok(key.get_value::<String, _>("")? == cmd),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(false),
            Err(e) => Err(e),
        }
    }
    pub fn set(v: Verb, on: bool, fr: bool) -> io::Result<()> {
        let (path, cmd) = spec(v)?;
        let root = RegKey::predef(HKEY_CURRENT_USER);
        if on {
            let (key, _) = root.create_subkey(&path)?;
            key.set_value(
                "",
                &match (v, fr) {
                    (Verb::Scan, true) => "Analyser avec CleanPeak",
                    (Verb::Scan, false) => "Scan with CleanPeak",
                    (Verb::Uninstall, true) => "Désinstaller avec CleanPeak",
                    (Verb::Uninstall, false) => "Uninstall with CleanPeak",
                },
            )?;
            key.set_value("MultiSelectModel", &"Single")?;
            key.create_subkey("command")?.0.set_value("", &cmd)?;
        } else if enabled(v)? {
            root.delete_subkey(format!(r"{path}\command"))?;
            root.delete_subkey(path)?;
        }
        if enabled(v)? != on {
            return Err(io::Error::other("Explorateur"));
        }
        Ok(())
    }
    pub fn guard(s: &str) -> io::Result<Vec<DirGuard>> {
        if !local(s) {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        let root = [u16::from(s.as_bytes()[0]), 58, 92, 0];
        // SAFETY: racine de lecteur terminée par NUL, réseau exclu avant tout accès.
        if !matches!(
            unsafe { windows_sys::Win32::Storage::FileSystem::GetDriveTypeW(root.as_ptr()) },
            2 | 3
        ) {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        let ancestors: Vec<_> = Path::new(s).ancestors().collect();
        ancestors
            .into_iter()
            .rev()
            .skip(1)
            .map(DirGuard::open)
            .collect()
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn refus_avant_acces() {
        assert!(local(r"C:\Program Files\Mon outil"));
        for path in [
            r"\\serveur\partage",
            r"\\?\C:\temp",
            r"C:\a\..\b",
            r"C:\a:flux",
            r"C:\temp.",
            r"C:\NUL.txt",
            r"C:\%TEMP%",
            r"C:\a//x",
            r#"C:\x" --startup-on"#,
        ] {
            assert!(!local(path), "{path}");
        }
        assert!(parse(&["app", "--explorer-scan", "a", "b"].map(String::from)).is_none());
    }
}
