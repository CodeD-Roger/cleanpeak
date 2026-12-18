//! Raccourcis du menu Démarrer et du Bureau (utilisateur et communs), avec leur cible. Lecture seule.
#![cfg_attr(not(windows), allow(dead_code))]
use crate::security::{as_list, parse_json};
use crate::types::PlatformError;
use cleanpeak_core::leftovers::Shortcut;
use serde_json::Value;

/// Requête constante : `WScript.Shell` lit la cible sans lancer ni résoudre le raccourci.
const QUERY: &str = "$w=New-Object -ComObject WScript.Shell;@('Programs','CommonPrograms','Desktop','CommonDesktopDirectory' | ForEach-Object { [Environment]::GetFolderPath($_) } | Where-Object { $_ } | Select-Object -Unique | ForEach-Object { Get-ChildItem -LiteralPath $_ -Filter *.lnk -Recurse -ErrorAction SilentlyContinue } | ForEach-Object { $p=$_.FullName; try { [pscustomobject]@{ Path=$p; Target=$w.CreateShortcut($p).TargetPath } } catch {} }) | ConvertTo-Json -Compress";

/// Un raccourci sans cible de fichier (application du Store, page web) est ignoré.
fn parse(out: &str) -> Result<Vec<Shortcut>, String> {
    let text = |v: &Value, k: &str| {
        v.get(k)
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty())
            .map(Into::into)
    };
    Ok(as_list(parse_json(out)?)
        .iter()
        .filter_map(|v| {
            Some(Shortcut {
                path: text(v, "Path")?,
                target: text(v, "Target")?,
            })
        })
        .collect())
}

pub fn list() -> Result<Vec<Shortcut>, PlatformError> {
    #[cfg(windows)]
    {
        crate::security::win::run(QUERY)
            .and_then(|o| parse(&o))
            .map_err(|e| PlatformError::Failed(format!("raccourcis illisibles : {e}")))
    }
    #[cfg(not(windows))]
    {
        Err(PlatformError::Unsupported)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_many_none_and_targetless() {
        assert!(parse("").unwrap().is_empty());
        assert_eq!(
            parse(r#"{"Path":"C:\\a.lnk","Target":"C:\\a.exe"}"#)
                .unwrap()
                .len(),
            1
        );
        let l = parse(r#"[{"Path":"C:\\a.lnk","Target":""},{"Path":"C:\\b.lnk","Target":null},{"Path":"C:\\c.lnk","Target":"C:\\c.exe"}]"#).unwrap();
        assert_eq!(l.len(), 1);
        assert!(parse("pas du json").is_err());
    }

    #[cfg(windows)]
    #[test]
    fn real_start_menu_is_readable() {
        assert!(!list().unwrap().is_empty());
    }
}
