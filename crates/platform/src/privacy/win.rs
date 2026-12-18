use super::{rules::*, AppPermission, BrowserStatus, PlatformError};
use crate::apps::win::open_read;
use std::os::windows::fs::MetadataExt;
use std::time::{Duration, Instant};
use windows::Management::Deployment::PackageManager;
use windows::Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED};
use windows_sys::Win32::{
    Foundation::HWND,
    Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT,
    UI::{
        Shell::{FOLDERID_Recent, SHAddToRecentDocs, SHARD_PATHW},
        WindowsAndMessaging::*,
    },
};
use winreg::{
    enums::{HKEY_CURRENT_USER, KEY_WOW64_64KEY},
    RegKey,
};

pub fn open(device: &str) -> Result<(), PlatformError> {
    let uri = panel(device)?;
    crate::panels::spawn_explorer(|cmd| {
        cmd.arg(uri);
    })
}

struct Apartment;
impl Drop for Apartment {
    fn drop(&mut self) {
        // SAFETY: un seul appel par initialisation réussie sur ce fil.
        unsafe { RoUninitialize() }
    }
}

fn display_name(manager: &PackageManager, family: &str) -> Option<String> {
    // SID vide = utilisateur courant. Le paquet peut avoir été désinstallé.
    let packages = manager
        .FindPackagesByUserSecurityIdPackageFamilyName(
            &windows::core::HSTRING::new(),
            &family.into(),
        )
        .ok()?;
    packages.into_iter().find_map(|p| {
        p.DisplayName()
            .ok()
            .map(|n| n.to_string())
            .filter(|n| !n.is_empty())
    })
}

fn read_entries(manager: Option<&PackageManager>) -> std::io::Result<Vec<AppPermission>> {
    const STORE: &str =
        r"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore";
    let mut entries = Vec::new();
    for (device, branch) in DEVICES {
        let path = format!(r"{STORE}\{branch}");
        let Some(root) = open_read(HKEY_CURRENT_USER, &path, KEY_WOW64_64KEY)? else {
            continue;
        };
        let mut add = |key: RegKey, name: String, desktop: bool| {
            let display = if desktop {
                None
            } else {
                manager.and_then(|m| display_name(m, &name))
            };
            entries.push(permission(
                device,
                &name,
                desktop,
                display,
                key.get_value::<String, _>("Value").ok().as_deref(),
                key.get_value("LastUsedTimeStart").ok(),
                key.get_value("LastUsedTimeStop").ok(),
            ));
        };
        for name in root.enum_keys() {
            let name = name?;
            let key = root.open_subkey(&name)?;
            if name.eq_ignore_ascii_case("NonPackaged") {
                for child in key.enum_keys() {
                    let child = child?;
                    add(key.open_subkey(&child)?, child, true);
                }
            } else {
                add(key, name, false);
            }
        }
    }
    Ok(entries)
}

pub fn permissions() -> Result<Vec<AppPermission>, PlatformError> {
    // SAFETY: le garde équilibre RoInitialize après destruction des objets WinRT.
    let apartment = unsafe { RoInitialize(RO_INIT_MULTITHREADED) }
        .ok()
        .map(|_| Apartment);
    let manager = apartment.as_ref().and_then(|_| PackageManager::new().ok());
    read_entries(manager.as_ref())
        .map_err(|e| PlatformError::Failed(format!("lecture des autorisations impossible : {e}")))
}

pub fn recent_count() -> Result<usize, PlatformError> {
    let dir = crate::roots::known_folder(&FOLDERID_Recent)
        .ok_or_else(|| PlatformError::Failed("dossier Récent introuvable".into()))?;
    let fail = |e| PlatformError::Failed(format!("lecture des éléments récents impossible : {e}"));
    // Refuser aussi les jonctions sur les composants du dossier connu.
    if !matches!(dir.components().next(), Some(std::path::Component::Prefix(p)) if matches!(p.kind(), std::path::Prefix::Disk(_)))
    {
        return Err(PlatformError::Failed("dossier Récent non local".into()));
    }
    for parent in dir.ancestors().collect::<Vec<_>>().into_iter().rev() {
        let meta = parent.symlink_metadata().map_err(fail)?;
        if !meta.is_dir() || meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
            return Err(PlatformError::Failed("dossier Récent redirigé".into()));
        }
    }
    count_links(&dir).map_err(fail)
}

pub fn clear_recent() -> Result<usize, PlatformError> {
    recent_count()?;
    // SAFETY: NULL demande au Shell d'effacer tout l'historique d'usage.
    // L'API ne renvoie pas de statut, seul le décompte relu est communiqué.
    unsafe { SHAddToRecentDocs(SHARD_PATHW as u32, std::ptr::null()) };
    recent_count()
}

fn processes(browsers: &[Browser]) -> Result<Vec<(&'static str, u32)>, PlatformError> {
    use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};
    let failed = || PlatformError::Failed("lecture de la session des processus impossible".into());
    let mut sys = System::new().map_err(|_| failed())?;
    sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
    let session = sys
        .process(Pid::from_u32(std::process::id()))
        .and_then(|p| p.session_id())
        .ok_or_else(failed)?;
    let mut found = Vec::new();
    for process in sys.processes().values() {
        if let Some(id) = matching_process(browsers, process.name(), session.as_u32(), || {
            process.session_id().map(|pid| pid.as_u32())
        })? {
            found.push((id, process.pid().as_u32()));
        }
    }
    Ok(found)
}

pub fn open_apps(names: &[String]) -> Result<Vec<&'static str>, PlatformError> {
    let selected = selection(names)?;
    let found = processes(&selected)?;
    Ok(selected
        .into_iter()
        .map(|b| b.0)
        .filter(|id| found.iter().any(|p| p.0 == *id))
        .collect())
}

struct Targets {
    pids: Vec<u32>,
    exe: &'static str,
}

// Le PID de l'instantané a pu être recyclé. Vérifier de nouveau l'image
// puis le propriétaire de la fenêtre juste avant le message asynchrone.
unsafe extern "system" fn request_close(hwnd: HWND, data: isize) -> i32 {
    use windows_sys::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    // SAFETY: EnumWindows est synchrone, data désigne le contexte vivant de close_app.
    let targets = unsafe { &*(data as *const Targets) };
    let mut pid = 0;
    unsafe {
        GetWindowThreadProcessId(hwnd, &mut pid);
        if !targets.pids.contains(&pid)
            || !main_window(
                IsWindowVisible(hwnd) != 0,
                !GetWindow(hwnd, GW_OWNER).is_null(),
                GetWindowLongW(hwnd, GWL_EXSTYLE) as u32 & WS_EX_TOOLWINDOW != 0,
            )
        {
            return 1;
        }
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if !handle.is_null() {
            let mut path = [0u16; 32768];
            let mut len = path.len() as u32;
            if QueryFullProcessImageNameW(handle, 0, path.as_mut_ptr(), &mut len) != 0 {
                let mut current = 0;
                let image = String::from_utf16_lossy(&path[..len as usize]);
                if image
                    .rsplit('\\')
                    .next()
                    .is_some_and(|s| s.eq_ignore_ascii_case(targets.exe))
                    && GetWindowThreadProcessId(hwnd, &mut current) != 0
                    && current == pid
                {
                    PostMessageW(hwnd, WM_CLOSE, 0, 0);
                }
            }
            windows_sys::Win32::Foundation::CloseHandle(handle);
        }
    }
    1
}

pub fn close_app(id: &str) -> Result<BrowserStatus, PlatformError> {
    let target = browser(id)?;
    let targets = Targets {
        pids: processes(&[target])?.into_iter().map(|p| p.1).collect(),
        exe: target.1,
    };
    if !targets.pids.is_empty() {
        // SAFETY: référence valide jusqu'au retour de l'énumération.
        if unsafe { EnumWindows(Some(request_close), std::ptr::from_ref(&targets) as isize) } == 0 {
            return Err(PlatformError::Failed(
                "énumération des fenêtres impossible".into(),
            ));
        }
    }
    let deadline = Instant::now() + Duration::from_secs(10);
    loop {
        // Un processus peut quitter entre l'instantané et la lecture de sa session.
        // Réessayer pendant l'attente, sans traduire une erreur en « fermé ».
        let snapshot = processes(&[target]);
        let wait = !targets.pids.is_empty() && Instant::now() < deadline;
        if let Some(status) = close_result(target.0, snapshot.map(|p| !p.is_empty()), wait)? {
            return Ok(status);
        }
        std::thread::sleep(Duration::from_millis(250));
    }
}
