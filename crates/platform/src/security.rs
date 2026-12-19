//! État de Windows Security, Defender et pare-feu, en lecture seule.
//!
//! Trois requêtes PowerShell **constantes** (aucune donnée externe interpolée), lancées en
//! parallèle sans fenêtre, chacune limitée à `TIMEOUT`. Aucune ne modifie la configuration
//! ni ne lance d'analyse. Une requête qui échoue (antivirus tiers, droits, Windows Server
//! sans Centre de sécurité) devient une entrée de `errors`, pas un échec global.
//!
//! Le décodage JSON est fait par des fonctions pures, testées hors Windows.
// Hors Windows, la logique pure ne sert qu'aux tests.
#![cfg_attr(not(windows), allow(dead_code))]
use crate::types::{
    AntivirusProduct, DefenderStatus, FirewallProfile, PlatformError, SecurityStatus,
};
use serde_json::Value;

const PRELUDE: &str =
    "$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.Encoding]::UTF8;";
const Q_ANTIVIRUS: &str = "Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntiVirusProduct | Select-Object displayName,productState | ConvertTo-Json -Compress";
const Q_DEFENDER: &str = "Get-MpComputerStatus | Select-Object AntivirusEnabled,RealTimeProtectionEnabled,AntivirusSignatureAge,QuickScanAge,AntivirusSignatureVersion | ConvertTo-Json -Compress";
const Q_FIREWALL: &str =
    "Get-NetFirewallProfile | Select-Object Name,Enabled | ConvertTo-Json -Compress";

/// `ConvertTo-Json` renvoie un objet seul, un tableau, ou rien du tout.
pub(crate) fn as_list(v: Value) -> Vec<Value> {
    match v {
        Value::Array(a) => a,
        Value::Null => Vec::new(),
        other => vec![other],
    }
}

pub(crate) fn parse_json(out: &str) -> Result<Value, String> {
    let t = out.trim().trim_start_matches('\u{feff}');
    if t.is_empty() {
        return Ok(Value::Null);
    }
    serde_json::from_str(t).map_err(|e| format!("réponse illisible : {e}"))
}

/// Booléen PowerShell sous ses différentes formes : `true`, `1`/`0` (énumération
/// `GpoBoolean` sérialisée en entier), `"True"`/`"False"`. Toute autre valeur (dont
/// `2` = NotConfigured) est indéterminée.
fn as_bool(v: Option<&Value>) -> Option<bool> {
    match v? {
        Value::Bool(b) => Some(*b),
        Value::Number(n) => match n.as_u64()? {
            0 => Some(false),
            1 => Some(true),
            _ => None,
        },
        Value::String(s) => match s.trim().to_ascii_lowercase().as_str() {
            "true" | "1" => Some(true),
            "false" | "0" => Some(false),
            _ => None,
        },
        _ => None,
    }
}

/// Âge en jours ; 65535 et au-delà signifient « jamais » ou « inconnu » chez Defender.
fn as_age(v: Option<&Value>) -> Option<u32> {
    let n = v?.as_u64()?;
    u32::try_from(n).ok().filter(|n| *n < 65_535)
}

/// Décodage de `productState` (Centre de sécurité). Convention **non documentée par
/// Microsoft**, établie par la communauté et cohérente avec les valeurs observées
/// (ex. Defender actif à jour = 0x061100 = 397568, désactivé = 0x060100 = 393472) :
/// - quartet `(state >> 12) & 0xF` : 1 = activé, 0 ou 2 = désactivé ; autre valeur → indéterminé,
///   dont 3 (« mis en veille » selon les sources) : ne jamais annoncer une protection active sans
///   certitude (audit Codex E9) ;
/// - quartet `(state >> 4) & 0xF` : 0 = signatures à jour, 1 = périmées ; autre → indéterminé.
pub(crate) fn decode_product_state(state: u64) -> (Option<bool>, Option<bool>) {
    let enabled = match (state >> 12) & 0xF {
        1 => Some(true),
        0 | 2 => Some(false),
        _ => None,
    };
    let up_to_date = match (state >> 4) & 0xF {
        0 => Some(true),
        1 => Some(false),
        _ => None,
    };
    (enabled, up_to_date)
}

pub(crate) fn parse_antivirus(out: &str) -> Result<Vec<AntivirusProduct>, String> {
    as_list(parse_json(out)?)
        .into_iter()
        .map(|item| {
            let name = item
                .get("displayName")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or("produit antivirus sans nom")?
                .to_string();
            let (enabled, up_to_date) = match item.get("productState").and_then(Value::as_u64) {
                Some(s) => decode_product_state(s),
                None => (None, None),
            };
            Ok(AntivirusProduct {
                name,
                enabled,
                up_to_date,
            })
        })
        .collect()
}

pub(crate) fn parse_defender(out: &str) -> Result<DefenderStatus, String> {
    let mut list = as_list(parse_json(out)?);
    if list.len() != 1 || !list[0].is_object() {
        return Err("réponse de Defender inattendue".into());
    }
    let v = list.remove(0);
    Ok(DefenderStatus {
        antivirus_enabled: as_bool(v.get("AntivirusEnabled")),
        realtime_enabled: as_bool(v.get("RealTimeProtectionEnabled")),
        signature_age_days: as_age(v.get("AntivirusSignatureAge")),
        quick_scan_age_days: as_age(v.get("QuickScanAge")),
        signature_version: v
            .get("AntivirusSignatureVersion")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string),
    })
}

pub(crate) fn parse_firewall(out: &str) -> Result<Vec<FirewallProfile>, String> {
    let list = as_list(parse_json(out)?);
    if list.is_empty() {
        return Err("aucun profil de pare-feu renvoyé".into());
    }
    list.into_iter()
        .map(|item| {
            let name = item
                .get("Name")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or("profil de pare-feu sans nom")?
                .to_string();
            Ok(FirewallProfile {
                name,
                enabled: as_bool(item.get("Enabled")),
            })
        })
        .collect()
}

pub fn status() -> Result<SecurityStatus, PlatformError> {
    #[cfg(windows)]
    {
        Ok(win::status())
    }
    #[cfg(not(windows))]
    {
        Err(PlatformError::Unsupported)
    }
}

#[cfg(windows)]
pub(crate) mod win {
    use super::*;
    use std::io::Read;
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};

    const TIMEOUT: Duration = Duration::from_secs(15);
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    fn powershell() -> std::path::PathBuf {
        std::env::var_os("SystemRoot")
            .map(std::path::PathBuf::from)
            .filter(|p| p.is_absolute())
            .unwrap_or_else(|| std::path::PathBuf::from(r"C:\Windows"))
            .join(r"System32\WindowsPowerShell\v1.0\powershell.exe")
    }

    /// Exécute une requête constante ; renvoie la sortie standard, ou un message d'erreur.
    pub(crate) fn run(query: &'static str) -> Result<String, String> {
        run_with(query, &[], TIMEOUT)
    }

    /// Même chose avec des données : elles passent par l'environnement (`$env:CP_…`), jamais dans
    /// le texte de la requête, qui reste constant.
    pub(crate) fn run_with(
        query: &'static str,
        data: &[(&str, &str)],
        timeout: Duration,
    ) -> Result<String, String> {
        let mut cmd = Command::new(powershell());
        cmd.args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
        ])
        .arg(format!("{PRELUDE}{query}"))
        .envs(data.iter().copied());
        let out = capture(cmd, timeout)?;
        if out.code != Some(0) {
            let msg = out
                .stderr
                .lines()
                .map(str::trim)
                .find(|l| !l.is_empty())
                .unwrap_or("code de sortie non nul");
            return Err(msg.chars().take(300).collect());
        }
        Ok(out.stdout)
    }

    pub(crate) struct Captured {
        pub code: Option<i32>,
        pub stdout: String,
        pub stderr: String,
    }

    /// Lance un programme sans fenêtre et lit ses deux sorties ; arrêté au bout de `timeout`.
    pub(crate) fn capture(mut cmd: Command, timeout: Duration) -> Result<Captured, String> {
        use std::os::windows::process::CommandExt;
        let mut child = cmd
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("lancement impossible : {e}"))?;

        let reader = |mut r: Box<dyn Read + Send>| {
            std::thread::spawn(move || {
                let mut buf = Vec::new();
                r.read_to_end(&mut buf).map(|_| buf)
            })
        };
        let out = child.stdout.take().map(|s| reader(Box::new(s)));
        let err = child.stderr.take().map(|s| reader(Box::new(s)));

        let started = Instant::now();
        let exit = loop {
            match child.try_wait() {
                Ok(Some(st)) => break st,
                Ok(None) if started.elapsed() < timeout => {
                    std::thread::sleep(Duration::from_millis(50))
                }
                Ok(None) => {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(format!("délai dépassé ({} s)", timeout.as_secs()));
                }
                Err(e) => return Err(format!("attente du programme impossible : {e}")),
            }
        };
        let collect = |h: Option<std::thread::JoinHandle<std::io::Result<Vec<u8>>>>| {
            h.ok_or_else(|| "flux indisponible".to_string())?
                .join()
                .map_err(|_| "lecture interrompue".to_string())?
                .map(|b| String::from_utf8_lossy(&b).into_owned())
                .map_err(|e| format!("lecture de la sortie impossible : {e}"))
        };
        Ok(Captured {
            code: exit.code(),
            stdout: collect(out)?,
            stderr: collect(err).unwrap_or_default(),
        })
    }

    fn join<T>(h: std::thread::ScopedJoinHandle<'_, Result<T, String>>) -> Result<T, String> {
        h.join().unwrap_or_else(|_| Err("tâche interrompue".into()))
    }

    pub(super) fn status() -> SecurityStatus {
        let (av, def, fw) = std::thread::scope(|s| {
            let av = s.spawn(|| run(Q_ANTIVIRUS).and_then(|o| parse_antivirus(&o)));
            let def = s.spawn(|| run(Q_DEFENDER).and_then(|o| parse_defender(&o)));
            let fw = s.spawn(|| run(Q_FIREWALL).and_then(|o| parse_firewall(&o)));
            (join(av), join(def), join(fw))
        });
        let mut errors = Vec::new();
        let antivirus = av.unwrap_or_else(|e| {
            errors.push(format!("Centre de sécurité (antivirus) : {e}"));
            Vec::new()
        });
        let defender = def
            .map_err(|e| errors.push(format!("Microsoft Defender : {e}")))
            .ok();
        let firewall = fw.unwrap_or_else(|e| {
            errors.push(format!("Pare-feu : {e}"));
            Vec::new()
        });
        SecurityStatus {
            antivirus,
            defender,
            firewall,
            errors,
            checked_at: cleanpeak_core::model::now_secs(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn product_state_usuels() {
        assert_eq!(decode_product_state(397_568), (Some(true), Some(true))); // 0x061100
        assert_eq!(decode_product_state(393_472), (Some(false), Some(true))); // 0x060100
        assert_eq!(decode_product_state(397_584), (Some(true), Some(false))); // 0x061110
        assert_eq!(decode_product_state(266_240), (Some(true), Some(true))); // 0x041000
        assert_eq!(decode_product_state(0x06_31_00), (None, Some(true)));
        assert_eq!(decode_product_state(0x06_51_20), (None, None));
    }

    #[test]
    fn antivirus_objet_seul_ou_tableau() {
        let one = r#"{"displayName":"Windows Defender","productState":397568}"#;
        let a = parse_antivirus(one).unwrap();
        assert_eq!(a.len(), 1);
        assert_eq!(a[0].enabled, Some(true));
        let many = r#"[{"displayName":"Windows Defender","productState":393472},{"displayName":"Bitdefender Antivirus","productState":266240}]"#;
        let a = parse_antivirus(many).unwrap();
        assert_eq!(a.len(), 2);
        assert_eq!(a[0].enabled, Some(false));
        assert_eq!(a[1].name, "Bitdefender Antivirus");
        assert_eq!(parse_antivirus("  \r\n").unwrap(), vec![]);
        let sans_etat = parse_antivirus(r#"{"displayName":"X","productState":null}"#).unwrap();
        assert_eq!(sans_etat[0].enabled, None);
        assert!(parse_antivirus("Get-CimInstance : accès refusé").is_err());
    }

    #[test]
    fn defender() {
        let out = "\u{feff}{\"AntivirusEnabled\":true,\"RealTimeProtectionEnabled\":false,\"AntivirusSignatureAge\":1,\"QuickScanAge\":65535,\"AntivirusSignatureVersion\":\"1.421.1234.0\"}\r\n";
        let d = parse_defender(out).unwrap();
        assert_eq!(d.antivirus_enabled, Some(true));
        assert_eq!(d.realtime_enabled, Some(false));
        assert_eq!(d.signature_age_days, Some(1));
        assert_eq!(d.quick_scan_age_days, None);
        assert_eq!(d.signature_version.as_deref(), Some("1.421.1234.0"));
        assert!(parse_defender("").is_err());
        assert!(parse_defender("[1,2]").is_err());
    }

    #[test]
    fn pare_feu_formes_de_enabled() {
        let out = r#"[{"Name":"Domain","Enabled":1},{"Name":"Private","Enabled":true},{"Name":"Public","Enabled":"False"}]"#;
        let f = parse_firewall(out).unwrap();
        assert_eq!(
            f.iter().map(|p| p.enabled).collect::<Vec<_>>(),
            [Some(true), Some(true), Some(false)]
        );
        let one = parse_firewall(r#"{"Name":"Public","Enabled":0}"#).unwrap();
        assert_eq!(one[0].enabled, Some(false));
        let nc = parse_firewall(r#"{"Name":"Public","Enabled":2}"#).unwrap();
        assert_eq!(nc[0].enabled, None);
        assert!(parse_firewall("").is_err());
    }

    #[cfg(not(windows))]
    #[test]
    fn non_pris_en_charge() {
        assert_eq!(status(), Err(PlatformError::Unsupported));
    }
}
