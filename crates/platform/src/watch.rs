//! Ce qui mérite une alerte quand l'application reste près de l'horloge. Pur et testé : une lecture qui
//! manque n'alerte jamais, et une même alerte ne revient pas avant un jour.
use crate::hardware::{DriveHealth, Hardware};
use crate::types::{SecurityStatus, SystemSnapshot};
use std::collections::HashMap;

pub const REPEAT_SECS: i64 = 24 * 3600;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Alert {
    /// Un disque annonce une panne.
    DriveFailing,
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

/// Alertes à montrer maintenant. Un problème résolu est oublié : s'il revient, il alerte de nouveau.
pub fn due(found: &[Alert], shown: &mut HashMap<Alert, i64>, now: i64) -> Vec<Alert> {
    shown.retain(|a, _| found.contains(a));
    let out: Vec<Alert> = found
        .iter()
        .copied()
        .filter(|a| shown.get(a).is_none_or(|at| now - at >= a.repeat()))
        .collect();
    shown.extend(out.iter().map(|a| (*a, now)));
    out
}

impl Alert {
    fn repeat(self) -> i64 {
        match self {
            Alert::BinFull | Alert::Reminder => WEEK,
            _ => REPEAT_SECS,
        }
    }

    /// Titre et texte, en français ou en anglais.
    pub fn text(self, french: bool) -> (&'static str, &'static str) {
        match (self, french) {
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hardware::Drive;
    use crate::types::{AntivirusProduct, DefenderStatus};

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
    fn une_fois_par_jour_sauf_si_le_probleme_revient() {
        let mut shown = HashMap::new();
        let f = [Alert::DiskFull];
        assert_eq!(due(&f, &mut shown, 0), f);
        assert!(due(&f, &mut shown, 3600).is_empty());
        assert_eq!(due(&f, &mut shown, REPEAT_SECS), f);
        assert!(due(&[], &mut shown, REPEAT_SECS + 1).is_empty());
        assert_eq!(due(&f, &mut shown, REPEAT_SECS + 2), f);

        let found = alerts(None, None, None, Some(BIG_BIN), Some(WEEK));
        assert_eq!(found, [Alert::BinFull, Alert::Reminder]);
        assert!(alerts(None, None, None, Some(BIG_BIN - 1), Some(WEEK - 1)).is_empty());
        let mut shown = HashMap::from([(Alert::Reminder, 0)]);
        assert_eq!(due(&found, &mut shown, 10), [Alert::BinFull]);
        assert_eq!(due(&found, &mut shown, WEEK), [Alert::Reminder]);
    }
}
