//! Coffre de Windows (Gestionnaire d'identification) pour les clés d'accès données par l'utilisateur :
//! chiffré par Windows, lié à sa session. Ailleurs : rien n'est écrit, l'appelant garde la clé en mémoire.
use crate::types::PlatformError;

pub const AVAILABLE: bool = cfg!(windows);
/// Limite de Windows pour un secret (`CRED_MAX_CREDENTIAL_BLOB_SIZE`).
pub const MAX_BYTES: usize = 2560;

#[cfg(windows)]
mod win {
    use super::*;
    use windows_sys::Win32::{
        Foundation::{GetLastError, ERROR_NOT_FOUND},
        Security::Credentials::{
            CredDeleteW, CredFree, CredReadW, CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE,
            CRED_TYPE_GENERIC,
        },
    };

    fn wide(name: &str) -> Vec<u16> {
        format!("CleanPeak/{name}")
            .encode_utf16()
            .chain([0])
            .collect()
    }
    fn failed(what: &str) -> PlatformError {
        // SAFETY: lecture du dernier code d'erreur du fil courant.
        let code = unsafe { GetLastError() };
        PlatformError::Failed(format!("{what} : erreur Windows {code}"))
    }

    pub fn write(name: &str, secret: &str) -> Result<(), PlatformError> {
        if secret.len() > MAX_BYTES {
            return Err(PlatformError::Failed("clé trop longue".into()));
        }
        let (mut target, mut user) = (wide(name), wide("cle"));
        let mut blob = secret.as_bytes().to_vec();
        // SAFETY: structure C sans invariant, les champs nuls signifient « absent ».
        let mut c: CREDENTIALW = unsafe { std::mem::zeroed() };
        c.Type = CRED_TYPE_GENERIC;
        c.TargetName = target.as_mut_ptr();
        c.UserName = user.as_mut_ptr();
        c.CredentialBlobSize = blob.len() as u32;
        c.CredentialBlob = blob.as_mut_ptr();
        c.Persist = CRED_PERSIST_LOCAL_MACHINE;
        // SAFETY: tous les pointeurs visent des tampons vivants jusqu'à la fin de l'appel.
        if unsafe { CredWriteW(&c, 0) } == 0 {
            return Err(failed("clé non enregistrée"));
        }
        Ok(())
    }

    pub fn read(name: &str) -> Result<Option<String>, PlatformError> {
        let target = wide(name);
        let mut found: *mut CREDENTIALW = std::ptr::null_mut();
        // SAFETY: `target` finit par un zéro ; `found` est rempli par Windows en cas de succès.
        if unsafe { CredReadW(target.as_ptr(), CRED_TYPE_GENERIC, 0, &mut found) } == 0 {
            // SAFETY: voir `failed`.
            return if unsafe { GetLastError() } == ERROR_NOT_FOUND {
                Ok(None)
            } else {
                Err(failed("clé illisible"))
            };
        }
        // SAFETY: succès : `found` vise une structure valide jusqu'à `CredFree` ; un secret vide est exclu.
        let text = unsafe {
            let c = &*found;
            let bytes = if c.CredentialBlob.is_null() {
                vec![]
            } else {
                std::slice::from_raw_parts(c.CredentialBlob, c.CredentialBlobSize as usize).to_vec()
            };
            CredFree(found.cast());
            String::from_utf8(bytes)
        };
        text.map(Some)
            .map_err(|_| PlatformError::Failed("clé enregistrée illisible".into()))
    }

    pub fn delete(name: &str) -> Result<(), PlatformError> {
        let target = wide(name);
        // SAFETY: `target` finit par un zéro.
        if unsafe { CredDeleteW(target.as_ptr(), CRED_TYPE_GENERIC, 0) } == 0
            // SAFETY: voir `failed`.
            && unsafe { GetLastError() } != ERROR_NOT_FOUND
        {
            return Err(failed("clé non effacée"));
        }
        Ok(())
    }
}
#[cfg(windows)]
pub use win::{delete, read, write};

#[cfg(not(windows))]
pub fn write(_: &str, _: &str) -> Result<(), PlatformError> {
    Err(PlatformError::Unsupported)
}
#[cfg(not(windows))]
pub fn read(_: &str) -> Result<Option<String>, PlatformError> {
    Ok(None)
}
#[cfg(not(windows))]
pub fn delete(_: &str) -> Result<(), PlatformError> {
    Ok(())
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    #[test]
    fn aller_retour_puis_effacement() {
        let name = format!("essai/{}", std::process::id());
        assert_eq!(read(&name).unwrap(), None);
        write(&name, "clé-é").unwrap();
        assert_eq!(read(&name).unwrap().as_deref(), Some("clé-é"));
        delete(&name).unwrap();
        assert_eq!(read(&name).unwrap(), None);
        delete(&name).unwrap();
        assert!(write(&name, &"x".repeat(MAX_BYTES + 1)).is_err());
    }
}
