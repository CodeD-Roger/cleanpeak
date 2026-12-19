//! Résolution des dossiers connus. Sous Windows, `SHGetKnownFolderPath` d'abord (insensible
//! aux variables d'environnement modifiées), variables d'environnement en secours.
use cleanpeak_core::scan::Roots;
use std::path::PathBuf;

/// Racines des règles de nettoyage (`%LOCALAPPDATA%`, `%TEMP%`). Hors Windows : vide (le
/// nettoyage y est désactivé).
pub fn cleanup_roots() -> Roots {
    #[cfg(windows)]
    {
        Roots {
            local_app_data: local_app_data(),
            roaming_app_data: known_folder(&windows_sys::Win32::UI::Shell::FOLDERID_RoamingAppData),
            temp: Some(std::env::temp_dir()).filter(|p| p.is_absolute()),
        }
    }
    #[cfg(not(windows))]
    {
        Roots::default()
    }
}

/// Dossier de données de CleanPeak (`%LOCALAPPDATA%\CleanPeakData`). Volontairement distinct du dossier
/// d'installation NSIS par utilisateur (`%LOCALAPPDATA%\CleanPeak`) : une désinstallation ne
/// doit jamais emporter la quarantaine.
pub fn data_dir() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        local_app_data().map(|p| p.join("CleanPeakData"))
    }
    #[cfg(target_os = "macos")]
    {
        home_dir().map(|h| h.join("Library/Application Support/CleanPeak"))
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        xdg_data_dir(std::env::var_os("XDG_DATA_HOME"), home_dir())
    }
}

/// Dossier personnel de l'utilisateur (point de départ du module Stockage).
pub fn home_dir() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::Shell::FOLDERID_Profile;
        known_folder(&FOLDERID_Profile).or_else(|| env_dir("USERPROFILE"))
    }
    #[cfg(not(windows))]
    {
        env_dir("HOME")
    }
}

/// Dossiers du système et des applications, jamais proposés à la suppression. Sous Windows, un
/// dossier connu introuvable est une erreur : mieux vaut ne rien permettre que d'en oublier un.
pub fn system_dirs() -> std::io::Result<Vec<PathBuf>> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::Shell::{
            FOLDERID_ProgramData, FOLDERID_ProgramFiles, FOLDERID_ProgramFilesX86, FOLDERID_Windows,
        };
        let miss = || std::io::Error::other("dossier système introuvable");
        let mut out = vec![];
        for id in [
            &FOLDERID_Windows,
            &FOLDERID_ProgramFiles,
            &FOLDERID_ProgramFilesX86,
            &FOLDERID_ProgramData,
        ] {
            out.push(known_folder(id).ok_or_else(miss)?);
        }
        // `AppData` entier : Local, LocalLow et Roaming.
        let local = local_app_data().ok_or_else(miss)?;
        out.push(local.parent().ok_or_else(miss)?.to_path_buf());
        out.push(local);
        Ok(out)
    }
    #[cfg(not(windows))]
    {
        let mut out: Vec<PathBuf> = [
            "/usr",
            "/etc",
            "/var",
            "/opt",
            "/System",
            "/Library",
            "/Applications",
        ]
        .map(PathBuf::from)
        .into();
        out.extend(home_dir().map(|h| h.join("Library")));
        Ok(out)
    }
}

/// Où chercher les restes d'une application désinstallée. Les identifiants sont écrits dans la
/// quarantaine : ne jamais les renommer, la restauration en dépend.
pub fn leftover_roots() -> Vec<cleanpeak_core::leftovers::LeftoverRoot> {
    #[cfg(windows)]
    {
        use cleanpeak_core::leftovers::LeftoverRoot;
        use windows_sys::Win32::UI::Shell::{
            FOLDERID_CommonPrograms, FOLDERID_Desktop, FOLDERID_LocalAppDataLow,
            FOLDERID_ProgramData, FOLDERID_ProgramFiles, FOLDERID_ProgramFilesX86,
            FOLDERID_Programs, FOLDERID_PublicDesktop, FOLDERID_RoamingAppData,
        };
        let local = local_app_data();
        [
            (
                "leftover_programs",
                known_folder(&FOLDERID_ProgramFiles),
                true,
            ),
            (
                "leftover_programs_x86",
                known_folder(&FOLDERID_ProgramFilesX86),
                true,
            ),
            (
                "leftover_user_programs",
                local.as_ref().map(|p| p.join("Programs")),
                true,
            ),
            // Raccourcis : aucun dossier n'y est cherché par son nom.
            ("leftover_menu", known_folder(&FOLDERID_Programs), true),
            (
                "leftover_menu_all",
                known_folder(&FOLDERID_CommonPrograms),
                true,
            ),
            ("leftover_desktop", known_folder(&FOLDERID_Desktop), true),
            (
                "leftover_desktop_all",
                known_folder(&FOLDERID_PublicDesktop),
                true,
            ),
            ("leftover_local", local, false),
            (
                "leftover_locallow",
                known_folder(&FOLDERID_LocalAppDataLow),
                false,
            ),
            (
                "leftover_roaming",
                known_folder(&FOLDERID_RoamingAppData),
                false,
            ),
            (
                "leftover_program_data",
                known_folder(&FOLDERID_ProgramData),
                false,
            ),
        ]
        .into_iter()
        .filter_map(|(id, path, programs)| {
            Some(LeftoverRoot {
                id,
                path: path?,
                programs,
            })
        })
        .collect()
    }
    #[cfg(not(windows))]
    {
        vec![]
    }
}

/// Variable d'environnement contenant un chemin absolu, sinon `None`.
fn env_dir(var: &str) -> Option<PathBuf> {
    std::env::var_os(var)
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
}

#[cfg_attr(any(windows, target_os = "macos"), allow(dead_code))]
fn xdg_data_dir(xdg: Option<std::ffi::OsString>, home: Option<PathBuf>) -> Option<PathBuf> {
    // La spécification XDG impose d'ignorer une valeur relative.
    match xdg.map(PathBuf::from).filter(|p| p.is_absolute()) {
        Some(base) => Some(base.join("cleanpeak")),
        None => home.map(|h| h.join(".local/share/cleanpeak")),
    }
}

#[cfg(windows)]
fn local_app_data() -> Option<PathBuf> {
    use windows_sys::Win32::UI::Shell::FOLDERID_LocalAppData;
    known_folder(&FOLDERID_LocalAppData).or_else(|| env_dir("LOCALAPPDATA"))
}

/// Chemin d'un dossier connu de Windows (`FOLDERID_*`), `None` si l'API échoue.
#[cfg(windows)]
pub(crate) fn known_folder(id: &windows_sys::core::GUID) -> Option<PathBuf> {
    use std::ffi::OsString;
    use std::os::windows::ffi::OsStringExt;
    use windows_sys::Win32::System::Com::CoTaskMemFree;
    use windows_sys::Win32::UI::Shell::SHGetKnownFolderPath;

    let mut raw: windows_sys::core::PWSTR = std::ptr::null_mut();
    // SAFETY: `id` pointe sur un GUID valide ; `raw` reçoit une chaîne allouée par
    // l'API (à libérer par CoTaskMemFree, y compris en cas d'échec selon la doc).
    let hr = unsafe { SHGetKnownFolderPath(id, 0, std::ptr::null_mut(), &mut raw) };
    let result = if hr >= 0 && !raw.is_null() {
        // SAFETY: chaîne UTF-16 terminée par zéro, renvoyée par l'API.
        let len = (0..).take_while(|&i| unsafe { *raw.add(i) } != 0).count();
        let slice = unsafe { std::slice::from_raw_parts(raw, len) };
        Some(PathBuf::from(OsString::from_wide(slice))).filter(|p| p.is_absolute())
    } else {
        None
    };
    if !raw.is_null() {
        // SAFETY: pointeur alloué par SHGetKnownFolderPath.
        unsafe { CoTaskMemFree(raw as *const core::ffi::c_void) };
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)] // chemins XDG : sémantique Unix (`/x` n'est pas absolu sous Windows)
    #[test]
    fn xdg_absolu_prioritaire() {
        assert_eq!(
            xdg_data_dir(Some("/x/data".into()), Some("/home/u".into())),
            Some(PathBuf::from("/x/data/cleanpeak"))
        );
    }

    #[test]
    fn xdg_relatif_ignore() {
        assert_eq!(
            xdg_data_dir(Some("rel".into()), Some("/home/u".into())),
            Some(PathBuf::from("/home/u/.local/share/cleanpeak"))
        );
        assert_eq!(xdg_data_dir(None, None), None);
    }

    #[test]
    fn dossiers_systeme_connus() {
        let d = system_dirs().unwrap();
        assert!(d.len() >= 6 && d.iter().all(|p| p.is_absolute()), "{d:?}");
    }

    #[cfg(not(windows))]
    #[test]
    fn nettoyage_desactive_hors_windows() {
        let r = cleanup_roots();
        assert!(r.local_app_data.is_none() && r.temp.is_none());
    }
}
