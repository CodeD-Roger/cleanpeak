//! Santé du matériel, en lecture seule et sans droits administrateur : état des disques tel que Windows
//! le résume (S.M.A.R.T. compris) et usure de la batterie (capacité pleine / capacité d'origine).
#![cfg_attr(not(windows), allow(dead_code))]
use crate::security::{as_list, parse_json};
use crate::types::PlatformError;
use serde::Serialize;
use serde_json::Value;

const Q_DISKS: &str = "@(Get-PhysicalDisk | ForEach-Object { [pscustomobject]@{ Name=$_.FriendlyName; Health=[string]$_.HealthStatus; Media=[string]$_.MediaType } }) | ConvertTo-Json -Compress";

#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum DriveHealth {
    Healthy,
    Warning,
    Unhealthy,
    Unknown,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Drive {
    pub name: String,
    pub health: DriveHealth,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Hardware {
    pub drives: Vec<Drive>,
    /// Part de la capacité d'origine encore disponible (0 à 100) ; absente sans batterie, ou si elle ne
    /// donne pas ses capacités.
    pub battery_percent: Option<u8>,
    pub errors: Vec<String>,
}

fn parse_drives(out: &str) -> Result<Vec<Drive>, String> {
    as_list(parse_json(out)?)
        .iter()
        .map(|v| {
            let text = |k: &str| v.get(k).and_then(Value::as_str).unwrap_or_default().trim();
            Ok(Drive {
                name: match text("Name") {
                    "" => return Err("disque sans nom".into()),
                    n => n.to_string(),
                },
                // Nom, ou valeur brute de `MSFT_PhysicalDisk.HealthStatus`.
                health: match text("Health") {
                    "Healthy" | "0" => DriveHealth::Healthy,
                    "Warning" | "1" => DriveHealth::Warning,
                    "Unhealthy" | "2" => DriveHealth::Unhealthy,
                    _ => DriveHealth::Unknown,
                },
            })
        })
        .collect()
}

/// Une batterie neuve dépasse souvent un peu sa capacité annoncée : plafonné à 100.
fn wear(full: i32, design: i32) -> Option<u8> {
    (full > 0 && design > 0)
        .then(|| (i64::from(full) * 100 / i64::from(design)).min(100))
        .map(|p| p as u8)
}

pub fn status() -> Result<Hardware, PlatformError> {
    #[cfg(windows)]
    {
        let mut errors = vec![];
        let drives = crate::security::win::run(Q_DISKS)
            .and_then(|o| parse_drives(&o))
            .unwrap_or_else(|e| {
                errors.push(format!("état des disques : {e}"));
                vec![]
            });
        // Aucune batterie : la lecture échoue ou ne rend rien, ce n'est pas une erreur à montrer.
        Ok(Hardware {
            drives,
            battery_percent: battery().ok().flatten(),
            errors,
        })
    }
    #[cfg(not(windows))]
    {
        Err(PlatformError::Unsupported)
    }
}

#[cfg(windows)]
fn battery() -> windows::core::Result<Option<u8>> {
    use windows::Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED};
    struct Apartment;
    impl Drop for Apartment {
        fn drop(&mut self) {
            // SAFETY: un seul appel par initialisation réussie sur ce fil.
            unsafe { RoUninitialize() }
        }
    }
    // SAFETY: équilibré par le garde, détruit après les objets WinRT (ordre inverse de création).
    let _apartment = unsafe { RoInitialize(RO_INIT_MULTITHREADED) }
        .ok()
        .map(|_| Apartment);
    let report = windows::Devices::Power::Battery::AggregateBattery()?.GetReport()?;
    let full = report.FullChargeCapacityInMilliwattHours()?.Value()?;
    let design = report.DesignCapacityInMilliwattHours()?.Value()?;
    Ok(wear(full, design))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn disques_et_batterie() {
        let l = parse_drives(r#"[{"Name":"SSD A","Health":"Healthy"},{"Name":"HDD B","Health":"1"},{"Name":"C","Health":"Unhealthy"},{"Name":"D","Health":""}]"#).unwrap();
        let h: Vec<_> = l.iter().map(|d| d.health).collect();
        assert_eq!(
            h,
            [
                DriveHealth::Healthy,
                DriveHealth::Warning,
                DriveHealth::Unhealthy,
                DriveHealth::Unknown
            ]
        );
        assert!(parse_drives("").unwrap().is_empty());
        assert!(parse_drives(r#"{"Health":"Healthy"}"#).is_err());
        assert_eq!(wear(42_000, 60_000), Some(70));
        assert_eq!(wear(61_000, 60_000), Some(100));
        assert_eq!((wear(0, 60_000), wear(1, 0)), (None, None));
    }

    #[cfg(windows)]
    #[test]
    fn lecture_reelle() {
        let h = status().unwrap();
        assert!(h.battery_percent.is_none_or(|p| p <= 100));
    }
}
