//! Monitoring : CPU, mémoire, disques, batterie. Multiplateforme (via `sysinfo`), sauf la
//! batterie, lue uniquement sous Windows (`GetSystemPowerStatus`).
//!
//! Règle : une valeur qu'on n'a pas pu mesurer est `None`, jamais un zéro inventé.

use crate::types::{BatteryInfo, DiskInfo, SystemSnapshot};
use cleanpeak_core::model::now_secs;
use std::path::Path;
use std::time::Instant;
use sysinfo::{CpuRefreshKind, Disks, MemoryRefreshKind, System, MINIMUM_CPU_UPDATE_INTERVAL};

/// Un de ces exécutables est-il ouvert ? Vrai aussi si la liste des processus est illisible ou
/// vide (impossible : le nôtre y figure) : dans le doute, on ne touche à rien.
pub fn any_process_running(names: &[&str]) -> bool {
    use sysinfo::{ProcessRefreshKind, ProcessesToUpdate};
    let Ok(mut sys) = System::new() else {
        return true;
    };
    sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
    sys.processes().is_empty()
        || sys
            .processes()
            .values()
            .any(|p| names.iter().any(|n| p.name().eq_ignore_ascii_case(n)))
}

/// Échantillonneur conservé entre deux appels (le CPU se mesure sur un intervalle).
pub struct Sampler {
    /// `None` si `sysinfo` n'a pas pu s'initialiser sur ce système.
    sys: Option<System>,
    /// Instant du dernier rafraîchissement CPU (départ de l'intervalle de mesure).
    last_cpu_refresh: Option<Instant>,
    /// Dernière mesure valide, renvoyée si l'appel suivant arrive avant l'intervalle minimal.
    last_cpu_percent: Option<f32>,
}

impl Sampler {
    pub fn new() -> Self {
        Sampler {
            sys: System::new().ok(),
            last_cpu_refresh: None,
            last_cpu_percent: None,
        }
    }

    pub fn sample(&mut self) -> SystemSnapshot {
        let mut cpu_brand = None;
        let mut cpu_percent = None;
        let mut memory_total = None;
        let mut memory_used = None;

        if let Some(sys) = self.sys.as_mut() {
            match self.last_cpu_refresh {
                None => {
                    // Premier échantillon : on pose le point de départ, pas de mesure.
                    sys.refresh_cpu_list(CpuRefreshKind::nothing().with_usage());
                    sys.refresh_cpu_usage();
                    self.last_cpu_refresh = Some(Instant::now());
                }
                Some(t) if t.elapsed() >= MINIMUM_CPU_UPDATE_INTERVAL => {
                    sys.refresh_cpu_usage();
                    self.last_cpu_refresh = Some(Instant::now());
                    let v = sys.global_cpu_usage();
                    self.last_cpu_percent = v.is_finite().then_some(v.clamp(0.0, 100.0));
                }
                Some(_) => {} // intervalle trop court : on garde la dernière mesure valide
            }
            cpu_percent = self.last_cpu_percent;
            cpu_brand = sys
                .cpus()
                .first()
                .map(|c| c.brand().trim().to_string())
                .filter(|b| !b.is_empty());

            sys.refresh_memory_specifics(MemoryRefreshKind::nothing().with_ram());
            let total = sys.total_memory();
            if total > 0 {
                memory_total = Some(total);
                memory_used = Some(sys.used_memory());
            }
        }

        SystemSnapshot {
            os_name: System::long_os_version()
                .or_else(|_| System::name())
                .ok()
                .filter(|s| !s.is_empty()),
            os_version: System::os_version().ok().filter(|s| !s.is_empty()),
            cpu_brand,
            cpu_cores: System::physical_core_count()
                .ok()
                .and_then(|n| u32::try_from(n).ok())
                .filter(|n| *n > 0),
            cpu_percent,
            memory_total,
            memory_used,
            disks: disks(),
            battery: battery(),
            uptime_secs: System::uptime().ok().filter(|u| *u > 0),
            sampled_at: now_secs(),
        }
    }
}

impl Default for Sampler {
    fn default() -> Self {
        Self::new()
    }
}

fn disks() -> Vec<DiskInfo> {
    let Ok(list) = Disks::new_with_refreshed_list() else {
        return Vec::new();
    };
    let system_mount = system_mount();
    list.iter()
        .filter(|d| d.total_space() > 0)
        .map(|d| {
            let mount = d.mount_point().to_string_lossy().into_owned();
            let label = d.name().to_string_lossy().trim().to_string();
            let fs = d.file_system().to_string_lossy().trim().to_string();
            DiskInfo {
                is_system: system_mount
                    .as_deref()
                    .is_some_and(|s| same_mount(s, d.mount_point())),
                mount,
                label: (!label.is_empty()).then_some(label),
                file_system: (!fs.is_empty()).then_some(fs),
                total: d.total_space(),
                available: d.available_space(),
                removable: d.is_removable(),
            }
        })
        .collect()
}

/// Point de montage du volume système : `C:\` (d'après `%SystemDrive%`) sous Windows, `/` ailleurs.
fn system_mount() -> Option<String> {
    if cfg!(windows) {
        let drive = std::env::var("SystemDrive").ok()?;
        let drive = drive.trim().trim_end_matches('\\');
        (!drive.is_empty()).then(|| format!("{drive}\\"))
    } else {
        Some("/".to_string())
    }
}

fn same_mount(system: &str, mount: &Path) -> bool {
    let m = mount.to_string_lossy();
    if cfg!(windows) {
        m.eq_ignore_ascii_case(system)
    } else {
        m == system
    }
}

/// Langue de l'utilisateur (« fr-FR ») ; `None` si Windows ne la donne pas.
pub fn locale() -> Option<String> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::Globalization::GetUserDefaultLocaleName;
        let mut buf = [0u16; 85];
        // SAFETY: tampon de LOCALE_NAME_MAX_LENGTH caractères, taille transmise exacte.
        let n = unsafe { GetUserDefaultLocaleName(buf.as_mut_ptr(), buf.len() as i32) };
        (n > 1).then(|| String::from_utf16_lossy(&buf[..n as usize - 1]))
    }
    #[cfg(not(windows))]
    {
        std::env::var("LANG").ok()
    }
}

#[cfg(windows)]
fn battery() -> Option<BatteryInfo> {
    use windows_sys::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
    // SAFETY: structure POD initialisée à zéro, passée par pointeur valide à l'API.
    let mut st: SYSTEM_POWER_STATUS = unsafe { std::mem::zeroed() };
    let ok = unsafe { GetSystemPowerStatus(&mut st) };
    if ok == 0 {
        return None;
    }
    decode_power_status(st.ACLineStatus, st.BatteryFlag, st.BatteryLifePercent)
}

#[cfg(not(windows))]
fn battery() -> Option<BatteryInfo> {
    None
}

/// Décodage de `SYSTEM_POWER_STATUS` (fonction pure, testée hors Windows).
/// - `BatteryFlag` 128 : pas de batterie → `None` ; 255 : état inconnu → champs `None`.
/// - `BatteryLifePercent` 255 : inconnu → `None`.
/// - `ACLineStatus` 0 = sur batterie, 1 = secteur, 255 = inconnu.
#[cfg_attr(not(windows), allow(dead_code))]
fn decode_power_status(ac_line: u8, flag: u8, percent: u8) -> Option<BatteryInfo> {
    if flag != 255 && flag & 128 != 0 {
        return None;
    }
    let on_ac = match ac_line {
        0 => Some(false),
        1 => Some(true),
        _ => None,
    };
    if flag == 255 {
        return Some(BatteryInfo {
            percent: None,
            charging: None,
            on_ac,
        });
    }
    Some(BatteryInfo {
        percent: (percent <= 100).then_some(percent),
        charging: Some(flag & 8 != 0),
        on_ac,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn batterie_absente() {
        assert_eq!(decode_power_status(1, 128, 255), None);
    }

    #[test]
    fn batterie_inconnue() {
        let b = decode_power_status(255, 255, 255).unwrap();
        assert_eq!(b.percent, None);
        assert_eq!(b.charging, None);
        assert_eq!(b.on_ac, None);
    }

    #[test]
    fn batterie_en_charge() {
        let b = decode_power_status(1, 8 | 1, 72).unwrap();
        assert_eq!(b.percent, Some(72));
        assert_eq!(b.charging, Some(true));
        assert_eq!(b.on_ac, Some(true));
    }

    #[test]
    fn batterie_pourcentage_inconnu() {
        let b = decode_power_status(0, 2, 255).unwrap();
        assert_eq!(b.percent, None);
        assert_eq!(b.charging, Some(false));
        assert_eq!(b.on_ac, Some(false));
    }

    #[test]
    fn premier_echantillon_sans_cpu_puis_mesure() {
        let mut s = Sampler::new();
        let a = s.sample();
        assert_eq!(a.cpu_percent, None);
        std::thread::sleep(MINIMUM_CPU_UPDATE_INTERVAL + std::time::Duration::from_millis(50));
        let b = s.sample();
        if cfg!(target_os = "linux") {
            assert!(b.cpu_percent.is_some());
            assert!(b.memory_total.is_some());
            assert!(b.disks.iter().any(|d| d.is_system));
        }
    }
}
