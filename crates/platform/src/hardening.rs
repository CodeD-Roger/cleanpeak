//! Protection du système. Aucun chemin, nom de compte ou contenu du registre ne sort du moteur.
use crate::PlatformError;
use serde::Serialize;

#[derive(Debug, Serialize)]
pub struct Setting {
    pub id: &'static str,
    pub state: &'static str,
    pub panel: Option<&'static str>,
    pub detail: Option<String>,
}

pub fn check() -> Vec<Setting> {
    #[cfg(windows)]
    return win::check();
    #[cfg(not(windows))]
    Vec::new()
}

pub fn open(id: &str) -> Result<(), PlatformError> {
    #[cfg(windows)]
    return win::open(panel(id).ok_or_else(|| PlatformError::Failed("invalid_panel".into()))?);
    #[cfg(not(windows))]
    {
        let _ = id;
        Err(PlatformError::Unsupported)
    }
}

#[cfg(any(windows, test))]
enum Panel {
    Uri(&'static str),
    System(&'static str, &'static [&'static str]),
}

#[cfg(any(windows, test))]
fn panel(id: &str) -> Option<Panel> {
    use Panel::*;
    Some(match id {
        "encryption" => Uri("ms-settings:deviceencryption"),
        "uac" => System("UserAccountControlSettings.exe", &[]),
        "reputation" => Uri("windowsdefender://appbrowser"),
        "firewall" => Uri("windowsdefender://network"),
        "remote_desktop" => Uri("ms-settings:remotedesktop"),
        "remote_assistance" => System("SystemPropertiesRemote.exe", &[]),
        "features" => System("OptionalFeatures.exe", &[]),
        "accounts" => System("control.exe", &["/name", "Microsoft.UserAccounts"]),
        "device_security" => Uri("windowsdefender://devicesecurity"),
        "autoplay" => Uri("ms-settings:autoplay"),
        "updates" => Uri("ms-settings:windowsupdate"),
        "folders" => System("control.exe", &["folders"]),
        _ => return None,
    })
}

#[cfg(any(windows, test))]
mod rules {
    use super::Setting;

    pub type Verdict = Option<bool>;
    pub fn setting(id: &'static str, panel: Option<&'static str>, result: Verdict) -> Setting {
        Setting {
            id,
            panel,
            state: match result {
                Some(true) => "ok",
                Some(false) => "attention",
                None => "unknown",
            },
            detail: None,
        }
    }

    // Une erreur (y compris un type inattendu) interdit tout repli sur une autre source.
    #[derive(Clone, Debug)]
    pub enum Value {
        Missing,
        Error,
        Dword(u32),
        Text(String),
    }
    use Value::*;

    impl Value {
        fn fallback(self, read: impl FnOnce() -> Self) -> Self {
            match self {
                Missing => read(),
                value => value,
            }
        }

        fn flag(self, default: Verdict) -> Verdict {
            match self {
                Missing => default,
                Dword(0) => Some(false),
                Dword(1) => Some(true),
                _ => None,
            }
        }
    }

    pub const SYSTEM: &str = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System";
    pub const TERMINAL: &str = r"SOFTWARE\Policies\Microsoft\Windows NT\Terminal Services";
    pub const EXPLORER: &str = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\Explorer";
    pub const SMART: &str = r"SOFTWARE\Policies\Microsoft\Windows\System";

    pub fn registry(read: impl Fn(bool, &str, &str) -> Value) -> Vec<Setting> {
        let machine = |key, name| read(false, key, name);
        let user = |key, name| read(true, key, name);
        let rdp = machine(TERMINAL, "fDenyTSConnections")
            .fallback(|| {
                machine(
                    r"SYSTEM\CurrentControlSet\Control\Terminal Server",
                    "fDenyTSConnections",
                )
            })
            .flag(Some(true));
        let ask = machine(TERMINAL, "fAllowToGetHelp")
            .fallback(|| {
                machine(
                    r"SYSTEM\CurrentControlSet\Control\Remote Assistance",
                    "fAllowToGetHelp",
                )
            })
            .flag(Some(false));
        let offer = machine(TERMINAL, "fAllowUnsolicited").flag(Some(false));
        let smart = match machine(SMART, "EnableSmartScreen") {
            Missing => match machine(
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer",
                "SmartScreenEnabled",
            ) {
                Missing => Some(true),
                Text(s)
                    if ["Warn", "RequireAdmin"]
                        .iter()
                        .any(|v| s.eq_ignore_ascii_case(v)) =>
                {
                    Some(true)
                }
                Text(s) if s.eq_ignore_ascii_case("Off") => Some(false),
                _ => None,
            },
            policy => policy.flag(None),
        };
        let auto = match machine(
            r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon",
            "AutoAdminLogon",
        ) {
            Missing => Some(true),
            Text(s) if s == "0" => Some(true),
            Text(s) if s == "1" => Some(false),
            _ => None,
        };
        // Limite de la machine uniquement, en secondes (Interactive logon).
        let lock = match machine(SYSTEM, "InactivityTimeoutSecs") {
            Missing | Dword(0) => Some(false),
            Dword(1..=599940) => Some(true),
            _ => None,
        };
        let autoplay = match machine(EXPLORER, "NoDriveTypeAutoRun")
            .fallback(|| user(EXPLORER, "NoDriveTypeAutoRun"))
        {
            Dword(mask @ 0..=255) if mask & 0x04 != 0 => Some(true),
            Missing | Dword(0..=255) => user(
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\AutoplayHandlers",
                "DisableAutoplay",
            )
            .flag(None),
            _ => None,
        };
        // Microsoft Learn, Configure Windows Update client policies : 2 = reprise automatique.
        let paused = |name| match machine(
            r"SOFTWARE\Microsoft\WindowsUpdate\UpdatePolicy\Settings",
            name,
        ) {
            Dword(0 | 2) => Some(false),
            Dword(1) => Some(true),
            _ => None,
        };
        let updates = || {
            let blocked = machine(
                r"SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU",
                "NoAutoUpdate",
            )
            .flag(Some(false))?;
            let disabled = match machine(r"SYSTEM\CurrentControlSet\Services\wuauserv", "Start") {
                Dword(2 | 3) => false,
                Dword(4) => true,
                _ => return None,
            };
            let quality = paused("PausedQualityStatus")?;
            let feature = paused("PausedFeatureStatus")?;
            Some(!blocked && !disabled && !quality && !feature)
        };
        vec![
            setting("windows_update", Some("updates"), updates()),
            setting(
                "uac",
                Some("uac"),
                machine(SYSTEM, "EnableLUA").flag(Some(true)),
            ),
            setting("smartscreen", Some("reputation"), smart),
            setting("remote_desktop", Some("remote_desktop"), rdp),
            setting(
                "remote_assistance",
                Some("remote_assistance"),
                ask.zip(offer).map(|(a, b)| !a && !b),
            ),
            setting("auto_logon", None, auto),
            setting("inactivity_limit", None, lock),
            setting(
                "secure_boot",
                Some("device_security"),
                machine(
                    r"SYSTEM\CurrentControlSet\Control\SecureBoot\State",
                    "UEFISecureBootEnabled",
                )
                .flag(None),
            ),
            setting("autoplay", Some("autoplay"), autoplay),
            setting(
                "file_extensions",
                Some("folders"),
                user(
                    r"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\Advanced",
                    "HideFileExt",
                )
                .flag(None)
                .map(|v| !v),
            ),
        ]
    }

    pub fn protection(value: Option<u32>) -> Verdict {
        match value {
            Some(1) => Some(true),
            Some(0) => Some(false),
            _ => None,
        }
    }
    pub fn memory(running: Option<&[i32]>) -> Verdict {
        running.map(|v| v.contains(&2))
    }

    pub fn pua(value: Option<u32>, realtime: Verdict) -> Verdict {
        let active = realtime?;

        match value {
            Some(2) => Some(false),
            other => protection(other).map(|enabled| active && enabled),
        }
    }
    pub fn smb(client: Option<u32>, server: Option<u32>) -> Verdict {
        let disabled = |v| match v {
            Some(1) => Some(false),
            Some(2 | 3) => Some(true),
            _ => None,
        };
        disabled(client).zip(disabled(server)).map(|(a, b)| a && b)
    }
    pub fn firewall(mask: Option<i32>, enabled: impl Fn(i32) -> Verdict) -> Verdict {
        let mask = mask.filter(|m| (1..=7).contains(m))?;
        let mut ok = true;
        for bit in [1, 2, 4] {
            if mask & bit != 0 {
                ok &= enabled(bit)?;
            }
        }
        Some(ok)
    }
    pub fn standard(elevation: Option<i32>, admin: impl FnOnce() -> Verdict) -> Verdict {
        match elevation {
            Some(1) => admin().map(|member| !member),
            // TokenElevationTypeFull et Limited (administrateur filtré par UAC).
            Some(2 | 3) => Some(false),
            _ => None,
        }
    }
}

#[cfg(windows)]
mod win;

#[cfg(test)]
mod tests {
    use super::{
        rules::{Value::*, *},
        *,
    };

    fn state(id: &str, values: &[(&str, Value)]) -> &'static str {
        registry(|_, _, name| {
            values
                .iter()
                .find(|(k, _)| *k == name)
                .map_or(Missing, |(_, v)| v.clone())
        })
        .into_iter()
        .find(|s| s.id == id)
        .unwrap()
        .state
    }

    #[test]
    fn absence_et_echec_ne_sont_pas_interchangeables() {
        for (id, expected) in [
            ("uac", "ok"),
            ("remote_desktop", "ok"),
            ("remote_assistance", "ok"),
            ("smartscreen", "ok"),
            ("auto_logon", "ok"),
            ("inactivity_limit", "attention"),
            ("secure_boot", "unknown"),
            ("autoplay", "unknown"),
            ("file_extensions", "unknown"),
            ("windows_update", "unknown"),
        ] {
            assert_eq!(state(id, &[]), expected, "{id}");
        }
        for invalid in [Error, Dword(999999), Text("invalid".into())] {
            for s in registry(|_, _, _| invalid.clone()) {
                assert_eq!(s.state, "unknown", "{}", s.id);
            }
        }
    }

    #[test]
    fn valeurs_explicites() {
        for (id, key, good, bad) in [
            ("uac", "EnableLUA", Dword(1), Dword(0)),
            ("remote_desktop", "fDenyTSConnections", Dword(1), Dword(0)),
            ("remote_assistance", "fAllowToGetHelp", Dword(0), Dword(1)),
            ("remote_assistance", "fAllowUnsolicited", Dword(0), Dword(1)),
            ("smartscreen", "EnableSmartScreen", Dword(1), Dword(0)),
            (
                "smartscreen",
                "SmartScreenEnabled",
                Text("Warn".into()),
                Text("Off".into()),
            ),
            (
                "smartscreen",
                "SmartScreenEnabled",
                Text("RequireAdmin".into()),
                Text("off".into()),
            ),
            (
                "auto_logon",
                "AutoAdminLogon",
                Text("0".into()),
                Text("1".into()),
            ),
            (
                "inactivity_limit",
                "InactivityTimeoutSecs",
                Dword(599940),
                Dword(0),
            ),
            ("secure_boot", "UEFISecureBootEnabled", Dword(1), Dword(0)),
            ("autoplay", "DisableAutoplay", Dword(1), Dword(0)),
            ("file_extensions", "HideFileExt", Dword(0), Dword(1)),
        ] {
            for (value, expected) in [(good, "ok"), (bad, "attention"), (Error, "unknown")] {
                assert_eq!(state(id, &[(key, value)]), expected, "{key}");
            }
        }
        assert_eq!(
            state(
                "remote_assistance",
                &[("fAllowToGetHelp", Dword(1)), ("fAllowUnsolicited", Error)]
            ),
            "unknown"
        );
        assert_eq!(
            state(
                "inactivity_limit",
                &[("InactivityTimeoutSecs", Dword(599941))]
            ),
            "unknown"
        );
    }

    #[test]
    fn priorite_des_strategies() {
        for (policy, expected) in [
            (Dword(1), "ok"),
            (Missing, "attention"),
            (Error, "unknown"),
            (Dword(3), "unknown"),
        ] {
            let settings = registry(|_, key, name| match (key, name) {
                (SMART, _) | (TERMINAL, "fDenyTSConnections") => policy.clone(),
                (_, "SmartScreenEnabled") => Text("Off".into()),
                (_, "fDenyTSConnections") => Dword(0),
                _ => Missing,
            });
            for id in ["smartscreen", "remote_desktop"] {
                assert_eq!(
                    settings.iter().find(|s| s.id == id).unwrap().state,
                    expected
                );
            }
        }
        for (machine, user, expected) in [
            (Dword(0xff), Error, "ok"),
            (Dword(0x91), Dword(0xff), "attention"),
            (Missing, Dword(4), "ok"),
            (Error, Dword(4), "unknown"),
            (Missing, Error, "unknown"),
        ] {
            let settings = registry(|hkcu, _, name| match name {
                "NoDriveTypeAutoRun" if hkcu => user.clone(),
                "NoDriveTypeAutoRun" => machine.clone(),
                "DisableAutoplay" => Dword(0),
                _ => Missing,
            });
            assert_eq!(
                settings.iter().find(|s| s.id == "autoplay").unwrap().state,
                expected
            );
        }
    }

    #[test]
    fn mises_a_jour() {
        let baseline = [
            ("NoAutoUpdate", Missing),
            ("Start", Dword(3)),
            ("PausedQualityStatus", Dword(0)),
            ("PausedFeatureStatus", Dword(2)),
        ];
        assert_eq!(state("windows_update", &baseline), "ok");
        for (index, blocked) in [1, 4, 1, 1].into_iter().enumerate() {
            let mut values = baseline.clone();
            for (value, expected) in [
                (Dword(blocked), "attention"),
                (Error, "unknown"),
                (Dword(9), "unknown"),
            ] {
                values[index].1 = value;
                assert_eq!(state("windows_update", &values), expected);
            }
        }
    }

    #[test]
    fn fournisseurs_windows() {
        for (v, result) in [
            (None, None),
            (Some(0), Some(false)),
            (Some(1), Some(true)),
            (Some(9), None),
        ] {
            assert_eq!(protection(v), result);
            assert_eq!(pua(v, Some(true)), result);
        }
        assert_eq!(protection(Some(2)), None);
        assert_eq!(pua(Some(2), Some(true)), Some(false));
        assert_eq!(pua(Some(1), Some(false)), Some(false));
        assert_eq!(pua(Some(1), None), None);
        assert_eq!(smb(Some(2), Some(3)), Some(true));
        assert_eq!(smb(Some(1), Some(2)), Some(false));
        assert_eq!(smb(Some(1), None), None);
        assert_eq!(smb(Some(4), Some(2)), None);
        assert_eq!(memory(Some(&[1, 2])), Some(true));
        assert_eq!(memory(Some(&[1, 3])), Some(false));
        assert_eq!(memory(None), None);
        for mask in [None, Some(0), Some(8)] {
            assert_eq!(firewall(mask, |_| Some(true)), None);
        }
        assert_eq!(firewall(Some(5), |bit| Some(bit != 2)), Some(true));
        assert_eq!(firewall(Some(7), |bit| Some(bit != 2)), Some(false));
        assert_eq!(firewall(Some(3), |bit| (bit == 1).then_some(false)), None);
        for elevated in [2, 3] {
            assert_eq!(standard(Some(elevated), || panic!()), Some(false));
        }
        for member in [None, Some(true), Some(false)] {
            assert_eq!(standard(Some(1), || member), member.map(|m| !m));
        }
        assert_eq!(standard(None, || Some(false)), None);
    }

    #[test]
    fn destinations_fermees() {
        for id in [
            "",
            "ms-settings:windowsupdate",
            "../control.exe",
            "uac\0",
            "accounts /name x",
        ] {
            assert!(panel(id).is_none());
        }
        for id in registry(|_, _, _| Missing)
            .iter()
            .filter_map(|s| s.panel)
            .chain(["encryption", "features", "accounts", "firewall"])
        {
            match panel(id).unwrap() {
                Panel::Uri(s) => {
                    assert!(s.starts_with("ms-settings:") || s.starts_with("windowsdefender://"))
                }
                Panel::System(exe, args) => {
                    assert!(exe.ends_with(".exe"));
                    assert!(args.len() <= 2);
                }
            }
        }
        #[cfg(not(windows))]
        assert_eq!(open("accounts"), Err(PlatformError::Unsupported));
    }
}
