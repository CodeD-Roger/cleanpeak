//! RAS natif. Aucun PowerShell et aucun accès aux secrets du profil.
use super::{
    parse::{profile, Location, Status},
    Result,
};
use windows_sys::Win32::NetworkManagement::Rras::*;
fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(Some(0)).collect()
}
fn text(v: &[u16]) -> String {
    String::from_utf16_lossy(&v[..v.iter().position(|c| *c == 0).unwrap_or(v.len())])
}
fn check(code: u32) -> Result<()> {
    if code == 0 {
        Ok(())
    } else {
        Err(format!(
            "Lecture des profils VPN Windows impossible ({code})"
        ))
    }
}
pub fn profiles() -> Result<Vec<Location>> {
    let mut entries = vec![
        RASENTRYNAMEW {
            dwSize: std::mem::size_of::<RASENTRYNAMEW>() as u32,
            ..Default::default()
        };
        256
    ];
    let mut bytes = std::mem::size_of_val(entries.as_slice()) as u32;
    let mut count = 0;
    // RAS initialise au maximum la capacité donnée, sinon renvoie BUFFER_TOO_SMALL.
    unsafe {
        check(RasEnumEntriesW(
            std::ptr::null(),
            std::ptr::null(),
            entries.as_mut_ptr(),
            &mut bytes,
            &mut count,
        ))?;
    }
    let mut rows = vec![];
    for e in entries.iter().take(count as usize) {
        let mut data = RASENTRYW {
            dwSize: std::mem::size_of::<RASENTRYW>() as u32,
            ..Default::default()
        };
        let mut size = data.dwSize;
        // Un profil avec plusieurs numéros peut demander davantage de place. Il est ignoré avec erreur.
        unsafe {
            check(RasGetEntryPropertiesW(
                std::ptr::null(),
                e.szEntryName.as_ptr(),
                &mut data,
                &mut size,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            ))?;
        }
        if data.dwType == RASET_Vpn {
            let name = text(&e.szEntryName);
            if let Some(p) = profile(name.clone(), name) {
                if rows.iter().any(|r: &Location| r.id == p.id) {
                    return Err("Plusieurs profils Windows portent le même nom. Renomme-les dans les paramètres VPN.".into());
                }
                rows.push(p)
            }
        }
    }
    Ok(rows)
}
pub fn status(name: &str) -> Result<Status> {
    let mut connections = vec![
        RASCONNW {
            dwSize: std::mem::size_of::<RASCONNW>() as u32,
            ..Default::default()
        };
        256
    ];
    let mut bytes = std::mem::size_of_val(connections.as_slice()) as u32;
    let mut count = 0;
    unsafe {
        check(RasEnumConnectionsW(
            connections.as_mut_ptr(),
            &mut bytes,
            &mut count,
        ))?;
    }
    let mut state = "disconnected";
    for c in connections.iter().take(count as usize) {
        if wide(name) == wide(&text(&c.szEntryName)) {
            let mut s = RASCONNSTATUSW {
                dwSize: std::mem::size_of::<RASCONNSTATUSW>() as u32,
                ..Default::default()
            };
            unsafe {
                check(RasGetConnectStatusW(c.hrasconn, &mut s))?;
            }
            state = if s.rasconnstate == RASCS_Connected {
                "connected"
            } else if s.rasconnstate == RASCS_Disconnected {
                "disconnected"
            } else {
                "connecting"
            };
        }
    }
    Ok(Status {
        state,
        observed_since: None,
    })
}
