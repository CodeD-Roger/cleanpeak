use super::Result;
use serde::Serialize;

#[derive(Clone, Debug, Serialize)]
pub struct Location {
    pub id: String,
    pub label: String,
    #[serde(skip)]
    pub value: String,
}
#[derive(Debug, Serialize)]
pub struct Status {
    pub state: &'static str,
    pub observed_since: Option<u64>,
}
impl Status {
    pub fn unknown() -> Self {
        Self {
            state: "unknown",
            observed_since: None,
        }
    }
}
fn state(s: &'static str) -> Status {
    Status {
        state: s,
        observed_since: None,
    }
}
pub fn parse_status(text: &str) -> Status {
    // Reconnaître des champs entiers. « Not connected » ne doit jamais devenir Connected.
    for line in text.lines() {
        let line = line.trim();
        let value = line
            .strip_prefix("Status: ")
            .or_else(|| line.strip_prefix("Connect state: "))
            .or_else(|| {
                line.strip_prefix("VPN")
                    .and_then(|s| s.trim().strip_prefix(':'))
                    .map(str::trim)
            })
            .unwrap_or(line);
        let v = value.to_ascii_lowercase();
        if matches!(
            v.as_str(),
            "disconnected" | "disconnected." | "not connected"
        ) {
            return state("disconnected");
        }
        if matches!(v.as_str(), "connecting" | "reconnecting") {
            return state("connecting");
        }
        if v == "disconnecting" {
            return state("disconnecting");
        }
        if v == "connected" || v.starts_with("connected to ") || v.starts_with("connected: ") {
            return state("connected");
        }
    }
    Status::unknown()
}
fn safe(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 256
        && !value.starts_with(['-', '/'])
        && !value.chars().any(|c| {
            c.is_control() || matches!(c, '/' | '\\' | '"' | '\'' | '`' | '$' | ';' | '|' | '&')
        })
}
fn push(rows: &mut Vec<Location>, label: String, value: String) {
    if safe(&value) && !rows.iter().any(|r| r.value == value) {
        // Identifiant stable opaque, collision traitée par comparaison de l'identifiant complet.
        let id = value
            .as_bytes()
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        rows.push(Location { id, label, value });
    }
}
pub fn select(rows: Vec<Location>, key: &str) -> Result<Location> {
    if key.len() > 512 {
        return Err("Emplacement inconnu".into());
    }
    rows.into_iter()
        .find(|r| r.id == key)
        .ok_or("Emplacement inconnu".into())
}
#[cfg(any(windows, test))]
pub fn profile(label: String, value: String) -> Option<Location> {
    let mut rows = vec![];
    push(&mut rows, label, value);
    rows.pop()
}
pub fn parse_locations(id: &str, text: &str) -> Vec<Location> {
    let mut rows = vec![];
    let mut country = String::new();
    let mut country_name = String::new();
    for line in text.lines() {
        let l = line.trim();
        match id {
            "mullvad" => {
                let Some((name, rest)) = l.split_once(" (") else {
                    continue;
                };
                let Some((code, _)) = rest.split_once(')') else {
                    continue;
                };
                if !code.bytes().all(|b| b.is_ascii_lowercase()) {
                    continue;
                }
                if !line.starts_with(char::is_whitespace) && code.len() == 2 {
                    country = code.into();
                    country_name = name.into();
                    push(&mut rows, name.into(), code.into());
                } else if code.len() == 3 && !country.is_empty() {
                    push(
                        &mut rows,
                        format!("{country_name}, {name}"),
                        format!("{country} {code}"),
                    );
                }
            }
            "pia" => {
                if l.bytes()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
                {
                    push(&mut rows, l.into(), l.into());
                }
            }
            "express" => {
                // La CLI renvoie un nom par ligne. Rejeter en-têtes et diagnostics.
                if !l.is_empty()
                    && !l.ends_with(':')
                    && !l.starts_with(['[', '*'])
                    && !l.contains("error")
                    && !l.contains("Error")
                    && l != "Regions"
                {
                    push(&mut rows, l.into(), l.into());
                }
            }
            "nord" => {
                for name in l.split_whitespace() {
                    if name.bytes().all(|b| b.is_ascii_alphabetic() || b == b'_')
                        && name.contains('_')
                        || name.chars().next().is_some_and(char::is_uppercase)
                            && name.bytes().all(|b| b.is_ascii_alphabetic())
                    {
                        push(&mut rows, name.replace('_', " "), name.into());
                    }
                }
            }
            "proton" => {
                if let Some(code) = l.split_whitespace().last() {
                    if code.len() == 2 && code.bytes().all(|b| b.is_ascii_uppercase()) {
                        push(&mut rows, l.into(), code.into());
                    }
                }
            }
            "ivpn" => {
                let fields: Vec<_> = l.split_whitespace().collect();
                if fields.len() > 3 && matches!(fields[0], "WireGuard" | "OpenVPN") {
                    push(&mut rows, fields[2..].join(" "), fields[1].into());
                }
            }
            "system" if cfg!(target_os = "macos") => {
                // scutil fournit UUID et nom entre guillemets. Jamais de profil PPP non VPN.
                if !l.contains("[VPN:") {
                    continue;
                }
                if let Some(uuid) = l.split_whitespace().find(|s| uuid(s)) {
                    let label = l.split('"').nth(1).unwrap_or(uuid);
                    push(&mut rows, label.into(), uuid.into());
                }
            }
            "system" => {
                // nmcli -t échappe ':' et '\\' dans NAME, UUID reste sans échappement.
                let f: Vec<_> = l.splitn(3, ':').collect();
                if f.len() == 3 && uuid(f[0]) && matches!(f[1], "vpn" | "wireguard") {
                    push(
                        &mut rows,
                        f[2].replace("\\:", ":").replace("\\\\", "\\"),
                        f[0].into(),
                    );
                }
            }
            _ => {}
        }
    }
    rows
}
fn uuid(s: &str) -> bool {
    s.len() == 36
        && s.bytes().enumerate().all(|(i, c)| {
            if [8, 13, 18, 23].contains(&i) {
                c == b'-'
            } else {
                c.is_ascii_hexdigit()
            }
        })
}
#[cfg(any(target_os = "linux", test))]
pub fn network_state(text: &str, uuid: &str) -> Status {
    for l in text.lines() {
        if let Some((id, s)) = l.split_once(':') {
            if id == uuid {
                return state(match s {
                    "activated" => "connected",
                    "activating" => "connecting",
                    "deactivating" => "disconnecting",
                    _ => "unknown",
                });
            }
        }
    }
    state("disconnected")
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn etats_ne_sont_pas_de_sous_chaines() {
        for input in ["Not connected", "Disconnected", "Status: Disconnected"] {
            assert_eq!(parse_status(input).state, "disconnected");
        }
        for input in [
            "VPN : CONNECTED",
            "Connect state: Connected: Paris",
            "Connected to France",
        ] {
            assert_eq!(parse_status(input).state, "connected");
        }
        for input in [
            "Error: previously connected",
            "*Connected",
            "PAUSED",
            "Erreur",
            "",
        ] {
            assert_eq!(parse_status(input).state, "unknown");
        }
    }
    #[test]
    fn villes_lues_et_selection_revalidee() {
        let rows = parse_locations(
            "mullvad",
            "France (fr)\n\tParis (par) @ 1°N\n\t\tfr-par-wg-001\nSweden (se)\n\tMalmo (mma) @ 1°N",
        );
        assert_eq!(rows.len(), 4);
        assert_eq!(rows[1].value, "fr par");
        assert!(select(rows.clone(), "fr par").is_err());
        assert!(select(rows.clone(), &rows[1].id).is_ok());
        assert!(select(vec![], &rows[1].id).is_err());
    }
    #[test]
    fn profils_networkmanager_filtres() {
        let id = "12345678-1234-1234-1234-123456789abc";
        let rows = parse_locations(
            "system",
            &format!("{id}:vpn:Paris\\: maison\n{id}:ethernet:prod"),
        );
        if cfg!(target_os = "linux") {
            assert_eq!(rows.len(), 1);
            assert_eq!(rows[0].label, "Paris: maison");
        }
        assert_eq!(
            network_state(&format!("{id}:activated"), id).state,
            "connected"
        );
        assert_eq!(network_state("", id).state, "disconnected");
    }
    #[test]
    fn arguments_dangereux_refuses() {
        for name in ["--help", "/tmp/x", "a\\b", "a\nb", "a;sh", ""] {
            assert!(profile(name.into(), name.into()).is_none());
        }
    }
}
