//! Batterie d'un portable : niveau, usure et cycles demandés au pilote de Windows (lecture seule), et limite
//! de charge quand le fabricant donne un moyen de la régler. Windows n'a pas de réglage commun : seul Asus
//! est pris en charge ; ailleurs on le dit, sans faux bouton.
#![cfg_attr(not(windows), allow(dead_code))]
use crate::types::PlatformError;
use serde::Serialize;

#[derive(Serialize, Clone, Debug, PartialEq, Default)]
pub struct Cell {
    pub percent: Option<u8>,
    /// `None` : le pilote ne le dit pas.
    pub charging: Option<bool>,
    pub on_ac: Option<bool>,
    pub remaining_mwh: Option<u32>,
    pub full_mwh: Option<u32>,
    pub design_mwh: Option<u32>,
    /// Part de la capacité d'origine encore disponible, 100 au plus.
    pub health: Option<u8>,
    /// Beaucoup de batteries ne comptent pas leurs cycles.
    pub cycles: Option<u32>,
    /// Puissance, en milliwatts : positive en charge, négative en décharge.
    pub rate_mw: Option<i32>,
}

#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum LimitSupport {
    Available,
    /// Fabricant sans moyen connu de CleanPeak : son application le propose peut-être.
    Unsupported,
    /// Portable Asus, mais son pilote ne répond pas ou refuse : `detail` dit pourquoi.
    Unavailable,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Battery {
    /// Vide : pas de batterie (PC fixe).
    pub cells: Vec<Cell>,
    pub maker: Option<String>,
    pub limit: LimitSupport,
    pub detail: Option<String>,
}

/// Seules valeurs acceptées par tous les portables Asus qui ont ce réglage.
pub const LIMITS: [u8; 3] = [60, 80, 100];

const UNKNOWN: u32 = u32::MAX;
const ON_LINE: u32 = 1;
const DISCHARGING: u32 = 2;
const CHARGING: u32 = 4;
/// Capacités en pourcentage et non en milliwattheures.
const RELATIVE: u32 = 0x4000_0000;

struct Raw {
    capabilities: u32,
    design: u32,
    full: u32,
    cycles: u32,
    state: u32,
    capacity: u32,
    rate: i32,
}

fn decode(r: &Raw) -> Cell {
    let known = |v: u32| (v != UNKNOWN && v != 0).then_some(v);
    let mwh = |v: u32| known(v).filter(|_| r.capabilities & RELATIVE == 0);
    let share = |part: u32, whole: u32| (u64::from(part) * 100 / u64::from(whole)).min(100) as u8;
    let full = known(r.full);
    Cell {
        percent: full
            .filter(|_| r.capacity != UNKNOWN)
            .map(|f| share(r.capacity, f)),
        charging: Some(r.state & CHARGING != 0),
        on_ac: Some(r.state & ON_LINE != 0),
        remaining_mwh: mwh(r.capacity),
        full_mwh: mwh(r.full),
        design_mwh: mwh(r.design),
        health: full.zip(known(r.design)).map(|(f, d)| share(f, d)),
        cycles: known(r.cycles),
        // Certains pilotes donnent la décharge en positif.
        rate_mw: (r.rate != i32::MIN && r.rate != 0 && r.capabilities & RELATIVE == 0).then(|| {
            if r.state & DISCHARGING != 0 {
                -r.rate.abs()
            } else {
                r.rate
            }
        }),
    }
}

fn is_asus(maker: &str) -> bool {
    maker.to_uppercase().starts_with("ASUS")
}

/// Message du pilote d'Asus : méthode, taille des arguments, arguments.
fn message(method: &[u8; 4], args: &[u32]) -> Vec<u8> {
    let mut b = method.to_vec();
    b.extend((args.len() as u32 * 4).to_le_bytes());
    b.extend(args.iter().flat_map(|a| a.to_le_bytes()));
    b
}

/// Le micrologiciel annonce qu'il connaît ce réglage.
fn present(status: u32) -> bool {
    // Sans cette fonction, le micrologiciel répond -2 : tous les bits hauts sont à un.
    status & 0x8000_0000 == 0 && status & 0x0001_0000 != 0
}

pub fn status() -> Result<Battery, PlatformError> {
    #[cfg(windows)]
    {
        let cells = win::cells()?;
        let maker = win::maker();
        let asus = maker.as_deref().is_some_and(is_asus);
        let (limit, detail) = if cells.is_empty() || !asus {
            (LimitSupport::Unsupported, None)
        } else {
            match win::asus_present() {
                Ok(true) => (LimitSupport::Available, None),
                Ok(false) => (LimitSupport::Unsupported, None),
                Err(e) => (LimitSupport::Unavailable, Some(e.to_string())),
            }
        };
        Ok(Battery {
            cells,
            maker,
            limit,
            detail,
        })
    }
    #[cfg(not(windows))]
    Err(PlatformError::Unsupported)
}

/// Écrit la limite dans le micrologiciel. Il ne sait pas la relire, et l'oublie quand le PC est éteint :
/// l'application la redonne à chaque démarrage.
pub fn set_limit(percent: u8) -> Result<(), PlatformError> {
    if !LIMITS.contains(&percent) {
        return Err(PlatformError::Failed("limite de charge refusée".into()));
    }
    #[cfg(windows)]
    {
        if status()?.limit != LimitSupport::Available {
            return Err(PlatformError::Unsupported);
        }
        win::asus_set(percent)
    }
    #[cfg(not(windows))]
    Err(PlatformError::Unsupported)
}

#[cfg(windows)]
mod win {
    use super::*;
    use std::{
        ffi::c_void,
        mem::{size_of, zeroed},
        ptr::{null, null_mut},
    };
    use windows_sys::Win32::{
        Devices::DeviceAndDriverInstallation::{
            SetupDiDestroyDeviceInfoList, SetupDiEnumDeviceInterfaces, SetupDiGetClassDevsW,
            SetupDiGetDeviceInterfaceDetailW, DIGCF_DEVICEINTERFACE, DIGCF_PRESENT,
            SP_DEVICE_INTERFACE_DATA, SP_DEVICE_INTERFACE_DETAIL_DATA_W,
        },
        Foundation::{
            CloseHandle, GetLastError, ERROR_FILE_NOT_FOUND, ERROR_NO_MORE_ITEMS, GENERIC_READ,
            GENERIC_WRITE, HANDLE, INVALID_HANDLE_VALUE,
        },
        Storage::FileSystem::{CreateFileW, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING},
        System::{
            Power::{
                BatteryInformation, BATTERY_INFORMATION, BATTERY_QUERY_INFORMATION, BATTERY_STATUS,
                BATTERY_WAIT_STATUS, GUID_DEVICE_BATTERY, IOCTL_BATTERY_QUERY_INFORMATION,
                IOCTL_BATTERY_QUERY_STATUS, IOCTL_BATTERY_QUERY_TAG,
            },
            IO::DeviceIoControl,
        },
    };

    fn failed(what: &str) -> PlatformError {
        // SAFETY: lecture du dernier code d'erreur du fil courant.
        because(what, unsafe { GetLastError() })
    }
    fn because(what: &str, code: u32) -> PlatformError {
        PlatformError::Failed(format!("{what} (erreur Windows {code})"))
    }
    const REFUSED: &str = "le pilote a refusé la demande";

    struct Device(HANDLE);
    impl Drop for Device {
        fn drop(&mut self) {
            // SAFETY: poignée ouverte par `open`, fermée une seule fois.
            unsafe { CloseHandle(self.0) };
        }
    }
    impl Device {
        /// `path` finit par un zéro.
        fn open(path: &[u16]) -> Result<Self, PlatformError> {
            // SAFETY: chemin terminé par un zéro ; les autres pointeurs sont facultatifs.
            let h = unsafe {
                CreateFileW(
                    path.as_ptr(),
                    GENERIC_READ | GENERIC_WRITE,
                    FILE_SHARE_READ | FILE_SHARE_WRITE,
                    null(),
                    OPEN_EXISTING,
                    0,
                    null_mut(),
                )
            };
            if h == INVALID_HANDLE_VALUE {
                return Err(failed("pilote inaccessible"));
            }
            Ok(Self(h))
        }

        /// Octets rendus par le pilote, ou code d'erreur de Windows.
        ///
        /// # Safety
        /// `I` et `O` sont des types C sans pointeur ni valeur interdite.
        unsafe fn call<I: ?Sized, O>(&self, code: u32, input: &I, out: &mut O) -> Result<u32, u32> {
            let mut got = 0;
            let ok = DeviceIoControl(
                self.0,
                code,
                (input as *const I).cast::<c_void>(),
                std::mem::size_of_val(input) as u32,
                (out as *mut O).cast::<c_void>(),
                size_of::<O>() as u32,
                &mut got,
                null_mut(),
            );
            if ok == 0 {
                return Err(GetLastError());
            }
            Ok(got)
        }
    }

    fn paths() -> Result<Vec<Vec<u16>>, PlatformError> {
        // SAFETY: structures C remplies par Windows ; la liste est détruite à la sortie ; le tampon de détail
        // est aligné sur 8 octets et de la taille demandée par Windows.
        unsafe {
            let list = SetupDiGetClassDevsW(
                &GUID_DEVICE_BATTERY,
                null(),
                null_mut(),
                DIGCF_PRESENT | DIGCF_DEVICEINTERFACE,
            );
            if list == INVALID_HANDLE_VALUE as isize {
                return Err(failed("liste des batteries illisible"));
            }
            let mut found = vec![];
            let mut result = Ok(());
            for i in 0..16 {
                let mut at: SP_DEVICE_INTERFACE_DATA = zeroed();
                at.cbSize = size_of::<SP_DEVICE_INTERFACE_DATA>() as u32;
                if SetupDiEnumDeviceInterfaces(list, null(), &GUID_DEVICE_BATTERY, i, &mut at) == 0
                {
                    if GetLastError() != ERROR_NO_MORE_ITEMS {
                        result = Err(failed("liste des batteries interrompue"));
                    }
                    break;
                }
                let mut size = 0;
                SetupDiGetDeviceInterfaceDetailW(list, &at, null_mut(), 0, &mut size, null_mut());
                let mut buf = vec![0u64; size as usize / 8 + 2];
                let detail = buf.as_mut_ptr().cast::<SP_DEVICE_INTERFACE_DETAIL_DATA_W>();
                (*detail).cbSize = size_of::<SP_DEVICE_INTERFACE_DETAIL_DATA_W>() as u32;
                if SetupDiGetDeviceInterfaceDetailW(list, &at, detail, size, null_mut(), null_mut())
                    == 0
                {
                    result = Err(failed("batterie illisible"));
                    break;
                }
                let start = std::ptr::addr_of!((*detail).DevicePath).cast::<u16>();
                let len = (0..size as usize / 2)
                    .take_while(|n| *start.add(*n) != 0)
                    .count();
                let mut path = std::slice::from_raw_parts(start, len).to_vec();
                path.push(0);
                found.push(path);
            }
            SetupDiDestroyDeviceInfoList(list);
            result.map(|()| found)
        }
    }

    /// `None` : emplacement vide, ou alimentation de secours (onduleur).
    fn cell(path: &[u16]) -> Result<Option<Cell>, PlatformError> {
        let d = Device::open(path)?;
        // SAFETY: types et codes de commande de la documentation de Windows, sans pointeur.
        unsafe {
            let mut tag = 0u32;
            match d.call(IOCTL_BATTERY_QUERY_TAG, &0u32, &mut tag) {
                Ok(_) => {}
                Err(ERROR_FILE_NOT_FOUND) => return Ok(None),
                Err(code) => return Err(because("batterie illisible", code)),
            }
            if tag == 0 {
                return Ok(None);
            }
            let query = BATTERY_QUERY_INFORMATION {
                BatteryTag: tag,
                InformationLevel: BatteryInformation,
                AtRate: 0,
            };
            let mut info: BATTERY_INFORMATION = zeroed();
            d.call(IOCTL_BATTERY_QUERY_INFORMATION, &query, &mut info)
                .map_err(|c| because(REFUSED, c))?;
            const SYSTEM: u32 = 0x8000_0000;
            const SHORT_TERM: u32 = 0x2000_0000;
            if info.Capabilities & SYSTEM == 0 || info.Capabilities & SHORT_TERM != 0 {
                return Ok(None);
            }
            let mut wait: BATTERY_WAIT_STATUS = zeroed();
            wait.BatteryTag = tag;
            let mut st: BATTERY_STATUS = zeroed();
            d.call(IOCTL_BATTERY_QUERY_STATUS, &wait, &mut st)
                .map_err(|c| because(REFUSED, c))?;
            Ok(Some(decode(&Raw {
                capabilities: info.Capabilities,
                design: info.DesignedCapacity,
                full: info.FullChargedCapacity,
                cycles: info.CycleCount,
                state: st.PowerState,
                capacity: st.Capacity,
                rate: st.Rate,
            })))
        }
    }

    pub fn cells() -> Result<Vec<Cell>, PlatformError> {
        paths()?
            .iter()
            .filter_map(|p| cell(p).transpose())
            .collect()
    }

    pub fn maker() -> Option<String> {
        winreg::RegKey::predef(winreg::enums::HKEY_LOCAL_MACHINE)
            .open_subkey(r"HARDWARE\DESCRIPTION\System\BIOS")
            .and_then(|k| k.get_value::<String, _>("SystemManufacturer"))
            .ok()
            .map(|m| m.trim().to_string())
            .filter(|m| !m.is_empty())
    }

    /// Réglage « charge maximale » du micrologiciel (RSOC, même numéro que le pilote `asus-wmi` de Linux).
    const RSOC: u32 = 0x0012_0057;
    const ATK: u32 = 0x0022_240C;

    fn asus(method: &[u8; 4], args: &[u32]) -> Result<u32, PlatformError> {
        let path: Vec<u16> = r"\\.\ATKACPI".encode_utf16().chain([0]).collect();
        let d = Device::open(&path)?;
        let mut out = [0u32; 4];
        // SAFETY: tampons d'octets et d'entiers, tailles transmises au pilote.
        let got = unsafe { d.call(ATK, message(method, args).as_slice(), &mut out) }
            .map_err(|c| because(REFUSED, c))?;
        if got < 4 {
            return Err(PlatformError::Failed(
                "le pilote d'Asus n'a rien répondu".into(),
            ));
        }
        Ok(out[0])
    }

    pub fn asus_present() -> Result<bool, PlatformError> {
        asus(b"DSTS", &[RSOC]).map(present)
    }

    pub fn asus_set(percent: u8) -> Result<(), PlatformError> {
        match asus(b"DEVS", &[RSOC, percent.into()])? {
            1 => Ok(()),
            code => Err(PlatformError::Failed(format!(
                "le portable a refusé la limite (réponse {code:#x})"
            ))),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RAW: Raw = Raw {
        capabilities: 0x8000_0000,
        design: 60_000,
        full: 48_000,
        cycles: 312,
        state: DISCHARGING,
        capacity: 24_000,
        rate: 12_500,
    };

    #[test]
    fn niveau_usure_et_puissance() {
        let c = decode(&RAW);
        assert_eq!(
            (c.percent, c.health, c.cycles),
            (Some(50), Some(80), Some(312))
        );
        assert_eq!(
            (c.rate_mw, c.charging, c.on_ac),
            (Some(-12_500), Some(false), Some(false))
        );
        let c = decode(&Raw {
            full: 61_000,
            capacity: 61_500,
            state: ON_LINE | CHARGING,
            ..RAW
        });
        assert_eq!(
            (c.percent, c.health, c.rate_mw),
            (Some(100), Some(100), Some(12_500))
        );
    }

    #[test]
    fn inconnu_n_est_jamais_un_zero() {
        let c = decode(&Raw {
            design: UNKNOWN,
            full: UNKNOWN,
            cycles: 0,
            capacity: UNKNOWN,
            rate: i32::MIN,
            ..RAW
        });
        assert_eq!(
            (c.percent, c.health, c.cycles, c.rate_mw),
            (None, None, None, None)
        );
        // Batterie vide : zéro, et c'est vrai.
        assert_eq!(decode(&Raw { capacity: 0, ..RAW }).percent, Some(0));
        // Capacités relatives : un pourcentage, pas des milliwattheures.
        let c = decode(&Raw {
            capabilities: RELATIVE,
            full: 100,
            design: 100,
            capacity: 40,
            ..RAW
        });
        assert_eq!((c.percent, c.full_mwh, c.rate_mw), (Some(40), None, None));
    }

    #[test]
    fn reglage_asus() {
        assert!(is_asus("ASUSTeK COMPUTER INC.") && !is_asus("LENOVO"));
        assert!(present(0x0001_0050) && !present(0) && !present(0xFFFF_FFFE));
        assert_eq!(
            message(b"DSTS", &[0x0012_0057]),
            [0x44, 0x53, 0x54, 0x53, 4, 0, 0, 0, 0x57, 0, 0x12, 0]
        );
        for bad in [0, 59, 70, 101] {
            assert!(
                matches!(set_limit(bad), Err(PlatformError::Failed(_))),
                "{bad}"
            );
        }
    }

    #[cfg(windows)]
    #[test]
    fn lecture_reelle() {
        let b = status().unwrap();
        assert!(b.cells.iter().all(|c| c.percent.is_none_or(|p| p <= 100)));
        if b.cells.is_empty() {
            assert_eq!(b.limit, LimitSupport::Unsupported);
            assert_eq!(set_limit(80), Err(PlatformError::Unsupported));
        }
    }
}
