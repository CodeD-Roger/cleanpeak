//! Dell Agentless Client Manageability, §§3–4. Aucune valeur issue du WebView
//! ne devient un nom d'attribut ou du texte PowerShell.
use super::{Controls, PlatformError, Provider, Setting};
use serde::Deserialize;

#[derive(Deserialize)]
struct Integer {
    min: u8,
    max: u8,
    step: u8,
    value: u8,
}

impl Integer {
    fn values(&self, low: u8, high: u8) -> Result<Vec<u8>, PlatformError> {
        if self.step == 0 || self.min > self.max || self.max > 100 {
            return Err(invalid());
        }
        let v: Vec<_> = (self.min..=self.max)
            .step_by(self.step.into())
            .filter(|n| (low..=high).contains(n))
            .collect();
        if !v.contains(&self.value) {
            return Err(invalid());
        }
        Ok(v)
    }
}
fn invalid() -> PlatformError {
    PlatformError::Failed("attributs de charge Dell incomplets ou incohérents".into())
}

#[derive(Deserialize)]
struct Attributes {
    mode: String,
    start: Integer,
    stop: Integer,
}
fn decode(json: &str) -> Result<Controls, PlatformError> {
    let a: Attributes = serde_json::from_str(json).map_err(|_| invalid())?;
    let starts = a.start.values(50, 95)?;
    let stops = a.stop.values(55, 100)?;
    let (start, stop) = (a.start.value, a.stop.value);
    if stop.saturating_sub(start) < 5 || a.mode.is_empty() {
        return Err(invalid());
    }
    let current = Some(match a.mode.as_str() {
        "Custom" => Setting::Custom { start, stop },
        "Standard" => Setting::Standard,
        _ => Setting::Other,
    });
    Ok(Controls {
        provider: Provider::Dell,
        starts,
        stops,
        gap: 5,
        current,
    })
}

#[cfg(windows)]
pub(super) fn query(
    write: Option<Setting>,
    expected: Option<Setting>,
) -> Result<Controls, PlatformError> {
    let (mode, start, stop) = match write {
        None => ("", String::new(), String::new()),
        Some(Setting::Standard) => ("Standard", String::new(), String::new()),
        Some(Setting::Custom { start, stop }) => ("Custom", start.to_string(), stop.to_string()),
        _ => return Err(invalid()),
    };
    let (old, x, y) = match expected {
        Some(Setting::Standard) => ("Standard", String::new(), String::new()),
        Some(Setting::Custom { start, stop }) => ("Custom", start.to_string(), stop.to_string()),
        _ => ("", String::new(), String::new()),
    };
    let out = crate::security::win::run_with(
        include_str!("dell.ps1"),
        &[
            ("CP_MODE", mode),
            ("CP_START", &start),
            ("CP_STOP", &stop),
            ("CP_EXPECT", old),
            ("CP_OLD_START", &x),
            ("CP_OLD_STOP", &y),
        ],
        std::time::Duration::from_secs(12),
    )
    .map_err(PlatformError::Failed)?;
    let c = decode(out.trim())?;
    if write.is_some() && c.current != write {
        return Err(PlatformError::Failed(
            "le BIOS Dell ne confirme pas la modification".into(),
        ));
    }
    Ok(c)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::battery::{Battery, Capability, Cell, LimitSupport, Plan};
    const DATA: &str = r#"{"mode":"Custom","start":{"min":45,"max":95,"step":5,"value":65},"stop":{"min":55,"max":100,"step":1,"value":80}}"#;
    #[test]
    fn attributs_bios_pas_et_plages() {
        let c = decode(DATA).unwrap();
        assert_eq!(c.starts, (50..=95).step_by(5).collect::<Vec<_>>());
        assert_eq!(
            c.current,
            Some(Setting::Custom {
                start: 65,
                stop: 80
            })
        );
        for bad in [
            DATA.replace(":5,", ":0,"),
            DATA.replace(":65", ":66"),
            DATA.replace(":80", ":69"),
            DATA.replace(":80", ":101"),
        ] {
            assert!(decode(&bad).is_err());
        }
    }
    #[test]
    fn natif_charge_unique_et_conflit() {
        let mut b = Battery {
            cells: vec![Cell {
                percent: Some(75),
                on_ac: Some(true),
                ..Cell::default()
            }],
            maker: Some("Dell Inc.".into()),
            model: Some("D".into()),
            limit: LimitSupport::Available,
            asus_issue: None,
            detail: None,
            capability: Capability::Native,
            controls: Some(decode(DATA).unwrap()),
        };
        let mut p = Plan {
            provider: Provider::Dell,
            model: "D".into(),
            start: Some(65),
            stop: 80,
            once: false,
            holding: false,
        };
        assert_eq!(p.step(&b, false, true).unwrap().1, None);
        p.once = true;
        assert_eq!(p.step(&b, true, false).unwrap().1, Some(Setting::Standard));
        assert!(p.step(&b, false, false).is_err());
        b.controls = Some(decode(&DATA.replace("Custom", "Standard")).unwrap());
        b.cells[0].percent = Some(100);
        assert_eq!(
            p.step(&b, false, false).unwrap().1,
            Some(Setting::Custom {
                start: 65,
                stop: 80
            })
        );
        for x in [49, 61, 80, 96] {
            p.start = Some(x);
            assert!(p.step(&b, true, false).is_err());
        }
    }
}
