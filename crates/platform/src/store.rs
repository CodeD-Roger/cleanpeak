//! Applications du Microsoft Store (paquets MSIX) de l'utilisateur : liste et retrait par les commandes
//! officielles de Windows (`Get-AppxPackage`, `Remove-AppxPackage`). Composants de Windows, cadres
//! d'exécution et paquets non retirables ne sont jamais listés.
#![cfg_attr(not(windows), allow(dead_code))]
use crate::security::{as_list, parse_json};
use crate::types::{AppSource, InstalledApp, PlatformError};
use serde_json::Value;

/// Le nom lisible vient du menu Démarrer : un paquet absent du menu n'est pas une application.
const Q_LIST: &str = "$n=@{};Get-StartApps | Where-Object { $_.AppID -like '*!*' } | ForEach-Object { $k=($_.AppID -split '!')[0]; if(-not $n.ContainsKey($k)){ $n[$k]=$_.Name } };@(Get-AppxPackage | Where-Object { $n[$_.PackageFamilyName] -and -not $_.IsFramework -and -not $_.NonRemovable -and $_.SignatureKind -ne 'System' } | ForEach-Object { [pscustomobject]@{ Id=$_.PackageFullName; Name=$n[$_.PackageFamilyName]; Publisher=$_.Publisher; Version=[string]$_.Version } }) | ConvertTo-Json -Compress";
const Q_REMOVE: &str = "$p=Get-AppxPackage | Where-Object { $_.PackageFullName -ceq $env:CP_ID -and -not $_.NonRemovable -and $_.SignatureKind -ne 'System' }; if(-not $p){throw 'application absente ou protégée par Windows'}; $p | Remove-AppxPackage; if(Get-AppxPackage | Where-Object { $_.PackageFullName -ceq $env:CP_ID }){'present'}else{'removed'}";

/// `CN=Éditeur, O=…` → `Éditeur` ; un identifiant de compte (GUID) n'est pas un nom.
fn publisher(dn: &str) -> Option<String> {
    let cn = dn.strip_prefix("CN=")?;
    let name = match cn.strip_prefix('"') {
        Some(q) => q.split('"').next()?,
        None => cn.split(',').next()?,
    }
    .trim();
    let guid = name.len() == 36 && name.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-');
    (!name.is_empty() && !guid).then(|| name.to_string())
}

fn parse(out: &str) -> Result<Vec<InstalledApp>, String> {
    as_list(parse_json(out)?)
        .iter()
        .map(|v| {
            let text = |k: &str| {
                v.get(k)
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
            };
            Ok(InstalledApp {
                id: format!("store:{}", text("Id").ok_or("paquet sans identifiant")?),
                name: text("Name").ok_or("paquet sans nom")?.to_string(),
                publisher: text("Publisher").and_then(publisher),
                version: text("Version").map(str::to_string),
                install_date: None,
                estimated_size: None,
                source: AppSource::Store,
                uninstall_blocked: None,
            })
        })
        .collect()
}

pub fn list() -> Result<Vec<InstalledApp>, PlatformError> {
    #[cfg(windows)]
    {
        crate::security::win::run_with(Q_LIST, &[], std::time::Duration::from_secs(45))
            .and_then(|o| parse(&o))
            .map_err(|e| PlatformError::Failed(format!("applications du Store illisibles : {e}")))
    }
    #[cfg(not(windows))]
    {
        Err(PlatformError::Unsupported)
    }
}

/// Retire un paquet pour l'utilisateur courant. `Ok(true)` : Windows ne le liste plus.
pub(crate) fn remove(package: &str) -> Result<bool, PlatformError> {
    #[cfg(windows)]
    {
        let data = [("CP_ID", package)];
        crate::security::win::run_with(Q_REMOVE, &data, std::time::Duration::from_secs(300))
            .map(|o| o.trim().ends_with("removed"))
            .map_err(|e| {
                PlatformError::Failed(format!("Windows n'a pas retiré l'application : {e}"))
            })
    }
    #[cfg(not(windows))]
    {
        let _ = package;
        Err(PlatformError::Unsupported)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paquets_lus() {
        let l = parse(r#"{"Id":"Ed.App_1.2.0.0_x64__abc","Name":"Appli","Publisher":"CN=Éditeur, O=Ed, C=FR","Version":"1.2.0.0"}"#).unwrap();
        assert_eq!(l[0].id, "store:Ed.App_1.2.0.0_x64__abc");
        assert_eq!(l[0].publisher.as_deref(), Some("Éditeur"));
        assert!(parse("").unwrap().is_empty());
        assert!(parse(r#"{"Id":"x"}"#).is_err());
        assert_eq!(publisher("CN=24803D75-212C-471A-BC57-9EF86AB91435"), None);
        assert_eq!(
            publisher(r#"CN="Ed, Inc.", C=US"#).as_deref(),
            Some("Ed, Inc.")
        );
    }

    #[cfg(windows)]
    #[test]
    fn lecture_reelle_et_refus() {
        if let Ok(l) = list() {
            assert!(l.iter().all(|a| a.id.starts_with("store:")));
        }
        assert!(remove("Absent_1.0.0.0_x64__zzz").is_err());
    }
}
