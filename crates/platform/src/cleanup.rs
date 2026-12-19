//! Nettoyage de disque de Windows. Le processus élevé ne reçoit qu'un masque
//! de cinq bits et n'ouvre ni Tauri, ni les préférences du compte appelant.
use serde::{Deserialize, Serialize};
use std::{io, path::PathBuf};

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Action {
    Logs,
    Updates,
    Delivery,
    Thumbnails,
    Previous,
}

#[cfg(any(test, windows))]
const HANDLERS: [(Action, &str); 5] = [
    (Action::Logs, "Setup Log Files"),
    (Action::Updates, "Update Cleanup"),
    (Action::Delivery, "Delivery Optimization Files"),
    (Action::Thumbnails, "Thumbnail Cache"),
    (Action::Previous, "Previous Installations"),
];
fn mask(actions: &[Action]) -> io::Result<u8> {
    let bits = actions.iter().fold(0u8, |b, a| b | (1 << (*a as u8)));
    if bits == 0 || bits.count_ones() as usize != actions.len() {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    Ok(bits)
}
pub fn available() -> io::Result<Vec<Action>> {
    #[cfg(windows)]
    {
        win::available()
    }
    #[cfg(not(windows))]
    Err(io::ErrorKind::Unsupported.into())
}
pub fn run(actions: &[Action], confirmed: bool, rollback: bool) -> io::Result<()> {
    if !confirmed || (actions.contains(&Action::Previous) && !rollback) {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    let bits = mask(actions)?;
    #[cfg(windows)]
    {
        let available = win::available()?;
        if actions.iter().any(|a| !available.contains(a)) {
            return Err(io::ErrorKind::Unsupported.into());
        }
        crate::maintenance::win::cleanup(bits)
    }
    #[cfg(not(windows))]
    {
        let _ = bits;
        Err(io::ErrorKind::Unsupported.into())
    }
}
pub fn personal_dirs() -> io::Result<Vec<PathBuf>> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::Shell::*;
        [
            FOLDERID_Desktop,
            FOLDERID_Documents,
            FOLDERID_Downloads,
            FOLDERID_Music,
            FOLDERID_Pictures,
            FOLDERID_Videos,
        ]
        .iter()
        .map(|id| {
            crate::roots::known_folder(id)
                .ok_or_else(|| io::Error::other("Dossier personnel inaccessible"))
        })
        .collect()
    }
    #[cfg(not(windows))]
    Err(io::ErrorKind::Unsupported.into())
}
pub fn unused(paths: &[PathBuf]) -> Result<Vec<bool>, String> {
    #[cfg(windows)]
    {
        win::unused(paths).map_err(|e| {
            format!("État de montage ou inventaire des machines virtuelles indisponible ({e})")
        })
    }
    #[cfg(not(windows))]
    {
        let _ = paths;
        Err("Windows uniquement".into())
    }
}
#[cfg(windows)]
pub fn elevated(bits: &str) -> io::Result<()> {
    let mask = bits.parse::<u8>().map_err(io::Error::other)?;
    if !(1..32).contains(&mask) {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    win::clean(mask)
}

#[cfg(windows)]
mod win {
    use super::*;
    use crate::maintenance::win::system_dir;
    use std::{
        io::Write,
        os::windows::process::CommandExt,
        process::{Command, Stdio},
    };
    use windows_sys::Win32::{System::Threading::CREATE_NO_WINDOW, UI::Shell::IsUserAnAdmin};
    use winreg::{enums::*, RegKey};
    fn catalog() -> io::Result<RegKey> {
        RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey_with_flags(
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\VolumeCaches",
            KEY_READ | KEY_WOW64_64KEY,
        )
    }
    pub(super) fn available() -> io::Result<Vec<Action>> {
        std::fs::metadata(system_dir()?.join("cleanmgr.exe"))?;
        let root = catalog()?;
        let mut out = vec![];
        for (a, k) in HANDLERS {
            match root.open_subkey(k) {
                Ok(_) => out.push(a),
                Err(e) if e.kind() == io::ErrorKind::NotFound => (),
                Err(e) => return Err(e),
            }
        }
        Ok(out)
    }
    pub(super) fn clean(bits: u8) -> io::Result<()> {
        if unsafe { IsUserAnAdmin() } == 0 {
            return Err(io::ErrorKind::PermissionDenied.into());
        }
        // Un lancement direct de l'exécutable élevé doit lui aussi exiger un consentement.
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            MessageBoxW, IDYES, MB_DEFBUTTON2, MB_ICONWARNING, MB_YESNO,
        };
        let labels = [
            "Journaux d’installation",
            "Windows Update",
            "Optimisation de la distribution",
            "Miniatures",
            "Windows.old (perte du retour à la version précédente)",
        ];
        let selected = labels
            .iter()
            .enumerate()
            .filter_map(|(i, s)| (bits & (1 << i) != 0).then_some(*s))
            .collect::<Vec<_>>()
            .join("\n");
        let question: Vec<_> =
            format!("Confirmer la suppression définitive sur tous les lecteurs ?\n\n{selected}\0")
                .encode_utf16()
                .collect();
        // SAFETY: les deux chaînes UTF-16 terminées par NUL vivent pendant l'appel.
        if unsafe {
            MessageBoxW(
                std::ptr::null_mut(),
                question.as_ptr(),
                windows_sys::w!("CleanPeak"),
                MB_YESNO | MB_DEFBUTTON2 | MB_ICONWARNING,
            )
        } != IDYES
        {
            return Err(io::Error::from_raw_os_error(1223));
        }
        let dir = system_dir()?;
        let root = catalog()?;
        // Un profil neuf, absent de TOUS les gestionnaires, y compris ceux de tiers.
        let number = 1000
            + u16::from_str_radix(&cleanpeak_core::engine::random_id()[..4], 16)
                .map_err(io::Error::other)?
                % 9000;
        let flag = format!("StateFlags{number:04}");
        for name in root.enum_keys() {
            let key = root.open_subkey(name?)?;
            match key.get_raw_value(&flag) {
                Err(e) if e.kind() == io::ErrorKind::NotFound => (),
                Err(e) => return Err(e),
                Ok(_) => return Err(io::ErrorKind::AlreadyExists.into()),
            }
        }
        let mut keys = vec![];
        for (action, name) in HANDLERS {
            if bits & (1 << action as u8) != 0 {
                keys.push(
                    root.open_subkey_with_flags(name, KEY_READ | KEY_SET_VALUE | KEY_WOW64_64KEY)?,
                )
            }
        }
        let mut written = 0;
        let result = (|| {
            for k in &keys {
                k.set_value(&flag, &2u32)?;
                written += 1
            }
            let status = Command::new(dir.join("cleanmgr.exe"))
                .arg(format!("/sagerun:{number}"))
                .current_dir(&dir)
                .status()?;
            if !status.success() {
                return Err(io::Error::other("cleanmgr"));
            }
            Ok(())
        })();
        let mut cleanup = Ok(());
        for k in &keys[..written] {
            if let Err(e) = k.delete_value(&flag) {
                cleanup = Err(e)
            }
        }
        cleanup.and(result)
    }
    pub(super) fn unused(paths: &[PathBuf]) -> io::Result<Vec<bool>> {
        let dir = system_dir()?;
        let input: Vec<_> = paths
            .iter()
            .map(|p| p.to_string_lossy().trim_start_matches(r"\\?\").to_owned())
            .collect();
        // Script constant. Les noms ne sont que des données JSON sur l'entrée standard.
        let mut child = Command::new(dir.join(r"WindowsPowerShell\v1.0\powershell.exe"))
            .current_dir(dir)
            .args([
                "-NoLogo",
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                include_str!("images.ps1"),
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()?;
        let send = child
            .stdin
            .take()
            .ok_or_else(|| io::Error::other("stdin"))?
            .write_all(&serde_json::to_vec(&input)?);
        let out = child.wait_with_output()?;
        send?;
        if !out.status.success() {
            return Err(io::Error::other(if out.status.code() == Some(2) {
                "VMware ou VirtualBox est installé, une image peut servir à une machine virtuelle"
            } else {
                "Windows n'a pas répondu"
            }));
        }
        serde_json::from_slice(&out.stdout).map_err(io::Error::other)
    }
}
/// La boîte de dialogue générique peut résoudre un raccourci avant de rendre
/// le chemin. Exiger explicitement la sélection du lien lui-même, puis le refuser.
pub fn pick_files() -> io::Result<Option<Vec<PathBuf>>> {
    #[cfg(not(windows))]
    {
        Err(io::ErrorKind::Unsupported.into())
    }
    #[cfg(windows)]
    {
        use std::{ffi::OsString, os::windows::ffi::OsStringExt};
        use windows_sys::Win32::UI::Controls::Dialogs::*;
        let mut buffer = vec![0u16; 65536];
        let mut dialog = OPENFILENAMEW {
            lStructSize: std::mem::size_of::<OPENFILENAMEW>() as u32,
            lpstrFile: buffer.as_mut_ptr(),
            nMaxFile: buffer.len() as u32,
            Flags: OFN_EXPLORER
                | OFN_ALLOWMULTISELECT
                | OFN_FILEMUSTEXIST
                | OFN_PATHMUSTEXIST
                | OFN_NOCHANGEDIR
                | OFN_NODEREFERENCELINKS
                | OFN_DONTADDTORECENT,
            ..Default::default()
        };
        // SAFETY: tampon UTF-16 modifiable, valide pour tout l'appel synchrone.
        if unsafe { GetOpenFileNameW(&mut dialog) } == 0 {
            let code = unsafe { CommDlgExtendedError() };
            return if code == 0 {
                Ok(None)
            } else {
                Err(io::Error::other(format!("Sélecteur de fichiers ({code})")))
            };
        }
        let mut parts = buffer
            .split(|&v| v == 0)
            .take_while(|s| !s.is_empty())
            .map(|s| PathBuf::from(OsString::from_wide(s)));
        let first = parts.next().ok_or(io::ErrorKind::InvalidData)?;
        let mut paths = Vec::new();
        for name in parts {
            if name.file_name() != Some(name.as_os_str()) {
                return Err(io::ErrorKind::InvalidData.into());
            }
            paths.push(first.join(name));
        }
        if paths.is_empty() {
            paths.push(first)
        }
        Ok(Some(paths))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn closed() {
        assert_eq!(mask(&HANDLERS.map(|x| x.0)).unwrap(), 31);
        assert!(mask(&[]).is_err());
        assert!(mask(&[Action::Logs, Action::Logs]).is_err());
        assert!(run(&[Action::Previous], true, false).is_err());
        assert!(run(&[Action::Updates], false, false).is_err());
        assert!(serde_json::from_str::<Action>("\"DownloadsFolder\"").is_err());
    }
}
