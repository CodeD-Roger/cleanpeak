//! Mises à jour d'applications par `winget`, le gestionnaire de paquets de Microsoft livré avec Windows 11.
//! Rien n'est téléchargé par CleanPeak : winget vérifie l'empreinte de chaque installateur. La commande n'a
//! pas de sortie structurée : le tableau est lu par position de colonnes, sans dépendre de la langue.
#![cfg_attr(not(windows), allow(dead_code))]
use crate::types::PlatformError;
use serde::Serialize;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct AppUpdate {
    pub id: String,
    pub name: String,
    pub version: String,
    pub available: String,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Updates {
    /// winget est présent sur ce PC.
    pub supported: bool,
    pub list: Vec<AppUpdate>,
    /// Lignes que winget a tronquées : annoncées, pas devinées.
    pub unreadable: u32,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Upgrade {
    pub ok: bool,
    pub detail: &'static str,
    pub code: Option<i32>,
}

/// Largeur à l'écran : les idéogrammes occupent deux colonnes.
fn width(c: char) -> usize {
    match c as u32 {
        0x1100..=0x115f
        | 0x2e80..=0xa4cf
        | 0xac00..=0xd7a3
        | 0xf900..=0xfaff
        | 0xfe30..=0xfe6f
        | 0xff00..=0xff60
        | 0xffe0..=0xffe6
        | 0x1f300..=0x1faff => 2,
        _ => 1,
    }
}

fn column(line: &str, from: usize, to: Option<usize>) -> String {
    let mut at = 0;
    let mut out = String::new();
    for c in line.chars() {
        if at >= from && to.is_none_or(|t| at < t) {
            out.push(c);
        }
        at += width(c);
    }
    out.trim().to_string()
}

pub(crate) fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 200
        && id.starts_with(|c: char| c.is_ascii_alphanumeric())
        && id
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, '.' | '-' | '_' | '+'))
}

/// `None` : aucun tableau dans la sortie.
pub(crate) fn parse(out: &str) -> Option<(Vec<AppUpdate>, u32)> {
    // winget redessine son indicateur d'attente sur la même ligne : seul l'état final compte.
    let lines: Vec<&str> = out
        .lines()
        .map(|l| l.trim_end_matches('\r').rsplit('\r').next().unwrap_or(""))
        .collect();
    let rule = lines
        .iter()
        .position(|l| l.trim().len() >= 20 && l.trim().bytes().all(|b| b == b'-'))?;
    let header = lines.get(rule.checked_sub(1)?)?;
    let mut starts = vec![];
    let (mut at, mut inside) = (0, false);
    for c in header.chars() {
        if !c.is_whitespace() && !inside {
            starts.push(at);
        }
        inside = !c.is_whitespace();
        at += width(c);
    }
    // Nom, ID, version, disponible, et la source s'il y en a plusieurs.
    if !matches!(starts.len(), 4 | 5) {
        return None;
    }
    let (mut list, mut unreadable) = (vec![], 0);
    for line in &lines[rule + 1..] {
        let col = |i: usize| column(line, starts[i], starts.get(i + 1).copied());
        let u = AppUpdate {
            name: col(0),
            id: col(1),
            version: col(2),
            available: col(3),
        };
        // Phrase de fin ou ligne vide : le tableau est terminé.
        if u.name.is_empty() || u.id.is_empty() || u.available.is_empty() {
            break;
        }
        if valid_id(&u.id) && !u.available.contains(char::is_whitespace) {
            list.push(u);
        } else {
            unreadable += 1;
        }
    }
    Some((list, unreadable))
}

/// Codes publiés dans la documentation de winget (`returnCodes.md`).
pub(crate) fn outcome(code: Option<i32>) -> Upgrade {
    let (ok, detail) = match code.map(|c| c as u32) {
        Some(0) => (true, "completed"),
        Some(0x8A15_0109 | 0x8A15_010B) => (true, "reboot"),
        Some(0x8A15_0101 | 0x8A15_0103 | 0x8A15_0111) => (false, "in_use"),
        Some(0x8A15_0102 | 0x8A15_006D) => (false, "busy"),
        // Installée d'une autre façon que le paquet proposé : recommencer donnerait le même refus.
        Some(0x8A15_008E | 0x8A15_0114) => (false, "mismatch"),
        // winget doit d'abord retirer l'ancienne version, et son désinstalleur a échoué ou manque.
        Some(0x8A15_002F | 0x8A15_0030 | 0x8A15_0057) => (false, "old_version"),
        Some(0x8A15_0008 | 0x8A15_002E | 0x8A15_006B | 0x8A15_0086) => (false, "download"),
        Some(0x8A15_0011 | 0x8A15_002D | 0x8A15_005E | 0x8A15_0060) => (false, "unsafe"),
        Some(0x8A15_0006 | 0x8A15_0049 | 0x8A15_0052 | 0x8A15_0108 | 0x8A15_0115) => {
            (false, "installer")
        }
        Some(0x8A15_010A) => (false, "reboot_first"),
        Some(0x8A15_0106) => (false, "memory"),
        Some(0x8A15_0019) => (false, "admin"),
        Some(0x8A15_001C | 0x8A15_003A | 0x8A15_010F) => (false, "policy"),
        Some(0x8A15_0104 | 0x8A15_0110) => (false, "dependency"),
        Some(0x8A15_004F | 0x8A15_0061 | 0x8A15_010D | 0x8A15_010E) => (false, "already"),
        Some(0x8A15_0068) => (false, "pinned"),
        Some(0x8A15_0105) => (false, "disk_full"),
        Some(0x8A15_0107) => (false, "no_network"),
        Some(0x8A15_010C) => (false, "refused"),
        Some(0x8A15_0010 | 0x8A15_002B | 0x8A15_0113) => (false, "not_applicable"),
        _ => (false, "failed"),
    };
    Upgrade { ok, detail, code }
}

pub fn list() -> Result<Updates, PlatformError> {
    #[cfg(windows)]
    {
        win::list()
    }
    #[cfg(not(windows))]
    {
        Err(PlatformError::Unsupported)
    }
}

/// Met à jour une application. L'identifiant doit venir d'une liste lue par `list`.
pub fn upgrade(id: &str) -> Result<Upgrade, PlatformError> {
    if !valid_id(id) {
        return Err(PlatformError::Failed("application inconnue".into()));
    }
    #[cfg(windows)]
    {
        win::run("upgrade", id)
    }
    #[cfg(not(windows))]
    {
        Err(PlatformError::Unsupported)
    }
}

/// Installe un paquet désigné par le code de CleanPeak, jamais par l'interface.
pub(crate) fn install(id: &'static str) -> Result<Upgrade, PlatformError> {
    #[cfg(windows)]
    {
        win::run("install", id)
    }
    #[cfg(not(windows))]
    {
        let _ = id;
        Err(PlatformError::Unsupported)
    }
}

#[cfg(windows)]
mod win {
    use super::*;
    use crate::security::win::capture;
    use std::{path::PathBuf, process::Command, time::Duration};

    fn exe() -> Option<PathBuf> {
        use windows_sys::Win32::UI::Shell::FOLDERID_LocalAppData;
        crate::roots::known_folder(&FOLDERID_LocalAppData)
            .map(|p| p.join(r"Microsoft\WindowsApps\winget.exe"))
            // Alias d'exécution : un point d'analyse que `metadata` ne sait pas suivre.
            .filter(|p| std::fs::symlink_metadata(p).is_ok())
    }

    pub(super) fn list() -> Result<Updates, PlatformError> {
        let Some(exe) = exe() else {
            return Ok(Updates {
                supported: false,
                list: vec![],
                unreadable: 0,
            });
        };
        let mut cmd = Command::new(exe);
        cmd.args([
            "upgrade",
            "--source",
            "winget",
            "--accept-source-agreements",
            "--disable-interactivity",
        ]);
        let out = capture(cmd, Duration::from_secs(120))
            .map_err(|e| PlatformError::Failed(format!("winget : {e}")))?;
        let (list, unreadable) = match (parse(&out.stdout), out.code.map(|c| c as u32)) {
            (Some(t), _) => t,
            // Aucune mise à jour, ou aucune application connue de winget.
            (None, Some(0 | 0x8A15_002B | 0x8A15_0014)) => (vec![], 0),
            (None, code) => {
                return Err(PlatformError::Failed(format!(
                    "winget n'a pas répondu (code {:#010x})",
                    code.unwrap_or_default()
                )))
            }
        };
        Ok(Updates {
            supported: true,
            list,
            unreadable,
        })
    }

    pub(super) fn run(verb: &str, id: &str) -> Result<Upgrade, PlatformError> {
        let exe = exe().ok_or(PlatformError::Unsupported)?;
        let mut cmd = Command::new(exe);
        cmd.args([
            verb,
            "--id",
            id,
            "--exact",
            "--source",
            "winget",
            "--silent",
            "--accept-package-agreements",
            "--accept-source-agreements",
            "--disable-interactivity",
        ]);
        capture(cmd, Duration::from_secs(1800))
            .map(|o| outcome(o.code))
            .map_err(|e| PlatformError::Failed(format!("winget : {e}")))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const FR: &str = "\r   - \r   \\ \r                                       \rNom                 ID                  Version Disponible\r\n------------------------------------------------------------\r\nMozilla Firefox     Mozilla.Firefox     130.0   131.0\r\n7-Zip 23.01 (x64)   7zip.7zip           23.01   24.08\r\n微信                Tencent.WeChat      3.9     4.0\r\nNom très long et t… Editeur.IdTronquéÀ… 1.0     2.0\r\n4 mises à niveau disponibles.\r\n";

    #[test]
    fn tableau_lu_par_colonnes() {
        let (l, unreadable) = parse(FR).unwrap();
        assert_eq!(l.len(), 3);
        assert_eq!(l[0].id, "Mozilla.Firefox");
        assert_eq!(l[1].name, "7-Zip 23.01 (x64)");
        assert_eq!(l[2].available, "4.0");
        assert_eq!(unreadable, 1);
    }

    #[test]
    fn avec_source_ou_sans_tableau() {
        let en = "Name Id    Version Available Source\n-----------------------------------\nApp  a.App 1       2         winget\n1 upgrades available.\n";
        assert_eq!(parse(en).unwrap().0[0].available, "2");
        assert_eq!(parse("No installed package found.\n"), None);
        assert_eq!(parse(""), None);
    }

    #[test]
    fn identifiants_et_codes() {
        assert!(valid_id("Notepad++.Notepad++"));
        for bad in ["", "--all", "a b", "a;b", "a…"] {
            assert!(!valid_id(bad), "{bad}");
            assert!(upgrade(bad).is_err());
        }
        assert!(outcome(Some(0)).ok);
        assert_eq!(outcome(Some(0x8A15_0101u32 as i32)).detail, "in_use");
        // Relevés sur un vrai PC : Microsoft Edge, Epic Online Services.
        assert_eq!(outcome(Some(0x8A15_008Eu32 as i32)).detail, "mismatch");
        assert_eq!(outcome(Some(0x8A15_0030u32 as i32)).detail, "old_version");
        assert!(!outcome(None).ok);
    }
}
