//! Ouverture de panneaux système depuis une liste fermée. Aucune URI ni commande libre :
//! `explorer.exe` reçoit soit une constante de la table, soit `/select,"<chemin validé>"`.
use crate::types::{PlatformError, SystemPanel};
use std::path::Path;

/// Table fermée panneau → argument d'`explorer.exe`.
fn panel_uri(panel: SystemPanel) -> &'static str {
    match panel {
        SystemPanel::InstalledApps => "ms-settings:appsfeatures",
        SystemPanel::StartupApps => "ms-settings:startupapps",
        SystemPanel::WindowsSecurity => "windowsdefender:",
        SystemPanel::StorageSettings => "ms-settings:storagesense",
        SystemPanel::RecycleBin => "shell:RecycleBinFolder",
        SystemPanel::BatteryUsage => "ms-settings:batterysaver-usagedetails",
        SystemPanel::AsusSupport => "https://www.asus.com/support/faq/1047338/",
        SystemPanel::AsusFa506iu => {
            "https://www.asus.com/us/supportonly/fa506iu/helpdesk_download/"
        }
        SystemPanel::WindowsUpdate => "ms-settings:windowsupdate",
    }
}

pub fn open(panel: SystemPanel) -> Result<(), PlatformError> {
    #[cfg(windows)]
    {
        spawn_explorer(|c| {
            c.arg(panel_uri(panel));
        })
    }
    #[cfg(not(windows))]
    {
        let _ = panel_uri(panel);
        Err(PlatformError::Unsupported)
    }
}

/// Affiche un fichier ou dossier dans l'explorateur (sélectionné).
pub fn reveal(path: &Path) -> Result<(), PlatformError> {
    #[cfg(windows)]
    {
        let s = path
            .to_str()
            .ok_or_else(|| PlatformError::Failed("chemin non représentable en Unicode".into()))?;
        let arg = select_arg(s)?;
        if !path.exists() {
            return Err(PlatformError::Failed("élément introuvable".into()));
        }
        spawn_explorer(|c| {
            use std::os::windows::process::CommandExt;
            c.raw_arg(&arg);
        })
    }
    #[cfg(not(windows))]
    {
        let _ = path;
        Err(PlatformError::Unsupported)
    }
}

/// Construit l'argument brut `/select,"C:\chemin"` après validation (fonction pure, testée
/// hors Windows). Refuse : guillemet ou caractère de contrôle, chemin non absolu (lettre de
/// lecteur exigée), chemin réseau `\\…` ; le préfixe `\\?\` est retiré.
#[cfg_attr(not(windows), allow(dead_code))]
fn select_arg(path: &str) -> Result<String, PlatformError> {
    let refuse = |why: &str| Err(PlatformError::Failed(format!("chemin refusé : {why}")));
    if path.chars().any(|c| c == '"' || c.is_control()) {
        return refuse("caractère interdit");
    }
    let p = path.strip_prefix(r"\\?\").unwrap_or(path);
    if p.starts_with(r"\\")
        || p.starts_with("//")
        || p.get(..4).is_some_and(|s| s.eq_ignore_ascii_case(r"UNC\"))
    {
        return refuse("chemin réseau");
    }
    let b = p.as_bytes();
    let absolute = b.len() >= 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && b[2] == b'\\';
    if !absolute {
        return refuse("chemin non absolu");
    }
    // Un antislash final ferait échapper le guillemet fermant par certains analyseurs :
    // on le retire, et une racine de lecteur (`C:\`, sans espace) passe sans guillemets.
    if p.len() == 3 {
        return Ok(format!("/select,{p}"));
    }
    let p = p.trim_end_matches('\\');
    Ok(format!("/select,\"{p}\""))
}

#[cfg(windows)]
pub(super) fn spawn_explorer(
    f: impl FnOnce(&mut std::process::Command),
) -> Result<(), PlatformError> {
    let exe = std::env::var_os("SystemRoot")
        .map(std::path::PathBuf::from)
        .filter(|p| p.is_absolute())
        .map(|p| p.join("explorer.exe"))
        .unwrap_or_else(|| std::path::PathBuf::from(r"C:\Windows\explorer.exe"));
    let mut cmd = std::process::Command::new(exe);
    f(&mut cmd);
    // explorer.exe rend la main immédiatement et renvoie souvent un code non nul même en
    // cas de succès : seul l'échec de lancement est une erreur.
    cmd.spawn()
        .map(|_| ())
        .map_err(|e| PlatformError::Failed(format!("lancement de l'explorateur impossible : {e}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn table_fermee() {
        assert_eq!(panel_uri(SystemPanel::RecycleBin), "shell:RecycleBinFolder");
        assert_eq!(panel_uri(SystemPanel::WindowsSecurity), "windowsdefender:");
    }

    #[test]
    fn select_valide() {
        assert_eq!(
            select_arg(r"C:\Users\a\Fichier.txt").unwrap(),
            r#"/select,"C:\Users\a\Fichier.txt""#
        );
        assert_eq!(select_arg(r"\\?\D:\x").unwrap(), r#"/select,"D:\x""#);
        assert_eq!(
            select_arg(r"C:\dossier\").unwrap(),
            r#"/select,"C:\dossier""#
        );
        assert_eq!(select_arg(r"C:\").unwrap(), r"/select,C:\");
    }

    #[test]
    fn select_refuse() {
        for bad in [
            r#"C:\a"b"#,
            "C:\\a\nb",
            r"relatif\x",
            r"\x",
            r"C:x",
            r"\\serveur\partage\x",
            r"\\?\UNC\serveur\partage",
            r"\\.\C:\x",
            "",
        ] {
            assert!(select_arg(bad).is_err(), "{bad}");
        }
    }

    #[cfg(not(windows))]
    #[test]
    fn non_pris_en_charge() {
        assert_eq!(
            open(SystemPanel::RecycleBin),
            Err(PlatformError::Unsupported)
        );
        assert_eq!(reveal(Path::new("/tmp")), Err(PlatformError::Unsupported));
    }
}
