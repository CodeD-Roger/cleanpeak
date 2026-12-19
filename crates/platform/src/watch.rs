//! Ce qui mérite une alerte quand l'application reste près de l'horloge. Pur et testé : une lecture qui
//! manque n'alerte jamais, et une même alerte ne revient pas avant un jour.
use crate::hardware::{DriveHealth, Hardware};
use crate::types::{SecurityStatus, SystemSnapshot};
use std::collections::HashMap;

pub const REPEAT_SECS: i64 = 24 * 3600;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Alert {
    /// Un disque annonce une panne.
    DriveFailing,
    External,
    Memory,
    Frozen,
    Bluetooth,
    ProtectionOff,
    DiskFull,
    /// La Corbeille occupe plusieurs gigaoctets.
    BinFull,
    /// Aucune analyse depuis une semaine.
    Reminder,
}

const WEEK: i64 = 7 * REPEAT_SECS;
const BIG_BIN: u64 = 5 << 30;

pub fn alerts(
    snap: Option<&SystemSnapshot>,
    security: Option<&SecurityStatus>,
    hardware: Option<&Hardware>,
    bin_bytes: Option<u64>,
    since_scan: Option<i64>,
) -> Vec<Alert> {
    let mut out = vec![];
    if hardware.is_some_and(|h| h.drives.iter().any(|d| d.health == DriveHealth::Unhealthy)) {
        out.push(Alert::DriveFailing);
    }
    // Éteint pour de bon : chaque antivirus connu est éteint, et Defender ne protège pas non plus.
    let off = |s: &SecurityStatus| {
        let realtime = s.defender.as_ref().and_then(|d| d.realtime_enabled);
        let listed = !s.antivirus.is_empty();
        let all_off = s.antivirus.iter().all(|a| a.enabled == Some(false));
        all_off && (listed || realtime.is_some()) && realtime != Some(true)
    };
    if security.is_some_and(off) {
        out.push(Alert::ProtectionOff);
    }
    let full = |s: &SystemSnapshot| {
        s.disks
            .iter()
            .any(|d| d.is_system && d.total > 0 && d.available as f64 / (d.total as f64) < 0.07)
    };
    if snap.is_some_and(full) {
        out.push(Alert::DiskFull);
    }
    if bin_bytes.is_some_and(|b| b >= BIG_BIN) {
        out.push(Alert::BinFull);
    }
    if since_scan.is_some_and(|s| s >= WEEK) {
        out.push(Alert::Reminder);
    }
    out
}

/// Alertes à montrer maintenant. Un relevé manquant ou intermittent ne réarme jamais le délai.
pub fn due(found: &[Alert], shown: &mut HashMap<Alert, i64>, now: i64) -> Vec<Alert> {
    let out: Vec<Alert> = found
        .iter()
        .copied()
        .filter(|a| {
            shown
                .get(a)
                .is_none_or(|at| now.saturating_sub(*at) >= a.repeat())
        })
        .collect();
    shown.extend(out.iter().map(|a| (*a, now)));
    out
}

impl Alert {
    fn repeat(self) -> i64 {
        match self {
            Alert::External | Alert::Frozen => 3600,
            Alert::BinFull | Alert::Reminder => WEEK,
            _ => REPEAT_SECS,
        }
    }

    /// Titre et texte, en français ou en anglais.
    pub fn text(self, french: bool) -> (&'static str, &'static str) {
        match (self, french) {
            (Alert::External,true)=>("Disque externe détecté","Ouvrez Protection et choisissez le disque dans l’analyse personnalisée ClamAV."),
            (Alert::External,false)=>("External drive detected","Open Protection and select the drive in a custom ClamAV scan."),
            (Alert::Memory,true)=>("Mémoire presque saturée","Ouvrez Surveillance pour vérifier la mémoire avant de fermer les applications inutilisées."),
            (Alert::Memory,false)=>("Memory nearly full","Check memory in Monitor before closing unused applications."),
            (Alert::Frozen,true)=>("Une application ne répond plus","Attendez avant de la fermer pour éviter de perdre votre travail."),
            (Alert::Frozen,false)=>("An application is not responding","Give it time to recover to avoid losing work."),
            (Alert::Bluetooth,true)=>("Batterie Bluetooth faible","Windows signale 20 % ou moins. Vérifiez vos appareils dans Paramètres → Bluetooth."),
            (Alert::Bluetooth,false)=>("Low Bluetooth battery","Windows reports 20% or less. Check your devices in Settings → Bluetooth."),
            (Alert::DriveFailing, true) => (
                "Un disque annonce une panne",
                "Sauvegardez vos fichiers sans attendre, puis faites remplacer ce disque.",
            ),
            (Alert::DriveFailing, false) => (
                "A drive is reporting a failure",
                "Back up your files right away, then have the drive replaced.",
            ),
            (Alert::ProtectionOff, true) => (
                "Votre PC n'est plus protégé",
                "Aucun antivirus n'est actif. Ouvrez Protection pour le réactiver.",
            ),
            (Alert::ProtectionOff, false) => (
                "Your PC is no longer protected",
                "No antivirus is active. Open Protection to turn it back on.",
            ),
            (Alert::DiskFull, true) => (
                "Le disque système est presque plein",
                "Lancez un entretien pour libérer de l'espace.",
            ),
            (Alert::DiskFull, false) => (
                "The system drive is almost full",
                "Run a Smart Care to free up space.",
            ),
            (Alert::BinFull, true) => (
                "Votre Corbeille déborde",
                "Elle occupe plus de 5 Go. Videz-la depuis Nettoyage.",
            ),
            (Alert::BinFull, false) => (
                "Your Recycle Bin is overflowing",
                "It takes up more than 5 GB. Empty it from Cleanup.",
            ),
            (Alert::Reminder, true) => (
                "C'est l'heure de l'entretien",
                "Aucune analyse depuis plus d'une semaine.",
            ),
            (Alert::Reminder, false) => ("Time for some care", "No scan for more than a week."),
        }
    }
}

#[derive(Default)]
pub struct Monitor {
    drives: Option<u32>,
    pressure: bool,
    hung: Option<isize>,
}

impl Monitor {
    /// Deux lectures successives pour écarter un pic ou une fenêtre en démarrage.
    pub fn observe(
        &mut self,
        drives: Option<u32>,
        memory: Option<u32>,
        hung: Option<isize>,
    ) -> Vec<Alert> {
        let mut out = vec![];
        if let Some(mask) = drives {
            if self
                .drives
                .replace(mask)
                .is_some_and(|old| mask & !old != 0)
            {
                out.push(Alert::External);
            }
        }
        let high = matches!(memory, Some(95..=100));
        if high && self.pressure {
            out.push(Alert::Memory);
        }
        self.pressure = high;
        if hung.is_some() && self.hung == hung {
            out.push(Alert::Frozen);
        }
        self.hung = hung;
        out
    }

    #[cfg(windows)]
    pub fn sample(&mut self, muted: &[Alert], slow: bool) -> Vec<Alert> {
        use windows_sys::Win32::{
            Storage::FileSystem::{GetDriveTypeW, GetLogicalDrives},
            System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX},
            UI::WindowsAndMessaging::*,
        };
        unsafe extern "system" fn visit(w: *mut std::ffi::c_void, data: isize) -> i32 {
            // SAFETY: EnumWindows appelle ce rappel de façon synchrone.
            unsafe {
                if IsWindowVisible(w) != 0 && GetWindowTextLengthW(w) > 0 && IsHungAppWindow(w) != 0
                {
                    *(data as *mut isize) = w as isize;
                    return 0;
                }
            }
            1
        }
        let mut mem = MEMORYSTATUSEX {
            dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32,
            ..Default::default()
        };
        let mut hung = 0isize;
        // SAFETY: racines fixes terminées par NUL, pointeurs locaux valides pendant les appels.
        let (drives, load) = unsafe {
            if !muted.contains(&Alert::Frozen)
                && EnumWindows(Some(visit), (&mut hung as *mut isize) as isize) == 0
                && hung == 0
            {
                eprintln!("EnumWindows: {}", std::io::Error::last_os_error());
            }
            let drives = if muted.contains(&Alert::External) {
                None
            } else {
                let mask = GetLogicalDrives();
                if mask == 0 {
                    eprintln!("GetLogicalDrives: {}", std::io::Error::last_os_error());
                    None
                } else {
                    let mut external = 0;
                    for i in 0..26u8 {
                        if mask & (1 << i) != 0
                            && GetDriveTypeW([u16::from(b'A' + i), 58, 92, 0].as_ptr()) == 2
                        {
                            external |= 1 << i;
                        }
                    }
                    Some(external)
                }
            };
            let load = if muted.contains(&Alert::Memory) {
                None
            } else if GlobalMemoryStatusEx(&mut mem) != 0 {
                Some(mem.dwMemoryLoad)
            } else {
                eprintln!("GlobalMemoryStatusEx: {}", std::io::Error::last_os_error());
                None
            };
            (drives, load)
        };
        let mut out = self.observe(drives, load, (hung != 0).then_some(hung));
        if slow && !muted.contains(&Alert::Bluetooth) {
            // Propriété facultative, fournie uniquement par certains pilotes Bluetooth.
            match crate::security::win::run(
                r#"Get-PnpDevice -PresentOnly | Where-Object { $_.InstanceId -match '^BTH' } | ForEach-Object { $p=Get-PnpDeviceProperty -InstanceId $_.InstanceId -KeyName '{104EA319-6EE2-4701-BD47-8DDBF425BBE5} 2'; if ($null -ne $p.Data -and $p.Data -is [byte] -and $p.Data -le 20) { 'low' } }"#,
            ) {
                Ok(s) if s.lines().any(|v| v.trim() == "low") => out.push(Alert::Bluetooth),
                Ok(_) => (),
                Err(e) => eprintln!("Bluetooth: {e}"),
            }
        }
        out
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::hardware::Drive;
    use crate::types::{AntivirusProduct, DefenderStatus};

    #[test]
    fn deux_mesures_et_nouveau_volume() {
        let mut m = Monitor::default();
        assert!(m.observe(Some(1), Some(95), Some(12)).is_empty());
        assert_eq!(
            m.observe(Some(3), Some(97), Some(12)),
            [Alert::External, Alert::Memory, Alert::Frozen]
        );
        assert!(m.observe(None, None, None).is_empty());
        assert!(m.observe(Some(3), Some(99), Some(12)).is_empty());
    }
    fn security(av: &[Option<bool>], realtime: Option<bool>) -> SecurityStatus {
        SecurityStatus {
            antivirus: av
                .iter()
                .map(|e| AntivirusProduct {
                    name: "A".into(),
                    enabled: *e,
                    up_to_date: None,
                })
                .collect(),
            defender: Some(DefenderStatus {
                antivirus_enabled: None,
                realtime_enabled: realtime,
                signature_age_days: None,
                quick_scan_age_days: None,
                signature_version: None,
            }),
            firewall: vec![],
            errors: vec![],
            checked_at: 0,
        }
    }

    #[test]
    fn jamais_d_alerte_sans_certitude() {
        let off = |s: &SecurityStatus| !alerts(None, Some(s), None, None, None).is_empty();
        assert!(alerts(None, None, None, None, None).is_empty());
        assert!(off(&security(&[Some(false)], Some(false))));
        assert!(off(&security(&[], Some(false))));
        assert!(!off(&security(&[], None)));
        assert!(!off(&security(&[None], Some(false))));
        assert!(!off(&security(&[Some(true), Some(false)], Some(false))));
        assert!(!off(&security(&[Some(false)], Some(true))));
        let hw = |health| Hardware {
            drives: vec![Drive {
                name: "D".into(),
                health,
            }],
            battery_percent: None,
            errors: vec![],
        };
        assert_eq!(
            alerts(None, None, Some(&hw(DriveHealth::Unhealthy)), None, None),
            [Alert::DriveFailing]
        );
        assert!(alerts(None, None, Some(&hw(DriveHealth::Unknown)), None, None).is_empty());
    }

    #[test]
    fn une_fois_par_jour_meme_si_le_probleme_revient() {
        let mut shown = HashMap::new();
        let f = [Alert::DiskFull];
        assert_eq!(due(&f, &mut shown, 0), f);
        assert!(due(&f, &mut shown, 3600).is_empty());
        assert_eq!(due(&f, &mut shown, REPEAT_SECS), f);
        assert!(due(&[], &mut shown, REPEAT_SECS + 1).is_empty());
        assert!(due(&f, &mut shown, REPEAT_SECS + 2).is_empty());

        let found = alerts(None, None, None, Some(BIG_BIN), Some(WEEK));
        assert_eq!(found, [Alert::BinFull, Alert::Reminder]);
        assert!(alerts(None, None, None, Some(BIG_BIN - 1), Some(WEEK - 1)).is_empty());
        let mut shown = HashMap::from([(Alert::Reminder, 0)]);
        assert_eq!(due(&found, &mut shown, 10), [Alert::BinFull]);
        assert_eq!(due(&found, &mut shown, WEEK), [Alert::Reminder]);
    }
}
