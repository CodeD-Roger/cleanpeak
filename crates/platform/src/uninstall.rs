//! Désinstallation d'une application par SON désinstalleur, celui que Windows lancerait depuis
//! Paramètres : la commande vient de la clé `Uninstall` relue au moment du clic, jamais de
//! l'interface (qui ne fournit qu'un identifiant). Seul un `.exe` local existant est lancé,
//! directement (pas d'interpréteur de commandes) ; l'élévation est demandée par Windows.
#![cfg_attr(not(windows), allow(dead_code))]
use crate::apps::{get_str, get_u64, RegValues};
use crate::types::PlatformError;

#[derive(Debug, PartialEq)]
pub(crate) struct Launch {
    pub file: String,
    pub params: String,
}

/// Ce que l'analyse de la commande doit savoir du système (remplacé dans les tests).
pub(crate) struct Sys<'a> {
    pub exists: &'a dyn Fn(&str) -> bool,
    pub env: &'a dyn Fn(&str) -> Option<String>,
    pub system32: String,
}

/// Code produit MSI `{8-4-4-4-12}`.
fn product_code(s: &str) -> Option<&str> {
    let start = s.find('{')?;
    let g = s.get(start..start + 38)?;
    let ok = g.bytes().enumerate().all(|(i, b)| match i {
        0 => b == b'{',
        37 => b == b'}',
        9 | 14 | 19 | 24 => b == b'-',
        _ => b.is_ascii_hexdigit(),
    });
    ok.then_some(g)
}

/// Remplace `%VARIABLE%` ; une variable inconnue reste telle quelle (le fichier n'existera pas).
pub(crate) fn expand(s: &str, env: &dyn Fn(&str) -> Option<String>) -> String {
    let mut out = String::new();
    let mut rest = s;
    while let Some(a) = rest.find('%') {
        let Some(len) = rest[a + 1..].find('%') else {
            break;
        };
        let name = &rest[a + 1..a + 1 + len];
        out.push_str(&rest[..a]);
        match env(name) {
            Some(v) if !name.is_empty() => out.push_str(&v),
            _ => out.push_str(&rest[a..a + len + 2]),
        }
        rest = &rest[a + len + 2..];
    }
    out + rest
}

/// Sépare exécutable et paramètres. Sans guillemets, un chemin avec espaces est ambigu : on retient
/// le plus court préfixe en `.exe` qui existe, comme Windows.
pub(crate) fn split_command(cmd: &str, exists: &dyn Fn(&str) -> bool) -> Option<(String, String)> {
    let cmd = cmd.trim();
    if let Some(rest) = cmd.strip_prefix('"') {
        let (file, params) = rest.split_once('"')?;
        return Some((file.trim().into(), params.trim().into()));
    }
    let ends = cmd
        .char_indices()
        .filter(|(_, c)| c.is_whitespace())
        .map(|(i, _)| i)
        .chain([cmd.len()]);
    let mut bare = None;
    for end in ends {
        let file = &cmd[..end];
        if !file.to_ascii_lowercase().ends_with(".exe") {
            continue;
        }
        let parts = (file.to_string(), cmd[end..].trim().to_string());
        if exists(file) {
            return Some(parts);
        }
        bare.get_or_insert(parts);
    }
    bare
}

pub(crate) fn plan(subkey: &str, values: &RegValues, sys: &Sys) -> Result<Launch, String> {
    if get_u64(values, "NoRemove") == Some(1) {
        return Err("l'éditeur ne permet pas de désinstaller cette application".into());
    }
    let raw = get_str(values, "UninstallString").unwrap_or_default();
    let cmd = expand(raw, sys.env);
    let parsed = split_command(&cmd, sys.exists);
    let exe_name = |f: &str| f.rsplit(['\\', '/']).next().unwrap_or(f).to_lowercase();
    let is_msi = get_u64(values, "WindowsInstaller") == Some(1)
        || parsed
            .as_ref()
            .is_some_and(|(f, _)| matches!(exe_name(f).as_str(), "msiexec.exe" | "msiexec"))
        || cmd.to_lowercase().starts_with("msiexec ");
    if is_msi {
        // La commande déclarée est souvent `/I{…}` (modifier) : on demande bien la désinstallation.
        let code = product_code(subkey)
            .or_else(|| product_code(&cmd))
            .ok_or("code produit MSI introuvable")?;
        return Ok(Launch {
            file: format!(r"{}\msiexec.exe", sys.system32),
            params: format!("/x{code}"),
        });
    }
    let (mut file, params) = parsed.ok_or("aucun désinstalleur déclaré par cette application")?;
    if file.eq_ignore_ascii_case("rundll32.exe") {
        file = format!(r"{}\rundll32.exe", sys.system32);
    }
    let b = file.as_bytes();
    let local = b.len() > 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && b[2] == b'\\';
    if !local || !file.to_ascii_lowercase().ends_with(".exe") || file.chars().any(char::is_control)
    {
        return Err("désinstalleur refusé : ce n'est pas un programme local".into());
    }
    if !(sys.exists)(&file) {
        return Err("le désinstalleur déclaré n'existe plus sur le disque".into());
    }
    Ok(Launch { file, params })
}

/// Lance le désinstalleur et attend la fin. `Ok(true)` : l'application n'est plus déclarée à Windows.
/// `Ok(false)` : désinstalleur terminé (ou annulé), application toujours déclarée.
pub fn run(id: &str) -> Result<bool, PlatformError> {
    if let Some(package) = id.strip_prefix("store:") {
        return crate::store::remove(package);
    }
    #[cfg(windows)]
    {
        win::run(id)
    }
    #[cfg(not(windows))]
    {
        let _ = id;
        Err(PlatformError::Unsupported)
    }
}

#[cfg(windows)]
pub(crate) mod win {
    use super::*;
    use crate::apps::win::{locate, open_read, read_values};
    use std::time::{Duration, Instant};
    use windows_sys::Win32::Foundation::{
        CloseHandle, GetLastError, ERROR_CANCELLED, WAIT_TIMEOUT,
    };
    use windows_sys::Win32::System::Com::{
        CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED,
    };
    use windows_sys::Win32::System::Threading::WaitForSingleObject;
    use windows_sys::Win32::UI::Shell::{
        ShellExecuteExW, SEE_MASK_FLAG_NO_UI, SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS,
        SHELLEXECUTEINFOW,
    };

    /// Beaucoup de désinstalleurs se copient dans un dossier temporaire et rendent la main tout de
    /// suite : délai laissé à la copie pour retirer l'application du registre.
    const GRACE: Duration = Duration::from_secs(90);
    const MAX: Duration = Duration::from_secs(3600);

    fn failed(m: impl Into<String>) -> PlatformError {
        PlatformError::Failed(m.into())
    }

    pub(crate) fn plan_for(subkey: &str, values: &RegValues) -> Result<Launch, String> {
        let root = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into());
        plan(
            subkey,
            values,
            &Sys {
                exists: &|p| std::path::Path::new(p).is_file(),
                env: &|n| std::env::var(n).ok(),
                system32: format!(r"{root}\System32"),
            },
        )
    }

    pub(super) fn run(id: &str) -> Result<bool, PlatformError> {
        let (root, path, view, subkey) =
            locate(id).ok_or_else(|| failed("application inconnue"))?;
        let read = || {
            open_read(root, &path, view)
                .map_err(|e| failed(format!("lecture du registre impossible : {e}")))
        };
        let key = read()?.ok_or_else(|| failed("application déjà désinstallée : actualisez"))?;
        let values = read_values(&key)
            .map_err(|e| failed(format!("lecture du registre impossible : {e}")))?;
        drop(key);
        let launch = plan_for(subkey, &values).map_err(failed)?;

        let start = Instant::now();
        let process = shell_execute(&launch)?;
        let mut ended: Option<Instant> = None;
        loop {
            if read()?.is_none() {
                return Ok(true);
            }
            if ended.is_none() && process.as_ref().is_none_or(|p| p.ended()) {
                ended = Some(Instant::now());
            }
            if ended.is_some_and(|t| t.elapsed() > GRACE) || start.elapsed() > MAX {
                return Ok(false);
            }
            std::thread::sleep(Duration::from_millis(500));
        }
    }

    struct Process(windows_sys::Win32::Foundation::HANDLE);
    impl Process {
        fn ended(&self) -> bool {
            // SAFETY: handle valide, détenu par cette structure.
            unsafe { WaitForSingleObject(self.0, 0) != WAIT_TIMEOUT }
        }
    }
    impl Drop for Process {
        fn drop(&mut self) {
            // SAFETY: handle valide, fermé une seule fois.
            unsafe { CloseHandle(self.0) };
        }
    }

    fn shell_execute(l: &Launch) -> Result<Option<Process>, PlatformError> {
        let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
        let (file, params) = (wide(&l.file), wide(&l.params));
        let dir = l
            .file
            .rsplit_once('\\')
            .map(|(d, _)| wide(&format!(r"{d}\")));
        // SAFETY: structure initialisée à zéro puis remplie ; les tampons vivent jusqu'à la fin de
        // l'appel (NOASYNC) ; COM est initialisé et libéré sur ce fil.
        unsafe {
            let com = CoInitializeEx(std::ptr::null(), COINIT_APARTMENTTHREADED as u32);
            let mut i: SHELLEXECUTEINFOW = std::mem::zeroed();
            i.cbSize = std::mem::size_of::<SHELLEXECUTEINFOW>() as u32;
            i.fMask = SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI;
            i.lpFile = file.as_ptr();
            i.lpParameters = params.as_ptr();
            i.lpDirectory = dir.as_ref().map_or(std::ptr::null(), |d| d.as_ptr());
            i.nShow = 1; // SW_SHOWNORMAL
            let ok = ShellExecuteExW(&mut i) != 0;
            let code = GetLastError();
            if com >= 0 {
                CoUninitialize();
            }
            if !ok {
                return Err(failed(if code == ERROR_CANCELLED {
                    "désinstallation annulée : autorisation administrateur refusée".into()
                } else {
                    format!("lancement du désinstalleur impossible (erreur Windows {code})")
                }));
            }
            Ok((!i.hProcess.is_null()).then(|| Process(i.hProcess)))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::apps::RegVal;

    const GUID: &str = "{AC76BA86-1036-1033-7760-BC15014EA700}";

    fn check(subkey: &str, cmd: &str, extra: &[(&str, u32)]) -> Result<Launch, String> {
        let mut v: RegValues = extra
            .iter()
            .map(|(k, d)| (k.to_lowercase(), RegVal::Dword(*d)))
            .collect();
        v.insert("uninstallstring".into(), RegVal::Str(cmd.into()));
        plan(
            subkey,
            &v,
            &Sys {
                exists: &|p| {
                    [
                        r"C:\Program Files\App X\unins000.exe",
                        r"C:\Windows\System32\rundll32.exe",
                    ]
                    .contains(&p)
                },
                env: &|n| (n == "ProgramFiles").then(|| r"C:\Program Files".to_string()),
                system32: r"C:\Windows\System32".into(),
            },
        )
    }

    #[test]
    fn commandes_reconnues() {
        let exe = r"C:\Program Files\App X\unins000.exe";
        for cmd in [
            r#""C:\Program Files\App X\unins000.exe" /LOG"#,
            r"C:\Program Files\App X\unins000.exe /LOG",
            r#""%ProgramFiles%\App X\unins000.exe" /LOG"#,
        ] {
            let l = check("x", cmd, &[]).unwrap();
            assert_eq!((l.file.as_str(), l.params.as_str()), (exe, "/LOG"), "{cmd}");
        }
        let l = check("x", "rundll32.exe dfshim.dll,ShArpMaintain a", &[]).unwrap();
        assert_eq!(l.file, r"C:\Windows\System32\rundll32.exe");
    }

    #[test]
    fn msi_toujours_desinstalle_jamais_modifie() {
        for (key, cmd, extra) in [
            (GUID, "", &[("WindowsInstaller", 1)][..]),
            ("App", &format!("MsiExec.exe /I{GUID}")[..], &[]),
            ("App", &format!("msiexec /i {GUID}")[..], &[]),
        ] {
            let l = check(key, cmd, extra).unwrap();
            assert_eq!(l.file, r"C:\Windows\System32\msiexec.exe");
            assert_eq!(l.params, format!("/x{GUID}"));
        }
        assert!(check("App", "MsiExec.exe /I{faux}", &[]).is_err());
    }

    #[test]
    fn commandes_refusees() {
        for cmd in [
            "",
            r"\\serveur\p\unins.exe",
            r"unins.exe",
            r"C:\absent\unins.exe",
            r"cmd /c del C:\x",
            r#""C:\Program Files\App X\script.bat""#,
            r#""guillemet non fermé.exe"#,
        ] {
            assert!(check("x", cmd, &[]).is_err(), "{cmd}");
        }
        let ok = r#""C:\Program Files\App X\unins000.exe""#;
        assert!(check("x", ok, &[("NoRemove", 1)]).is_err());
    }
}
