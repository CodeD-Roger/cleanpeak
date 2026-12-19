//! Fermeture propre d'une application avant sa désinstallation : seules les fenêtres des programmes
//! rangés dans SON dossier reçoivent une demande de fermeture (comme un clic sur la croix). Rien n'est
//! jamais forcé : une application qui demande d'enregistrer un document reste ouverte, et on le dit.
#![cfg_attr(not(windows), allow(dead_code))]
use crate::types::PlatformError;

/// Dossier assez précis pour n'appartenir qu'à une application : `C:\X\Y` au moins, jamais un dossier
/// commun de Windows. Rendu en minuscules, terminé par `\`.
fn own_dir(dir: &str, shared: &[String]) -> Option<String> {
    let d = dir.trim().trim_matches('"').replace('/', "\\");
    let d = d.trim_end_matches('\\').to_lowercase();
    let b = d.as_bytes();
    let local = b.len() > 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && b[2] == b'\\';
    let parts: Vec<&str> = d.split('\\').collect();
    let plain = parts
        .iter()
        .all(|p| !p.is_empty() && *p != "." && *p != "..");
    if !local || !plain || parts.len() < 3 {
        return None;
    }
    let d = format!("{d}\\");
    // Ni un dossier commun, ni un de ses parents, ni rien sous Windows.
    let common = shared.iter().any(|s| {
        let s = format!("{}\\", s.trim_end_matches('\\').to_lowercase());
        s.starts_with(&d)
    });
    (!common && parts[1] != "windows").then_some(d)
}

fn inside(image: &str, dir: &str) -> bool {
    image.to_lowercase().starts_with(dir)
}

/// Demande aux programmes de ce dossier de se fermer, attend dix secondes. `Ok(true)` : plus aucun ne
/// tourne, ou dossier inutilisable (rien à fermer d'ici, le désinstalleur s'en charge).
pub fn close_under(dir: &std::path::Path) -> Result<bool, PlatformError> {
    #[cfg(windows)]
    {
        win::close_under(dir)
    }
    #[cfg(not(windows))]
    {
        let _ = dir;
        Err(PlatformError::Unsupported)
    }
}

#[cfg(windows)]
mod win {
    use super::*;
    use std::time::{Duration, Instant};
    use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
    use windows_sys::Win32::Foundation::{CloseHandle, HWND};
    use windows_sys::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindowThreadProcessId, IsWindowVisible, PostMessageW, WM_CLOSE,
    };

    struct Targets {
        pids: Vec<u32>,
        dir: String,
    }

    fn running(dir: &str) -> Result<Vec<u32>, PlatformError> {
        let failed = || PlatformError::Failed("lecture des programmes ouverts impossible".into());
        let mut sys = System::new().map_err(|_| failed())?;
        sys.refresh_processes_specifics(
            ProcessesToUpdate::All,
            true,
            ProcessRefreshKind::nothing().with_exe(UpdateKind::Always),
        );
        let me = sys
            .process(Pid::from_u32(std::process::id()))
            .and_then(|p| p.session_id())
            .ok_or_else(failed)?;
        Ok(sys
            .processes()
            .values()
            .filter(|p| p.session_id() == Some(me))
            .filter(|p| {
                p.exe()
                    .and_then(|e| e.to_str())
                    .is_some_and(|e| inside(e, dir))
            })
            .map(|p| p.pid().as_u32())
            .collect())
    }

    unsafe extern "system" fn ask(hwnd: HWND, data: isize) -> i32 {
        // SAFETY: EnumWindows est synchrone, `data` désigne le contexte vivant de `close_under`.
        let t = unsafe { &*(data as *const Targets) };
        let mut pid = 0;
        unsafe {
            GetWindowThreadProcessId(hwnd, &mut pid);
            if !t.pids.contains(&pid) || IsWindowVisible(hwnd) == 0 {
                return 1;
            }
            // Le numéro a pu être réattribué depuis l'instantané : l'image est relue.
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if !h.is_null() {
                let mut path = [0u16; 32768];
                let mut len = path.len() as u32;
                if QueryFullProcessImageNameW(h, 0, path.as_mut_ptr(), &mut len) != 0
                    && inside(&String::from_utf16_lossy(&path[..len as usize]), &t.dir)
                {
                    PostMessageW(hwnd, WM_CLOSE, 0, 0);
                }
                CloseHandle(h);
            }
        }
        1
    }

    pub(super) fn close_under(dir: &std::path::Path) -> Result<bool, PlatformError> {
        let shared: Vec<String> = [
            "ProgramFiles",
            "ProgramFiles(x86)",
            "ProgramW6432",
            "ProgramData",
            "CommonProgramFiles",
            "CommonProgramFiles(x86)",
            "USERPROFILE",
            "APPDATA",
            "LOCALAPPDATA",
            "PUBLIC",
        ]
        .iter()
        .filter_map(|n| std::env::var(n).ok())
        .chain(std::env::var("LOCALAPPDATA").map(|l| format!(r"{l}\Programs")))
        .collect();
        let Some(dir) = dir.to_str().and_then(|d| own_dir(d, &shared)) else {
            return Ok(true);
        };
        // Se désinstaller soi-même : son désinstalleur s'occupe de fermer cette fenêtre.
        if std::env::current_exe()
            .ok()
            .and_then(|e| e.to_str().map(|e| inside(e, &dir)))
            .unwrap_or(false)
        {
            return Ok(true);
        }
        let pids = running(&dir)?;
        if pids.is_empty() {
            return Ok(true);
        }
        let t = Targets { pids, dir };
        // SAFETY: référence valide jusqu'au retour de l'énumération.
        if unsafe { EnumWindows(Some(ask), std::ptr::from_ref(&t) as isize) } == 0 {
            return Err(PlatformError::Failed(
                "énumération des fenêtres impossible".into(),
            ));
        }
        let end = Instant::now() + Duration::from_secs(10);
        loop {
            if running(&t.dir)?.is_empty() {
                return Ok(true);
            }
            if Instant::now() >= end {
                return Ok(false);
            }
            std::thread::sleep(Duration::from_millis(300));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn jamais_un_dossier_commun() {
        let shared = [
            r"C:\Program Files".to_string(),
            r"C:\Users\moi\AppData\Local".to_string(),
        ];
        let own = |d: &str| own_dir(d, &shared);
        assert_eq!(
            own(r#""C:\Program Files\App X\""#).as_deref(),
            Some(r"c:\program files\app x\")
        );
        for bad in [
            "",
            r"C:\",
            r"C:\Program Files",
            r"C:\Program Files\",
            r"C:\Users\moi",
            r"C:\Windows\System32",
            r"C:\a\..\Windows",
            r"\\serveur\p\x",
            "App",
        ] {
            assert_eq!(own(bad), None, "{bad}");
        }
        assert!(inside(
            r"C:\Program Files\App X\a.exe",
            r"c:\program files\app x\"
        ));
        assert!(!inside(
            r"C:\Program Files\App XY\a.exe",
            r"c:\program files\app x\"
        ));
    }
}
