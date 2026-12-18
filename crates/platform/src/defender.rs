//! Analyse antivirus rapide par Microsoft Defender (`MpCmdRun.exe`, outil officiel de Windows).
//! CleanPeak ne cherche aucun malware lui-même : il lance Defender, attend, puis relit ce que
//! Defender a détecté. Le code de sortie seul ne suffit pas : 0 = « rien, ou tout a été traité » ;
//! 2 = « menace non traitée, ou erreur » (documentation Microsoft).
#![cfg_attr(not(windows), allow(dead_code))]
use crate::security::{as_list, parse_json};
use crate::types::{DefenderScan, DefenderThreat, PlatformError};
use serde_json::Value;
use std::sync::atomic::AtomicBool;

/// Détections connues de Defender, avec leur date (s) et si la menace est toujours active.
const Q_THREATS: &str = "$a=@{};Get-MpThreat | ForEach-Object { $a[[string]$_.ThreatID]=$_ };@(Get-MpThreatDetection | ForEach-Object { $t=$a[[string]$_.ThreatID]; [pscustomobject]@{ Name=$t.ThreatName; Active=$t.IsActive; At=[DateTimeOffset]::new($_.InitialDetectionTime).ToUnixTimeSeconds() } }) | ConvertTo-Json -Compress";

/// Menaces à montrer : toujours actives, ou détectées depuis le début de CETTE analyse.
pub(crate) fn parse_threats(out: &str, since: i64) -> Result<Vec<DefenderThreat>, String> {
    let mut list = vec![];
    for v in as_list(parse_json(out)?) {
        // État absent (menace purgée de l'historique) : supposée active, jamais « traitée ».
        let active = v.get("Active").and_then(Value::as_bool).unwrap_or(true);
        let at = v
            .get("At")
            .and_then(Value::as_i64)
            .ok_or("détection sans date")?;
        if !active && at < since {
            continue;
        }
        let threat = DefenderThreat {
            name: v
                .get("Name")
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
                .unwrap_or("menace sans nom")
                .to_string(),
            active,
        };
        if !list.contains(&threat) {
            list.push(threat);
        }
    }
    Ok(list)
}

/// Conclusion honnête à partir du code de sortie et des menaces relues.
pub(crate) fn conclude(
    code: Option<i32>,
    threats: Vec<DefenderThreat>,
) -> Result<DefenderScan, String> {
    match code {
        Some(0) => {}
        // Code 2 sans menace active : c'est une erreur d'analyse, pas un PC sain.
        Some(2) if threats.iter().any(|t| t.active) => {}
        Some(c) => {
            return Err(format!(
                "Microsoft Defender n'a pas terminé l'analyse (code {c}) : ouvrez Sécurité Windows"
            ))
        }
        None => return Err("l'analyse de Microsoft Defender a été interrompue".into()),
    }
    Ok(DefenderScan {
        cancelled: false,
        threats,
    })
}

/// Lance une analyse rapide et attend la fin (quelques minutes). `cancel` l'arrête.
pub fn quick_scan(cancel: &AtomicBool) -> Result<DefenderScan, PlatformError> {
    #[cfg(windows)]
    {
        win::quick_scan(cancel)
    }
    #[cfg(not(windows))]
    {
        let _ = cancel;
        Err(PlatformError::Unsupported)
    }
}

#[cfg(windows)]
mod win {
    use super::*;
    use crate::roots::known_folder;
    use std::os::windows::process::CommandExt;
    use std::path::PathBuf;
    use std::process::{Command, Stdio};
    use std::sync::atomic::Ordering;
    use std::time::{Duration, Instant};
    use windows_sys::Win32::UI::Shell::{FOLDERID_ProgramData, FOLDERID_ProgramFiles};

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const MAX: Duration = Duration::from_secs(2 * 3600);

    /// Version la plus récente de la plateforme Defender, sinon celle livrée avec Windows.
    fn tool() -> Option<PathBuf> {
        let exe = "MpCmdRun.exe";
        let platform = known_folder(&FOLDERID_ProgramData)
            .map(|p| p.join(r"Microsoft\Windows Defender\Platform"));
        let mut versions: Vec<(Vec<u32>, PathBuf)> = platform
            .and_then(|p| std::fs::read_dir(p).ok())
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|e| {
                let n = e.file_name().to_str()?.to_owned();
                let v = n
                    .split(['.', '-'])
                    .map(|x| x.parse().unwrap_or(0))
                    .collect();
                Some((v, e.path().join(exe)))
            })
            .filter(|(_, p)| p.is_file())
            .collect();
        versions.sort();
        versions.pop().map(|(_, p)| p).or_else(|| {
            known_folder(&FOLDERID_ProgramFiles)
                .map(|p| p.join("Windows Defender").join(exe))
                .filter(|p| p.is_file())
        })
    }

    pub(super) fn quick_scan(cancel: &AtomicBool) -> Result<DefenderScan, PlatformError> {
        let failed = PlatformError::Failed;
        let exe = tool()
            .ok_or_else(|| failed("Microsoft Defender n'est pas installé sur ce PC".into()))?;
        let run = |args: &[&str]| {
            Command::new(&exe)
                .args(args)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| failed(format!("lancement de Microsoft Defender impossible : {e}")))
        };
        let since = cleanpeak_core::model::now_secs();
        let started = Instant::now();
        let mut child = run(&["-Scan", "-ScanType", "1"])?;
        let code = loop {
            match child.try_wait() {
                Ok(Some(st)) => break st.code(),
                Ok(None) => {}
                Err(e) => return Err(failed(format!("suivi de l'analyse impossible : {e}"))),
            }
            let stop = cancel.load(Ordering::Relaxed);
            if stop || started.elapsed() > MAX {
                // Demande d'arrêt au service, puis fin de l'outil qui l'attendait.
                let asked = run(&["-Scan", "-Cancel"]).and_then(|mut c| {
                    c.wait()
                        .map_err(|e| failed(format!("arrêt de l'analyse impossible : {e}")))
                });
                let killed = child.kill().and_then(|_| child.wait());
                asked?;
                killed.map_err(|e| failed(format!("arrêt de l'analyse impossible : {e}")))?;
                if stop {
                    return Ok(DefenderScan {
                        cancelled: true,
                        threats: vec![],
                    });
                }
                return Err(failed(
                    "analyse trop longue : arrêtée après deux heures".into(),
                ));
            }
            std::thread::sleep(Duration::from_millis(300));
        };
        let out = crate::security::win::run(Q_THREATS)
            .map_err(|e| failed(format!("résultat de Defender illisible : {e}")))?;
        parse_threats(&out, since)
            .and_then(|t| conclude(code, t))
            .map_err(failed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn t(name: &str, active: bool) -> DefenderThreat {
        DefenderThreat {
            name: name.into(),
            active,
        }
    }

    #[test]
    fn menaces_actives_ou_nouvelles_seulement() {
        let out = r#"[{"Name":"Ancienne","Active":false,"At":10},{"Name":"Active","Active":true,"At":10},{"Name":"Neuve","Active":false,"At":200},{"Name":null,"Active":null,"At":5},{"Name":"Active","Active":true,"At":11}]"#;
        assert_eq!(
            parse_threats(out, 100).unwrap(),
            vec![
                t("Active", true),
                t("Neuve", false),
                t("menace sans nom", true)
            ]
        );
        assert_eq!(parse_threats("", 0).unwrap(), vec![]);
        // Un objet seul (PowerShell ne rend pas toujours un tableau).
        assert_eq!(
            parse_threats(r#"{"Name":"X","Active":true,"At":1}"#, 0).unwrap(),
            vec![t("X", true)]
        );
        assert!(parse_threats("pas du json", 0).is_err());
        assert!(parse_threats(r#"{"Name":"X","Active":true}"#, 0).is_err());
    }

    #[test]
    fn un_echec_n_est_jamais_un_pc_sain() {
        assert!(conclude(Some(0), vec![]).unwrap().threats.is_empty());
        assert!(conclude(Some(2), vec![t("X", true)]).is_ok());
        assert!(conclude(Some(2), vec![]).is_err());
        assert!(conclude(Some(2), vec![t("X", false)]).is_err());
        assert!(conclude(Some(-2), vec![]).is_err());
        assert!(conclude(None, vec![]).is_err());
    }
}
