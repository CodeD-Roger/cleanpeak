//! Corbeille de Windows : contenu (tous les lecteurs, utilisateur courant) et vidage par le Shell.
//! Vider est IRRÉVERSIBLE : l'appelant passe ce que l'utilisateur a vu et confirmé, et rien n'est
//! supprimé si la Corbeille a changé depuis.
use crate::types::{PlatformError, RecycleBin};

/// Motif de refus, ou `None` si le vidage peut avoir lieu.
#[cfg_attr(not(windows), allow(dead_code))]
fn refusal(seen: RecycleBin, now: RecycleBin) -> Option<&'static str> {
    if now.items == 0 {
        Some("la Corbeille est déjà vide")
    } else if seen != now {
        Some("le contenu de la Corbeille a changé : vérifiez-le, puis recommencez")
    } else {
        None
    }
}

pub fn status() -> Result<RecycleBin, PlatformError> {
    #[cfg(windows)]
    {
        win::status()
    }
    #[cfg(not(windows))]
    {
        Err(PlatformError::Unsupported)
    }
}

/// Vide la Corbeille si elle est toujours telle que `seen`. Renvoie ce qu'il en RESTE, relu.
pub fn empty(seen: RecycleBin) -> Result<RecycleBin, PlatformError> {
    #[cfg(windows)]
    {
        win::empty(seen)
    }
    #[cfg(not(windows))]
    {
        let _ = seen;
        Err(PlatformError::Unsupported)
    }
}

#[cfg(windows)]
mod win {
    use super::*;
    use windows_sys::Win32::System::Com::{
        CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED,
    };
    use windows_sys::Win32::UI::Shell::{
        SHEmptyRecycleBinW, SHQueryRecycleBinW, SHERB_NOCONFIRMATION, SHERB_NOPROGRESSUI,
        SHERB_NOSOUND, SHQUERYRBINFO,
    };

    /// COM sur ce fil, rendu à la sortie.
    struct Com(bool);
    impl Com {
        fn new() -> Self {
            // SAFETY: appel sans pointeur ; équilibré par `Drop` s'il a réussi.
            Com(unsafe { CoInitializeEx(std::ptr::null(), COINIT_APARTMENTTHREADED as u32) } >= 0)
        }
    }
    impl Drop for Com {
        fn drop(&mut self) {
            if self.0 {
                // SAFETY: équilibre le `CoInitializeEx` réussi de `new`, même fil.
                unsafe { CoUninitialize() }
            }
        }
    }

    fn query() -> Result<RecycleBin, PlatformError> {
        let mut info = SHQUERYRBINFO {
            cbSize: std::mem::size_of::<SHQUERYRBINFO>() as u32,
            i64Size: 0,
            i64NumItems: 0,
        };
        // SAFETY: racine nulle = tous les lecteurs ; `info` est valide et sa taille renseignée.
        let hr = unsafe { SHQueryRecycleBinW(std::ptr::null(), &mut info) };
        if hr < 0 {
            return Err(PlatformError::Failed(format!(
                "Corbeille illisible (code {hr:#010x})"
            )));
        }
        Ok(RecycleBin {
            items: u64::try_from(info.i64NumItems).unwrap_or(0),
            bytes: u64::try_from(info.i64Size).unwrap_or(0),
        })
    }

    pub(super) fn status() -> Result<RecycleBin, PlatformError> {
        let _com = Com::new();
        query()
    }

    pub(super) fn empty(seen: RecycleBin) -> Result<RecycleBin, PlatformError> {
        let _com = Com::new();
        if let Some(why) = refusal(seen, query()?) {
            return Err(PlatformError::Failed(why.into()));
        }
        // SAFETY: sans fenêtre parente ni racine (tous les lecteurs) ; la confirmation a déjà eu
        // lieu dans l'application.
        let hr = unsafe {
            SHEmptyRecycleBinW(
                std::ptr::null_mut(),
                std::ptr::null(),
                SHERB_NOCONFIRMATION | SHERB_NOPROGRESSUI | SHERB_NOSOUND,
            )
        };
        let left = query()?;
        if hr < 0 && left == seen {
            return Err(PlatformError::Failed(format!(
                "Windows n'a pas vidé la Corbeille (code {hr:#010x})"
            )));
        }
        Ok(left)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_bin_the_user_saw_is_emptied() {
        let bin = |items, bytes| RecycleBin { items, bytes };
        assert_eq!(refusal(bin(2, 10), bin(2, 10)), None);
        assert!(refusal(bin(2, 10), bin(3, 12)).is_some());
        assert!(refusal(bin(2, 10), bin(2, 11)).is_some());
        assert!(refusal(bin(0, 0), bin(0, 0)).is_some());
    }

    #[cfg(not(windows))]
    #[test]
    fn unsupported_elsewhere() {
        assert!(matches!(status(), Err(PlatformError::Unsupported)));
    }
}
