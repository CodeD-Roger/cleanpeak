//! Inventaire des applications installées, en lecture seule, depuis les clés `Uninstall` du
//! registre (HKLM 64 bits, HKLM 32 bits, HKCU). Rien n'est lancé ici : voir `uninstall`. Pas de WMI `Win32_Product` (lent, et
//! déclenche une vérification MSI de chaque produit).
//!
//! La logique de filtrage et de conversion est dans des fonctions pures sur une représentation
//! neutre des valeurs (`RegVal`), testées hors Windows.
// Hors Windows, la logique pure ne sert qu'aux tests.
#![cfg_attr(not(windows), allow(dead_code))]
use crate::types::{AppSource, InstalledApp, PlatformError};
use cleanpeak_core::leftovers::AppIdentity;
use std::collections::{HashMap, HashSet};

/// Valeur de registre, indépendante de `winreg` (partagée avec `startup`).
#[derive(Clone, Debug, PartialEq)]
pub(crate) enum RegVal {
    Str(String),
    Dword(u32),
    Qword(u64),
    Binary(Vec<u8>),
    Other,
}

/// Valeurs d'une clé, par nom (le registre est insensible à la casse : noms en minuscules).
pub(crate) type RegValues = HashMap<String, RegVal>;

pub(crate) const UNINSTALL: &str = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall";

pub(crate) fn get_str<'a>(v: &'a RegValues, name: &str) -> Option<&'a str> {
    match v.get(&name.to_ascii_lowercase()) {
        Some(RegVal::Str(s)) => Some(s.trim()).filter(|s| !s.is_empty()),
        _ => None,
    }
}

pub(crate) fn get_u64(v: &RegValues, name: &str) -> Option<u64> {
    match v.get(&name.to_ascii_lowercase()) {
        Some(RegVal::Dword(d)) => Some(u64::from(*d)),
        Some(RegVal::Qword(q)) => Some(*q),
        Some(RegVal::Str(s)) => s.trim().parse().ok(),
        _ => None,
    }
}

fn source_key(source: AppSource) -> &'static str {
    match source {
        AppSource::MachineX64 => "machine_x64",
        AppSource::MachineX86 => "machine_x86",
        AppSource::User => "user",
        AppSource::Store => "store",
    }
}

/// Convertit une sous-clé `Uninstall` en application, ou `None` si elle doit être masquée :
/// sans `DisplayName`, composant système, mise à jour (`ParentKeyName`, `ReleaseType`).
pub(crate) fn entry_to_app(
    source: AppSource,
    subkey: &str,
    values: &RegValues,
) -> Option<InstalledApp> {
    let name = get_str(values, "DisplayName")?;
    if get_u64(values, "SystemComponent") == Some(1) {
        return None;
    }
    if get_str(values, "ParentKeyName").is_some() {
        return None;
    }
    if let Some(rt) = get_str(values, "ReleaseType") {
        let rt = rt.to_ascii_lowercase();
        if rt.contains("update") || rt.contains("hotfix") {
            return None;
        }
    }
    let install_date = get_str(values, "InstallDate")
        .filter(|d| d.len() == 8 && d.bytes().all(|b| b.is_ascii_digit()))
        .map(str::to_string);
    // `EstimatedSize` est en Ko. Une valeur 0 n'est pas une taille déclarée : `None`.
    let estimated_size = get_u64(values, "EstimatedSize")
        .filter(|k| *k > 0)
        .and_then(|k| k.checked_mul(1024));
    Some(InstalledApp {
        id: format!("{}:{}", source_key(source), subkey),
        name: name.to_string(),
        publisher: get_str(values, "Publisher").map(str::to_string),
        version: get_str(values, "DisplayVersion").map(str::to_string),
        install_date,
        estimated_size,
        source,
        uninstall_blocked: None,
    })
}

/// Dédoublonne par (nom, version, éditeur), sans tenir compte de la casse ; garde la
/// première occurrence (ordre des sources : HKLM 64, HKLM 32, HKCU), puis trie par nom.
pub(crate) fn dedup(apps: Vec<InstalledApp>) -> Vec<InstalledApp> {
    let mut seen = HashSet::new();
    let mut out: Vec<InstalledApp> = apps
        .into_iter()
        .filter(|a| {
            seen.insert((
                a.name.to_lowercase(),
                a.version.as_deref().map(str::to_lowercase),
                a.publisher.as_deref().map(str::to_lowercase),
            ))
        })
        .collect();
    out.sort_by_cached_key(|a| (a.name.to_lowercase(), a.id.clone()));
    out
}

/// Nom, éditeur et dossier déclarés, pour chercher ses restes ou protéger ceux des autres. Les
/// entrées masquées à l'utilisateur (composants système) comptent : leurs dossiers sont occupés.
pub(crate) fn identity(values: &RegValues) -> Option<AppIdentity> {
    Some(AppIdentity {
        name: get_str(values, "DisplayName")?.to_string(),
        publisher: get_str(values, "Publisher").map(str::to_string),
        install_location: get_str(values, "InstallLocation")
            .map(|p| p.trim_matches('"').trim())
            .filter(|p| !p.is_empty())
            .map(Into::into),
    })
}

/// Toutes les applications déclarées à Windows, avec leur identifiant.
pub fn identities() -> Result<Vec<(String, AppIdentity)>, PlatformError> {
    #[cfg(windows)]
    {
        let mut out = vec![];
        win::each(&mut |source, sub, values| {
            if let Some(i) = identity(values) {
                out.push((format!("{}:{sub}", source_key(source)), i));
            }
        })?;
        Ok(out)
    }
    #[cfg(not(windows))]
    {
        Err(PlatformError::Unsupported)
    }
}

pub fn list() -> Result<Vec<InstalledApp>, PlatformError> {
    #[cfg(windows)]
    {
        win::list()
    }
    #[cfg(not(windows))]
    {
        Err(PlatformError::Unsupported)
    }
}

#[cfg(windows)]
pub(crate) mod win {
    use super::*;
    use std::io;
    use winreg::enums::{
        RegType, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY,
    };
    use winreg::types::FromRegValue;
    use winreg::{RegKey, RegValue, HKEY};

    pub(crate) fn convert(v: &RegValue) -> RegVal {
        match v.vtype {
            RegType::REG_SZ | RegType::REG_EXPAND_SZ => {
                String::from_reg_value(v).map_or(RegVal::Other, RegVal::Str)
            }
            RegType::REG_DWORD | RegType::REG_DWORD_BIG_ENDIAN => {
                u32::from_reg_value(v).map_or(RegVal::Other, RegVal::Dword)
            }
            RegType::REG_QWORD => u64::from_reg_value(v).map_or(RegVal::Other, RegVal::Qword),
            RegType::REG_BINARY => RegVal::Binary(v.bytes.to_vec()),
            _ => RegVal::Other,
        }
    }

    /// Toutes les valeurs d'une clé. Une valeur illisible fait échouer la lecture de la clé.
    pub(crate) fn read_values(key: &RegKey) -> io::Result<RegValues> {
        let mut out = RegValues::new();
        for item in key.enum_values() {
            let (name, value) = item?;
            out.insert(name.to_ascii_lowercase(), convert(&value));
        }
        Ok(out)
    }

    /// Ouvre une clé en lecture seule ; `Ok(None)` si elle n'existe pas (cas normal).
    pub(crate) fn open_read(root: HKEY, path: &str, view: u32) -> io::Result<Option<RegKey>> {
        match RegKey::predef(root).open_subkey_with_flags(path, KEY_READ | view) {
            Ok(k) => Ok(Some(k)),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e),
        }
    }

    /// Clé `Uninstall` désignée par un identifiant d'application : (ruche, chemin, vue, sous-clé).
    pub(crate) fn locate(id: &str) -> Option<(HKEY, String, u32, &str)> {
        let (source, sub) = id.split_once(':')?;
        if sub.is_empty() || sub.contains(['\\', '/']) {
            return None;
        }
        let (root, view) = match source {
            "machine_x64" => (HKEY_LOCAL_MACHINE, KEY_WOW64_64KEY),
            "machine_x86" => (HKEY_LOCAL_MACHINE, KEY_WOW64_32KEY),
            "user" => (HKEY_CURRENT_USER, 0),
            _ => return None,
        };
        Some((root, format!(r"{UNINSTALL}\{sub}"), view, sub))
    }

    pub(super) fn list() -> Result<Vec<InstalledApp>, PlatformError> {
        let mut apps = Vec::new();
        each(&mut |source, sub, values| {
            if let Some(mut app) = entry_to_app(source, sub, values) {
                app.uninstall_blocked = crate::uninstall::win::plan_for(sub, values).err();
                apps.push(app);
            }
        })?;
        Ok(dedup(apps))
    }

    /// Parcourt les sous-clés `Uninstall` lisibles des trois sources.
    pub(super) fn each(
        f: &mut dyn FnMut(AppSource, &str, &RegValues),
    ) -> Result<(), PlatformError> {
        let sources = [
            (HKEY_LOCAL_MACHINE, KEY_WOW64_64KEY, AppSource::MachineX64),
            (HKEY_LOCAL_MACHINE, KEY_WOW64_32KEY, AppSource::MachineX86),
            (HKEY_CURRENT_USER, 0, AppSource::User),
        ];
        for (root, view, source) in sources {
            let key = open_read(root, UNINSTALL, view).map_err(|e| {
                PlatformError::Failed(format!(
                    "lecture du registre impossible ({}) : {e}",
                    source_key(source)
                ))
            })?;
            let Some(key) = key else { continue };
            for sub in key.enum_keys() {
                let sub = sub.map_err(|e| {
                    PlatformError::Failed(format!("énumération du registre impossible : {e}"))
                })?;
                // Une sous-clé illisible (droits restreints) est ignorée : elle ne peut pas
                // être décrite, et ne doit pas masquer le reste de l'inventaire.
                let Ok(k) = key.open_subkey_with_flags(&sub, KEY_READ | view) else {
                    continue;
                };
                let Ok(values) = read_values(&k) else {
                    continue;
                };
                f(source, &sub, &values);
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn vals(items: &[(&str, RegVal)]) -> RegValues {
        items
            .iter()
            .map(|(k, v)| (k.to_ascii_lowercase(), v.clone()))
            .collect()
    }

    fn s(x: &str) -> RegVal {
        RegVal::Str(x.into())
    }

    #[test]
    fn application_complete() {
        let v = vals(&[
            ("DisplayName", s("  7-Zip 24.08 (x64) ")),
            ("DisplayVersion", s("24.08")),
            ("Publisher", s("Igor Pavlov")),
            ("InstallDate", s("20241130")),
            ("EstimatedSize", RegVal::Dword(5_000)),
            (
                "UninstallString",
                s(r#""C:\Program Files\7-Zip\Uninstall.exe""#),
            ),
        ]);
        let a = entry_to_app(AppSource::MachineX64, "7-Zip", &v).unwrap();
        assert_eq!(a.id, "machine_x64:7-Zip");
        assert_eq!(a.name, "7-Zip 24.08 (x64)");
        assert_eq!(a.version.as_deref(), Some("24.08"));
        assert_eq!(a.install_date.as_deref(), Some("20241130"));
        assert_eq!(a.estimated_size, Some(5_000 * 1024));
    }

    #[test]
    fn identite_pour_les_restes() {
        let v = vals(&[
            ("DisplayName", s("Truc")),
            ("Publisher", s("Acme")),
            ("InstallLocation", s("\"C:\\Truc\"")),
            ("SystemComponent", RegVal::Dword(1)),
        ]);
        let i = identity(&v).unwrap();
        assert_eq!(i.name, "Truc");
        assert_eq!(i.install_location, Some("C:\\Truc".into()));
        let v = vals(&[("DisplayName", s("Truc")), ("InstallLocation", s(" "))]);
        assert_eq!(identity(&v).unwrap().install_location, None);
        assert!(identity(&vals(&[])).is_none());
    }

    #[test]
    fn entrees_masquees() {
        assert!(entry_to_app(AppSource::User, "x", &vals(&[("Publisher", s("A"))])).is_none());
        assert!(entry_to_app(AppSource::User, "x", &vals(&[("DisplayName", s("  "))])).is_none());
        let base = || vec![("DisplayName", s("Truc"))];
        let mut v = base();
        v.push(("SystemComponent", RegVal::Dword(1)));
        assert!(entry_to_app(AppSource::User, "x", &vals(&v)).is_none());
        let mut v = base();
        v.push(("ParentKeyName", s("OperatingSystem")));
        assert!(entry_to_app(AppSource::User, "x", &vals(&v)).is_none());
        for rt in ["Security Update", "Update Rollup", "Hotfix"] {
            let mut v = base();
            v.push(("ReleaseType", s(rt)));
            assert!(
                entry_to_app(AppSource::User, "x", &vals(&v)).is_none(),
                "{rt}"
            );
        }
        let mut v = base();
        v.push(("SystemComponent", RegVal::Dword(0)));
        assert!(entry_to_app(AppSource::User, "x", &vals(&v)).is_some());
    }

    #[test]
    fn dates_et_tailles_invalides() {
        let v = vals(&[
            ("DisplayName", s("A")),
            ("InstallDate", s("2024-11-30")),
            ("EstimatedSize", RegVal::Dword(0)),
        ]);
        let a = entry_to_app(AppSource::MachineX86, "a", &v).unwrap();
        assert_eq!(a.install_date, None);
        assert_eq!(a.estimated_size, None);
        let v = vals(&[("DisplayName", s("A")), ("InstallDate", s("2024113"))]);
        assert_eq!(
            entry_to_app(AppSource::User, "a", &v).unwrap().install_date,
            None
        );
    }

    #[test]
    fn dedoublonnage() {
        let mk = |src, key: &str, name: &str, ver: &str| {
            entry_to_app(
                src,
                key,
                &vals(&[
                    ("DisplayName", s(name)),
                    ("DisplayVersion", s(ver)),
                    ("Publisher", s("Éditeur")),
                ]),
            )
            .unwrap()
        };
        let out = dedup(vec![
            mk(AppSource::MachineX64, "b", "Beta", "1"),
            mk(AppSource::MachineX86, "b32", "beta", "1"),
            mk(AppSource::User, "b2", "Beta", "2"),
            mk(AppSource::User, "a", "Alpha", "1"),
        ]);
        let ids: Vec<_> = out.iter().map(|a| a.id.as_str()).collect();
        assert_eq!(ids, ["user:a", "machine_x64:b", "user:b2"]);
    }

    #[cfg(not(windows))]
    #[test]
    fn non_pris_en_charge() {
        assert_eq!(list(), Err(PlatformError::Unsupported));
    }
}
