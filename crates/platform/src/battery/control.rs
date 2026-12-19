//! Politique pure. Un état proposé ne devient courant qu'après acquittement du pilote.
use super::{Battery, Cell, PlatformError};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Provider {
    Asus,
    Dell,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Capability {
    Native,
    StopOnly,
    Suspend,
    None,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Controls {
    pub provider: Provider,
    pub starts: Vec<u8>,
    pub stops: Vec<u8>,
    pub gap: u8,
    pub current: Option<Setting>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Setting {
    Ceiling(u8),
    Custom { start: u8, stop: u8 },
    Standard,
    Other,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Plan {
    pub provider: Provider,
    pub model: String,
    pub start: Option<u8>,
    pub stop: u8,
    pub once: bool,
    pub holding: bool,
}

fn invalid() -> PlatformError {
    PlatformError::Failed("seuils ou modèle de batterie incompatibles".into())
}

impl Controls {
    pub(super) fn asus() -> Self {
        Self {
            provider: Provider::Asus,
            starts: (60..=95).collect(),
            stops: vec![60, 80, 100],
            gap: 5,
            current: None,
        }
    }
    pub fn validate(&self, p: &Plan) -> Result<(), PlatformError> {
        if self.provider != p.provider
            || !self.stops.contains(&p.stop)
            || (p.once && p.stop == 100)
            || (p.holding && (p.start.is_none() || p.provider != Provider::Asus))
        {
            return Err(invalid());
        }
        match p.start {
            Some(x) if self.starts.contains(&x) && p.stop.saturating_sub(x) >= self.gap => Ok(()),
            None if p.provider == Provider::Asus && p.stop < 100 => Ok(()),
            _ => Err(invalid()),
        }
    }
    pub fn off(&self) -> Setting {
        match self.provider {
            Provider::Asus => Setting::Ceiling(100),
            Provider::Dell => Setting::Standard,
        }
    }
}

impl Plan {
    /// L'ancien choix était réservé à ASUS. Ne jamais le transférer à un autre fournisseur.
    pub fn legacy(stop: u8, once: bool) -> Result<Option<Self>, PlatformError> {
        if stop == 100 {
            return Ok(None);
        }
        let p = Self {
            provider: Provider::Asus,
            model: String::new(),
            start: None,
            stop,
            once,
            holding: false,
        };
        Controls::asus().validate(&p)?;
        Ok(Some(p))
    }

    pub fn target(&self) -> Setting {
        match self.provider {
            Provider::Asus => Setting::Ceiling(if self.once {
                100
            } else if self.holding {
                60
            } else {
                self.stop
            }),
            Provider::Dell if self.once => Setting::Standard,
            Provider::Dell => Setting::Custom {
                start: self.start.unwrap_or_default(),
                stop: self.stop,
            },
        }
    }

    pub fn check(&self, b: &Battery) -> Result<(), PlatformError> {
        let c = b.controls.as_ref().ok_or(PlatformError::Unsupported)?;
        c.validate(self)?;
        if b.model.as_deref() != Some(&self.model)
            && !(self.model.is_empty() && self.provider == Provider::Asus && self.start.is_none())
        {
            return Err(invalid());
        }
        Ok(())
    }

    /// Une commande explicite autorise la prise en main. Le suivi, lui, ne lutte
    /// jamais contre un réglage externe. Une reprise de veille réarme RSOC une fois.
    pub fn step(
        &self,
        b: &Battery,
        explicit: bool,
        rearm: bool,
    ) -> Result<(Self, Option<Setting>), PlatformError> {
        self.check(b)?;
        let current = b.controls.as_ref().and_then(|c| c.current);
        if !explicit && current.is_some_and(|s| s != self.target()) {
            return Err(PlatformError::Failed(
                "réglage Dell modifié ailleurs, suivi interrompu".into(),
            ));
        }
        let [Cell {
            on_ac: Some(ac),
            percent: Some(level),
            charging,
            ..
        }] = b.cells.as_slice()
        else {
            return Err(PlatformError::Failed(
                "niveau ou alimentation indéterminé".into(),
            ));
        };
        let mut next = self.clone();
        if next.model.is_empty() {
            next.model = b.model.clone().ok_or_else(invalid)?;
        }
        if !explicit
            && !rearm
            && *ac
            && *charging == Some(true)
            && (self.holding || self.start.is_none())
            && matches!(self.target(), Setting::Ceiling(y) if *level > y)
        {
            return Err(PlatformError::Failed(
                "charge au-dessus du plafond, vérifiez MyASUS".into(),
            ));
        }
        if self.once && (*level == 100 || (*level == 99 && *ac && *charging == Some(false))) {
            next.once = false;
        }
        if self.provider == Provider::Asus && !next.once {
            if let Some(x) = self.start {
                if *level <= x {
                    next.holding = false
                } else if *level >= self.stop {
                    next.holding = true
                }
            }
        }
        let target = next.target();
        let write = match current {
            Some(actual) => actual != target,
            None => explicit || rearm || self.target() != target,
        };
        Ok((next, write.then_some(target)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::battery::LimitSupport;
    fn laptop(level: u8) -> Battery {
        Battery {
            cells: vec![Cell {
                percent: Some(level),
                on_ac: Some(true),
                charging: Some(false),
                ..Cell::default()
            }],
            maker: Some("ASUS".into()),
            model: Some("A".into()),
            limit: LimitSupport::Available,
            asus_issue: None,
            detail: None,
            capability: Capability::StopOnly,
            controls: Some(Controls::asus()),
        }
    }
    fn plan() -> Plan {
        Plan {
            provider: Provider::Asus,
            model: "A".into(),
            start: Some(65),
            stop: 80,
            once: false,
            holding: false,
        }
    }
    #[test]
    fn hysteresis_debranchement_redemarrage_et_veille() {
        let mut p = plan();
        for (level, ac, rearm, want) in [
            (70, true, true, Some(80)),
            (79, true, false, None),
            (80, true, false, Some(60)),
            (80, true, false, None),
            (73, true, false, None),
            (73, true, true, Some(60)),
            (66, false, false, None),
            (65, false, false, Some(80)),
            (61, false, false, None),
            (67, true, false, None),
            (81, true, false, Some(60)),
        ] {
            let mut b = laptop(level);
            b.cells[0].on_ac = Some(ac);
            let (next, action) = p.step(&b, false, rearm).unwrap();
            assert_eq!(action, want.map(Setting::Ceiling));
            p = serde_json::from_str(&serde_json::to_string(&next).unwrap()).unwrap();
        }
    }
    #[test]
    fn refus_et_incertitudes_ne_valident_aucune_transition() {
        let p = plan();
        let mut b = laptop(80);
        let (proposed, _) = p.step(&b, false, false).unwrap();
        assert!(proposed.holding && !p.holding);
        b.cells[0].charging = Some(true);
        assert!(proposed.step(&b, false, false).is_err());
        b.cells[0].percent = None;
        assert!(p.step(&b, false, false).is_err());
        b.cells.push(Cell::default());
        assert!(p.step(&b, true, false).is_err());
        assert!(p
            .step(
                &Battery {
                    model: Some("B".into()),
                    ..laptop(80)
                },
                false,
                true
            )
            .is_err());
    }
    #[test]
    fn charge_unique_et_migration() {
        assert_eq!(Plan::legacy(100, false).unwrap(), None);
        for stop in [60, 80] {
            let fixed = Plan::legacy(stop, true).unwrap().unwrap();
            assert_eq!(fixed.start, None);
            assert_eq!(
                fixed.step(&laptop(75), false, true).unwrap().1,
                Some(Setting::Ceiling(100))
            );
            assert_eq!(
                fixed.step(&laptop(100), false, false).unwrap().1,
                Some(Setting::Ceiling(stop))
            );
        }
        let p = Plan {
            once: true,
            ..plan()
        };
        let (next, write) = p.step(&laptop(100), false, false).unwrap();
        assert!(next.holding && !next.once);
        assert_eq!(write, Some(Setting::Ceiling(60)));
        assert_eq!(next.step(&laptop(98), false, false).unwrap().1, None);
    }
    #[test]
    fn bornes_et_ecart() {
        for (x, y) in [
            (59, 80),
            (76, 80),
            (65, 60),
            (70, 90),
            (95, 101),
            (100, 100),
        ] {
            assert!(Controls::asus()
                .validate(&Plan {
                    start: Some(x),
                    stop: y,
                    ..plan()
                })
                .is_err());
        }
        assert!(Controls::asus()
            .validate(&Plan {
                start: Some(95),
                stop: 100,
                ..plan()
            })
            .is_ok());
    }
}
