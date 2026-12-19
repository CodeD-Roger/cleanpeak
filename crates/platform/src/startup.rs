//! Programmes au démarrage : clés `Run` (HKCU, HKLM 64 bits,
//! HKLM 32 bits) et dossiers Démarrage (utilisateur et commun). L'état activé/désactivé vient
//! de `Explorer\StartupApproved`, seule clé modifiée (`set_enabled`) ; aucun raccourci n'est ouvert ni
//! suivi, aucune commande n'est exécutée.
//!
//! Décodage en fonctions pures, testées hors Windows.
// Hors Windows, la logique pure ne sert qu'aux tests.
#![cfg_attr(not(windows), allow(dead_code))]
use crate::apps::{RegVal, RegValues};
use crate::security::{as_list, parse_json};
use crate::types::{PlatformError, StartupEntry, StartupSource};
use crate::uninstall::{expand, split_command};
use serde_json::Value;

const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const APPROVED: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved";

/// État de la clé `StartupApproved` correspondant à une source.
#[derive(Debug, Clone, PartialEq)]
pub(crate) enum Approved {
    /// Clé illisible (erreur autre que « absente ») : état indéterminable.
    Unreadable,
    /// Clé lue (une clé absente compte comme vide). Noms en minuscules.
    Values(RegValues),
}

/// Décode une valeur `StartupApproved` : premier octet pair (0x02, 0x06) = activé, impair
/// (0x03, 0x07…) = désactivé. Entrée absente d'une clé lisible = activée (comportement du
/// Gestionnaire des tâches). Valeur non binaire ou vide = indéterminable.
pub(crate) fn approved_state(approved: &Approved, name: &str) -> Option<bool> {
    match approved {
        Approved::Unreadable => None,
        Approved::Values(v) => match v.get(&name.to_ascii_lowercase()) {
            None => Some(true),
            Some(RegVal::Binary(b)) => b.first().map(|first| first % 2 == 0),
            Some(_) => None,
        },
    }
}

fn source_key(source: StartupSource) -> &'static str {
    match source {
        StartupSource::RunUser => "run_user",
        StartupSource::RunMachine => "run_machine",
        StartupSource::RunMachine32 => "run_machine32",
        StartupSource::StartupFolderUser => "folder_user",
        StartupSource::StartupFolderCommon => "folder_common",
        StartupSource::Task => "task",
    }
}

/// Entrées d'une clé `Run` (noms d'origine, dans l'ordre du registre). La valeur par
/// défaut (nom vide) et les valeurs non textuelles sont ignorées.
pub(crate) fn run_entries(
    source: StartupSource,
    values: &[(String, RegVal)],
    approved: &Approved,
) -> Vec<StartupEntry> {
    values
        .iter()
        .filter_map(|(name, v)| match v {
            RegVal::Str(cmd) if !name.is_empty() => Some(StartupEntry {
                id: format!("{}:{}", source_key(source), name),
                name: name.clone(),
                command: cmd.trim().to_string(),
                source,
                enabled: approved_state(approved, name),
                broken: None,
            }),
            _ => None,
        })
        .collect()
}

/// Entrées d'un dossier Démarrage : `(nom de fichier, chemin affiché)`. `desktop.ini` est
/// ignoré (fichier de présentation de l'Explorateur).
pub(crate) fn folder_entries(
    source: StartupSource,
    files: &[(String, String)],
    approved: &Approved,
) -> Vec<StartupEntry> {
    files
        .iter()
        .filter(|(name, _)| !name.eq_ignore_ascii_case("desktop.ini"))
        .map(|(name, path)| StartupEntry {
            id: format!("{}:{}", source_key(source), name),
            name: name.clone(),
            command: path.clone(),
            source,
            enabled: approved_state(approved, name),
            broken: None,
        })
        .collect()
}

/// Le programme visé a-t-il disparu ? `probe` : `Some(false)` seulement si l'absence est certaine (un accès
/// refusé ou un disque débranché ne prouve rien). Variable inconnue, chemin réseau ou relatif : `None`.
pub(crate) fn missing(
    command: &str,
    env: &dyn Fn(&str) -> Option<String>,
    probe: &dyn Fn(&str) -> Option<bool>,
) -> Option<bool> {
    let cmd = expand(command, env);
    let (file, _) = split_command(&cmd, &|f| probe(f) == Some(true))?;
    missing_file(&file, probe)
}

fn missing_file(file: &str, probe: &dyn Fn(&str) -> Option<bool>) -> Option<bool> {
    let b = file.as_bytes();
    let local = b.len() > 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && b[2] == b'\\';
    if !local || file.contains(['%', '"', '/']) {
        return None;
    }
    probe(file).map(|there| !there)
}

/// Tâches planifiées hors de Microsoft, lancées au démarrage du PC ou à l'ouverture de session.
const Q_TASKS: &str = r"@(Get-ScheduledTask | Where-Object { $_.TaskPath -notlike '\Microsoft\*' -and ($_.Triggers | Where-Object { $_.CimClass.CimClassName -in 'MSFT_TaskLogonTrigger','MSFT_TaskBootTrigger' }) } | ForEach-Object { $a=$_.Actions | Where-Object { $_.Execute } | Select-Object -First 1; [pscustomobject]@{ Path=$_.TaskPath; Name=$_.TaskName; Enabled=$_.Settings.Enabled; Exec=$a.Execute; Args=$a.Arguments } }) | ConvertTo-Json -Compress";
/// Comparaison exacte : `-TaskName` accepterait des jokers.
const Q_TASK_SET: &str = "$t=Get-ScheduledTask | Where-Object { $_.TaskPath -ceq $env:CP_PATH -and $_.TaskName -ceq $env:CP_NAME }; if(-not $t){throw 'absente'}; if($env:CP_ON -eq '1'){ $t | Enable-ScheduledTask | Out-Null } else { $t | Disable-ScheduledTask | Out-Null }";

pub(crate) fn parse_tasks(
    out: &str,
    probe: &dyn Fn(&str) -> Option<bool>,
    env: &dyn Fn(&str) -> Option<String>,
) -> Result<Vec<StartupEntry>, String> {
    as_list(parse_json(out)?)
        .iter()
        .map(|v| {
            let text = |k: &str| v.get(k).and_then(Value::as_str).unwrap_or_default().trim();
            let (path, name, exec) = (text("Path"), text("Name"), text("Exec"));
            if path.is_empty() || name.is_empty() {
                return Err("tâche planifiée sans nom".to_string());
            }
            let file = expand(exec.trim_matches('"'), env);
            Ok(StartupEntry {
                id: format!("task:{path}{name}"),
                name: name.to_string(),
                command: format!("{exec} {}", text("Args")).trim().to_string(),
                source: StartupSource::Task,
                enabled: v.get("Enabled").and_then(Value::as_bool),
                broken: missing_file(&file, probe),
            })
        })
        .collect()
}

/// Éléments d'arrière-plan : tâches planifiées. Lus à part : plus lents, et leur échec ne doit pas cacher
/// les éléments d'ouverture.
pub fn background() -> Result<Vec<StartupEntry>, PlatformError> {
    #[cfg(windows)]
    {
        win::background()
    }
    #[cfg(not(windows))]
    {
        Err(PlatformError::Unsupported)
    }
}

pub fn list() -> Result<Vec<StartupEntry>, PlatformError> {
    #[cfg(windows)]
    {
        win::list()
    }
    #[cfg(not(windows))]
    {
        Err(PlatformError::Unsupported)
    }
}

/// Valeur `StartupApproved` écrite par le Gestionnaire des tâches : 12 octets, premier octet 2
/// (activé) ou 3 (désactivé) puis la date de désactivation (FILETIME).
pub(crate) fn approved_bytes(enabled: bool, now_filetime: u64) -> Vec<u8> {
    let mut b = vec![if enabled { 2 } else { 3 }, 0, 0, 0];
    b.extend_from_slice(&if enabled { 0 } else { now_filetime }.to_le_bytes());
    b
}

/// Active ou désactive un élément, comme le Gestionnaire des tâches : seul l'état change, ni la
/// commande ni le raccourci ne sont touchés, donc toujours réversible. `id` doit désigner un élément
/// présent maintenant. Renvoie l'élément relu après écriture.
pub fn set_enabled(id: &str, enabled: bool) -> Result<StartupEntry, PlatformError> {
    #[cfg(windows)]
    {
        win::set_enabled(id, enabled)
    }
    #[cfg(not(windows))]
    {
        let _ = (id, enabled);
        Err(PlatformError::Unsupported)
    }
}

#[cfg(windows)]
pub fn elevated(token: &str, enabled: bool) -> Result<(), PlatformError> {
    win::elevated(token, enabled)
}

#[cfg(windows)]
mod win {
    use super::*;
    use crate::apps::win::{convert, open_read, read_values};
    use std::path::PathBuf;
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_WOW64_32KEY, KEY_WOW64_64KEY};
    use winreg::HKEY;

    fn env(name: &str) -> Option<String> {
        std::env::var(name).ok()
    }

    fn probe(file: &str) -> Option<bool> {
        match std::fs::metadata(file) {
            Ok(_) => Some(true),
            // Le disque doit être là : une clé USB débranchée n'est pas une application disparue.
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                std::path::Path::new(file.get(..3)?)
                    .is_dir()
                    .then_some(false)
            }
            Err(_) => None,
        }
    }

    pub(super) fn background() -> Result<Vec<StartupEntry>, PlatformError> {
        crate::security::win::run_with(Q_TASKS, &[], std::time::Duration::from_secs(45))
            .and_then(|o| parse_tasks(&o, &probe, &env))
            .map_err(|e| PlatformError::Failed(format!("tâches planifiées illisibles : {e}")))
    }

    fn set_task(id: &str, enabled: bool) -> Result<StartupEntry, PlatformError> {
        let find = || {
            background()?
                .into_iter()
                .find(|e| e.id == id)
                .ok_or_else(|| {
                    PlatformError::Failed("cet élément n'existe plus : actualisez la liste".into())
                })
        };
        let entry = find()?;
        let path = id
            .strip_prefix("task:")
            .and_then(|p| p.strip_suffix(entry.name.as_str()))
            .ok_or_else(|| PlatformError::Failed("tâche inconnue".into()))?;
        let data = [
            ("CP_PATH", path),
            ("CP_NAME", entry.name.as_str()),
            ("CP_ON", if enabled { "1" } else { "0" }),
        ];
        crate::security::win::run_with(Q_TASK_SET, &data, std::time::Duration::from_secs(45))
            .map_err(|e| {
                PlatformError::Failed(format!(
                    "Windows a refusé la modification (cette tâche peut exiger les droits administrateur) : {e}"
                ))
            })?;
        let after = find()?;
        if after.enabled != Some(enabled) {
            return Err(PlatformError::Failed(
                "Windows n'a pas pris en compte la modification".into(),
            ));
        }
        Ok(after)
    }

    fn approved(root: HKEY, sub: &str) -> Approved {
        match open_read(root, &format!(r"{APPROVED}\{sub}"), KEY_WOW64_64KEY) {
            Ok(None) => Approved::Values(RegValues::new()),
            Ok(Some(k)) => read_values(&k).map_or(Approved::Unreadable, Approved::Values),
            Err(_) => Approved::Unreadable,
        }
    }

    fn run_values(root: HKEY, view: u32) -> Result<Vec<(String, RegVal)>, PlatformError> {
        let fail = |e: std::io::Error| {
            PlatformError::Failed(format!("lecture d'une clé Run impossible : {e}"))
        };
        let Some(key) = open_read(root, RUN, view).map_err(fail)? else {
            return Ok(Vec::new());
        };
        key.enum_values()
            .map(|item| item.map(|(n, v)| (n, convert(&v))).map_err(fail))
            .collect()
    }

    fn folder_files(dir: Option<PathBuf>) -> Result<Vec<(String, String)>, PlatformError> {
        let dir =
            dir.ok_or_else(|| PlatformError::Failed("dossier Démarrage introuvable".into()))?;
        let fail = |e: std::io::Error| {
            PlatformError::Failed(format!("lecture du dossier Démarrage impossible : {e}"))
        };
        let rd = match std::fs::read_dir(&dir) {
            Ok(rd) => rd,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(e) => return Err(fail(e)),
        };
        let mut out = Vec::new();
        for entry in rd {
            let entry = entry.map_err(fail)?;
            // `file_type` ne suit pas les liens : un lien symbolique ou une jonction n'est
            // pas listé, un raccourci .lnk l'est comme simple fichier, sans être ouvert.
            if !entry.file_type().map_err(fail)?.is_file() {
                continue;
            }
            out.push((
                entry.file_name().to_string_lossy().into_owned(),
                entry.path().to_string_lossy().into_owned(),
            ));
        }
        out.sort();
        Ok(out)
    }

    fn startup_dir(common: bool) -> Option<PathBuf> {
        use windows_sys::Win32::UI::Shell::{FOLDERID_CommonStartup, FOLDERID_Startup};
        let id = if common {
            &FOLDERID_CommonStartup
        } else {
            &FOLDERID_Startup
        };
        crate::roots::known_folder(id).or_else(|| {
            let (var, rel) = if common {
                (
                    "ProgramData",
                    r"Microsoft\Windows\Start Menu\Programs\StartUp",
                )
            } else {
                ("APPDATA", r"Microsoft\Windows\Start Menu\Programs\Startup")
            };
            std::env::var_os(var)
                .map(PathBuf::from)
                .filter(|p| p.is_absolute())
                .map(|p| p.join(rel))
        })
    }

    fn fingerprint(entry: &StartupEntry) -> String {
        use sha2::{Digest, Sha256};
        let bytes = Sha256::digest(format!(
            "{}\0{}\0{:?}",
            entry.id, entry.command, entry.enabled
        ));
        let mut token = String::with_capacity(64);
        use std::fmt::Write;
        for byte in bytes {
            write!(token, "{byte:02x}").expect("String");
        }
        token
    }

    // Le processus élevé ne lit ni HKCU, ni les cibles des raccourcis, ni PowerShell.
    fn machine() -> Result<Vec<StartupEntry>, PlatformError> {
        let mut out = vec![];
        for (src, view, sub) in [
            (StartupSource::RunMachine, KEY_WOW64_64KEY, "Run"),
            (StartupSource::RunMachine32, KEY_WOW64_32KEY, "Run32"),
        ] {
            out.extend(run_entries(
                src,
                &run_values(HKEY_LOCAL_MACHINE, view)?,
                &approved(HKEY_LOCAL_MACHINE, sub),
            ));
        }
        let dir =
            crate::roots::known_folder(&windows_sys::Win32::UI::Shell::FOLDERID_CommonStartup);
        out.extend(folder_entries(
            StartupSource::StartupFolderCommon,
            &folder_files(dir)?,
            &approved(HKEY_LOCAL_MACHINE, "StartupFolder"),
        ));
        Ok(out)
    }

    pub(super) fn elevated(token: &str, enabled: bool) -> Result<(), PlatformError> {
        use windows_sys::Win32::UI::{Shell::IsUserAnAdmin, WindowsAndMessaging::*};
        let fail = || PlatformError::Failed("entrée commune modifiée ou inconnue".into());
        if token.len() != 64 || unsafe { IsUserAnAdmin() } == 0 {
            return Err(fail());
        }
        let lookup = || {
            machine()?
                .into_iter()
                .find(|e| fingerprint(e) == token && e.enabled == Some(!enabled))
                .ok_or_else(fail)
        };
        let entry = lookup()?;
        if entry.name.chars().any(char::is_control) {
            return Err(fail());
        }
        let action = if enabled {
            "Activer / Enable"
        } else {
            "Désactiver / Disable"
        };
        let msg: Vec<_> = format!(
            "{action} · démarrage pour tous / startup for all users\n\n{} \n{}\0",
            entry.name, entry.command
        )
        .encode_utf16()
        .collect();
        if unsafe {
            MessageBoxW(
                std::ptr::null_mut(),
                msg.as_ptr(),
                windows_sys::w!("CleanPeak"),
                MB_YESNO | MB_DEFBUTTON2 | MB_ICONWARNING,
            )
        } != IDYES
        {
            return Err(PlatformError::Failed("opération annulée".into()));
        }
        write(&lookup()?, enabled)?;
        if !machine()?
            .iter()
            .any(|e| e.id == entry.id && e.command == entry.command && e.enabled == Some(enabled))
        {
            return Err(fail());
        }
        Ok(())
    }

    pub(super) fn set_enabled(id: &str, enabled: bool) -> Result<StartupEntry, PlatformError> {
        if id.starts_with("task:") {
            return set_task(id, enabled);
        }
        let failed = |m: String| PlatformError::Failed(m);
        let find = || -> Result<StartupEntry, PlatformError> {
            list()?
                .into_iter()
                .find(|e| e.id == id)
                .ok_or_else(|| failed("cet élément n'existe plus : actualisez la liste".into()))
        };
        let entry = find()?;
        if entry.enabled.is_none() {
            return Err(failed("état inconnu".into()));
        }
        if entry.enabled == Some(enabled) {
            return Ok(entry);
        }
        if matches!(
            entry.source,
            StartupSource::RunMachine
                | StartupSource::RunMachine32
                | StartupSource::StartupFolderCommon
        ) {
            crate::maintenance::win::helper(
                if enabled {
                    "--startup-on"
                } else {
                    "--startup-off"
                },
                fingerprint(&entry),
            )
            .map_err(|e| failed(format!("Démarrage (UAC) : {e}")))?;
        } else {
            write(&entry, enabled)?;
        }
        let after = find()?;
        if after.enabled != Some(enabled) || after.command != entry.command {
            return Err(failed("modification du démarrage non vérifiée".into()));
        }
        Ok(after)
    }

    fn write(entry: &StartupEntry, enabled: bool) -> Result<(), PlatformError> {
        use winreg::enums::{RegType, KEY_SET_VALUE};
        let failed = PlatformError::Failed;
        let (root, sub) = match entry.source {
            StartupSource::RunUser => (HKEY_CURRENT_USER, "Run"),
            StartupSource::RunMachine => (HKEY_LOCAL_MACHINE, "Run"),
            StartupSource::RunMachine32 => (HKEY_LOCAL_MACHINE, "Run32"),
            StartupSource::StartupFolderUser => (HKEY_CURRENT_USER, "StartupFolder"),
            StartupSource::StartupFolderCommon => (HKEY_LOCAL_MACHINE, "StartupFolder"),
            StartupSource::Task => return Err(failed("tâche inconnue".into())),
        };
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_err(|e| failed(format!("horloge système invalide : {e}")))?;
        let value = winreg::RegValue {
            vtype: RegType::REG_BINARY,
            bytes: approved_bytes(
                enabled,
                now.as_secs() * 10_000_000 + 116_444_736_000_000_000,
            )
            .into(),
        };
        winreg::RegKey::predef(root)
            .create_subkey_with_flags(
                format!(r"{APPROVED}\{sub}"),
                KEY_SET_VALUE | KEY_WOW64_64KEY,
            )
            .and_then(|(key, _)| key.set_raw_value(&entry.name, &value))
            .map_err(|e| {
                failed(if e.kind() == std::io::ErrorKind::PermissionDenied {
                    "élément installé pour tous les utilisateurs : il faut les droits administrateur, modifiez-le dans Windows".into()
                } else {
                    format!("modification du démarrage impossible : {e}")
                })
            })?;
        Ok(())
    }

    pub(super) fn list() -> Result<Vec<StartupEntry>, PlatformError> {
        let mut out = Vec::new();
        out.extend(run_entries(
            StartupSource::RunUser,
            &run_values(HKEY_CURRENT_USER, 0)?,
            &approved(HKEY_CURRENT_USER, "Run"),
        ));
        out.extend(run_entries(
            StartupSource::RunMachine,
            &run_values(HKEY_LOCAL_MACHINE, KEY_WOW64_64KEY)?,
            &approved(HKEY_LOCAL_MACHINE, "Run"),
        ));
        out.extend(run_entries(
            StartupSource::RunMachine32,
            &run_values(HKEY_LOCAL_MACHINE, KEY_WOW64_32KEY)?,
            &approved(HKEY_LOCAL_MACHINE, "Run32"),
        ));
        out.extend(folder_entries(
            StartupSource::StartupFolderUser,
            &folder_files(startup_dir(false))?,
            &approved(HKEY_CURRENT_USER, "StartupFolder"),
        ));
        out.extend(folder_entries(
            StartupSource::StartupFolderCommon,
            &folder_files(startup_dir(true))?,
            &approved(HKEY_LOCAL_MACHINE, "StartupFolder"),
        ));
        for e in &mut out {
            e.broken = match e.source {
                StartupSource::StartupFolderUser | StartupSource::StartupFolderCommon => None,
                _ => missing(&e.command, &env, &probe),
            };
        }
        // La cible d'un raccourci demande PowerShell : seulement s'il y en a un. Illisible : inconnu.
        let lnk = |e: &StartupEntry| e.command.to_ascii_lowercase().ends_with(".lnk");
        if out.iter().any(lnk) {
            if let Ok(all) = crate::shortcuts::list() {
                for e in out.iter_mut().filter(|e| lnk(e)) {
                    e.broken = all
                        .iter()
                        .find(|s| s.path.as_os_str().eq_ignore_ascii_case(e.command.as_str()))
                        .and_then(|s| missing_file(s.target.to_str()?, &probe));
                }
            }
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn approved(items: &[(&str, RegVal)]) -> Approved {
        Approved::Values(
            items
                .iter()
                .map(|(k, v)| (k.to_ascii_lowercase(), v.clone()))
                .collect(),
        )
    }

    fn bin(first: u8) -> RegVal {
        RegVal::Binary(vec![first, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    }

    #[test]
    fn decodage_startup_approved() {
        let a = approved(&[
            ("OneDrive", bin(0x02)),
            ("Teams", bin(0x03)),
            ("Steam", bin(0x06)),
            ("Discord", bin(0x07)),
            ("Vide", RegVal::Binary(vec![])),
            ("Texte", RegVal::Str("02".into())),
        ]);
        assert_eq!(approved_state(&a, "onedrive"), Some(true));
        assert_eq!(approved_state(&a, "Teams"), Some(false));
        assert_eq!(approved_state(&a, "Steam"), Some(true));
        assert_eq!(approved_state(&a, "Discord"), Some(false));
        assert_eq!(approved_state(&a, "Vide"), None);
        assert_eq!(approved_state(&a, "Texte"), None);
        assert_eq!(approved_state(&a, "Absent"), Some(true));
        assert_eq!(approved_state(&Approved::Unreadable, "OneDrive"), None);
    }

    #[test]
    fn valeur_ecrite_relue_a_l_identique() {
        for on in [true, false] {
            let b = approved_bytes(on, 133_000_000_000_000_000);
            assert_eq!(b.len(), 12);
            let a = approved(&[("X", RegVal::Binary(b))]);
            assert_eq!(approved_state(&a, "x"), Some(on));
        }
    }

    /// Écrit dans le vrai registre : machine jetable de CI seulement.
    #[cfg(windows)]
    #[test]
    fn bascule_reelle_dans_le_registre() {
        if std::env::var_os("CI").is_none() {
            return;
        }
        use winreg::{enums::HKEY_CURRENT_USER, RegKey};
        let name = format!("CleanPeakTest{}", std::process::id());
        let (run, _) = RegKey::predef(HKEY_CURRENT_USER)
            .create_subkey(RUN)
            .unwrap();
        run.set_value(&name, &"rien.exe").unwrap();
        let id = format!("run_user:{name}");
        assert_eq!(set_enabled(&id, false).unwrap().enabled, Some(false));
        assert_eq!(set_enabled(&id, true).unwrap().enabled, Some(true));
        // La commande n'a pas bougé ; un élément disparu est refusé.
        assert_eq!(run.get_value::<String, _>(&name).unwrap(), "rien.exe");
        run.delete_value(&name).unwrap();
        assert!(set_enabled(&id, false).is_err());
        RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey_with_flags(format!(r"{APPROVED}\Run"), winreg::enums::KEY_SET_VALUE)
            .and_then(|k| k.delete_value(&name))
            .unwrap();
    }

    #[test]
    fn programme_disparu_seulement_si_certain() {
        let env = |n: &str| (n == "ProgramFiles").then(|| r"C:\Program Files".to_string());
        let probe = |f: &str| match f {
            r"C:\Program Files\A B\a.exe" => Some(true),
            r"C:\interdit\x.exe" | r"E:\usb\x.exe" => None,
            _ => Some(false),
        };
        let m = |c: &str| missing(c, &env, &probe);
        assert_eq!(m(r#""C:\Program Files\A B\a.exe" --min"#), Some(false));
        assert_eq!(m(r"C:\Program Files\A B\a.exe --min"), Some(false));
        assert_eq!(m(r"%ProgramFiles%\A B\a.exe"), Some(false));
        assert_eq!(m(r#""C:\parti\x.exe" /s"#), Some(true));
        for unsure in [
            r"C:\interdit\x.exe",
            r"E:\usb\x.exe",
            r"%INCONNUE%\x.exe",
            r"\\serveur\p\x.exe",
            "teams.exe --quiet",
            "",
        ] {
            assert_eq!(m(unsure), None, "{unsure}");
        }
    }

    #[test]
    fn taches_planifiees() {
        let probe = |f: &str| Some(f == r"C:\a\a.exe");
        let none = |_: &str| None;
        let l = parse_tasks(
            r#"[{"Path":"\\","Name":"A","Enabled":true,"Exec":"\"C:\\a\\a.exe\"","Args":"/x"},{"Path":"\\Z\\","Name":"B","Enabled":false,"Exec":"C:\\b.exe","Args":null},{"Path":"\\","Name":"C","Enabled":null,"Exec":null,"Args":null}]"#,
            &probe,
            &none,
        )
        .unwrap();
        assert_eq!(l[0].id, r"task:\A");
        assert_eq!(l[0].command, r#""C:\a\a.exe" /x"#);
        assert_eq!((l[0].enabled, l[0].broken), (Some(true), Some(false)));
        assert_eq!(l[1].id, r"task:\Z\B");
        assert_eq!((l[1].enabled, l[1].broken), (Some(false), Some(true)));
        assert_eq!((l[2].enabled, l[2].broken), (None, None));
        assert!(parse_tasks("", &probe, &none).unwrap().is_empty());
        assert!(parse_tasks(r#"{"Path":"\\"}"#, &probe, &none).is_err());
    }

    /// Crée, bascule puis retire une vraie tâche : machine jetable de CI seulement.
    #[cfg(windows)]
    #[test]
    fn bascule_reelle_d_une_tache() {
        if std::env::var_os("CI").is_none() {
            return;
        }
        let name = format!("CleanPeakTest{}", std::process::id());
        let sch = |args: &[&str]| {
            assert!(std::process::Command::new("schtasks")
                .args(args)
                .status()
                .unwrap()
                .success())
        };
        sch(&[
            "/Create",
            "/F",
            "/TN",
            &name,
            "/SC",
            "ONLOGON",
            "/TR",
            r"C:\parti\x.exe",
        ]);
        let id = format!(r"task:\{name}");
        let e = background()
            .unwrap()
            .into_iter()
            .find(|e| e.id == id)
            .unwrap();
        assert_eq!((e.enabled, e.broken), (Some(true), Some(true)));
        assert_eq!(set_enabled(&id, false).unwrap().enabled, Some(false));
        assert_eq!(set_enabled(&id, true).unwrap().enabled, Some(true));
        sch(&["/Delete", "/F", "/TN", &name]);
        assert!(set_enabled(&id, false).is_err());
    }

    #[test]
    fn cle_run() {
        let values = vec![
            (String::new(), RegVal::Str("défaut".into())),
            (
                "SecurityHealth".to_string(),
                RegVal::Str(r"%windir%\system32\SecurityHealthSystray.exe".into()),
            ),
            ("Binaire".to_string(), RegVal::Binary(vec![1])),
            (
                "Teams".to_string(),
                RegVal::Str(" teams.exe --quiet ".into()),
            ),
        ];
        let e = run_entries(
            StartupSource::RunMachine,
            &values,
            &approved(&[("Teams", bin(3))]),
        );
        assert_eq!(e.len(), 2);
        assert_eq!(e[0].id, "run_machine:SecurityHealth");
        assert_eq!(e[0].enabled, Some(true));
        assert_eq!(e[1].command, "teams.exe --quiet");
        assert_eq!(e[1].enabled, Some(false));
    }

    #[test]
    fn dossier_demarrage() {
        let files = vec![
            ("desktop.ini".to_string(), r"C:\S\desktop.ini".to_string()),
            ("Outil.lnk".to_string(), r"C:\S\Outil.lnk".to_string()),
        ];
        let e = folder_entries(
            StartupSource::StartupFolderUser,
            &files,
            &Approved::Unreadable,
        );
        assert_eq!(e.len(), 1);
        assert_eq!(e[0].id, "folder_user:Outil.lnk");
        assert_eq!(e[0].enabled, None);
    }

    #[cfg(not(windows))]
    #[test]
    fn non_pris_en_charge() {
        assert_eq!(list(), Err(PlatformError::Unsupported));
    }
}
