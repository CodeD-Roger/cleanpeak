//! Pilotage local uniquement. Les arguments viennent du catalogue ou d'une nouvelle
//! lecture de l'outil. L'interface ne fournit ni nom de profil, ni chemin, ni secret.
use serde::Serialize;
use std::{
    io::Read,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    time::{Duration, Instant},
};
mod parse;
#[cfg(windows)]
mod ras;
#[cfg(target_os = "linux")]
use parse::network_state;
use parse::{parse_cities, parse_locations, parse_status, select};
pub use parse::{Location, Status};
type Result<T> = std::result::Result<T, String>;

struct Spec {
    id: &'static str,
    name: &'static str,
    cli: &'static str,
    app: &'static str,
}
macro_rules! catalog {
 ($($id:literal,$name:literal,[$($cli:literal,$app:literal);+];)+) => {
 const ALL:&[Spec]=&[$(Spec{id:$id,name:$name,cli:[$($cli),+][OS],app:[$($app),+][OS]}),+];
 };
}
const OS: usize = if cfg!(windows) {
    0
} else if cfg!(target_os = "macos") {
    1
} else {
    2
};
// Windows (Program Files), macOS (Applications), Linux (/usr/bin ou /opt).
catalog! {
 "mullvad","Mullvad",["Mullvad VPN/resources/mullvad.exe|Mullvad VPN/mullvad.exe","Mullvad VPN/Mullvad VPN.exe";"Mullvad VPN.app/Contents/Resources/mullvad","Mullvad VPN.app";"mullvad|/opt/Mullvad VPN/resources/mullvad","/opt/Mullvad VPN/mullvad-vpn"];
 "proton","Proton VPN",["","Proton/VPN/ProtonVPN.Launcher.exe|Proton Technologies/ProtonVPN/ProtonVPN.exe";"","ProtonVPN.app|Proton VPN.app";"protonvpn","protonvpn-app"];
 "nord","NordVPN",["","NordVPN/NordVPN.exe";"","NordVPN.app";"nordvpn","nordvpn-gui"];
 "cyberghost","CyberGhost",["","CyberGhost 8/Dashboard.exe|CyberGhost 8/CyberGhost.exe";"","CyberGhost VPN.app|CyberGhost.app";"","cyberghostvpn-gui"];
 "surfshark","Surfshark",["","Surfshark/Surfshark.exe|Surfshark/Surfshark.Service/Surfshark.exe";"","Surfshark.app";"","surfshark|/opt/Surfshark/surfshark"];
 "express","ExpressVPN",["ExpressVPN/expressvpnctl.exe|ExpressVPN/services/expressvpnctl.exe","ExpressVPN/ExpressVPN.exe|ExpressVPN/expressvpn-ui/ExpressVPN.exe";"ExpressVPN.app/Contents/MacOS/expressvpnctl|ExpressVPN.app/Contents/Resources/expressvpnctl","ExpressVPN.app";"expressvpnctl|/opt/expressvpn/bin/expressvpnctl","expressvpn-gui"];
 "pia","Private Internet Access",["Private Internet Access/piactl.exe","Private Internet Access/pia-client.exe";"Private Internet Access.app/Contents/MacOS/piactl","Private Internet Access.app";"piactl|/opt/piavpn/bin/piactl","/opt/piavpn/bin/pia-client"];
 "windscribe","Windscribe",["Windscribe/windscribe-cli.exe","Windscribe/Windscribe.exe";"Windscribe.app/Contents/MacOS/windscribe-cli","Windscribe.app";"windscribe-cli|/opt/windscribe/windscribe-cli","windscribe"];
 "ivpn","IVPN",["IVPN Client/cli/ivpn.exe|IVPN Client/ivpn.exe","IVPN Client/IVPN Client.exe";"IVPN.app/Contents/MacOS/cli/ivpn|IVPN.app/Contents/MacOS/ivpn","IVPN.app";"ivpn|/opt/ivpn/cli/ivpn","ivpn-ui"];
 "wireguard","WireGuard",["","WireGuard/wireguard.exe";"","WireGuard.app";"",""];
 "openvpn","OpenVPN",["","OpenVPN/bin/openvpn-gui.exe|OpenVPN Connect/OpenVPNConnect.exe";"","OpenVPN Connect/OpenVPN Connect.app|OpenVPN Connect.app";"",""];
 "system", "VPN du système", ["","";"","";"",""];
}
#[derive(Serialize)]
pub struct Provider {
    id: &'static str,
    name: &'static str,
    level: &'static str,
    profiles: bool,
    can_open: bool,
    error: Option<String>,
    default_optimal: bool,
}
struct Tool {
    spec: &'static Spec,
    cli: Option<PathBuf>,
    app: Option<PathBuf>,
}
fn roots() -> Vec<PathBuf> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::Shell::{FOLDERID_ProgramFiles, FOLDERID_ProgramFilesX86};
        [&FOLDERID_ProgramFiles, &FOLDERID_ProgramFilesX86]
            .into_iter()
            .filter_map(crate::roots::known_folder)
            .collect()
    }
    #[cfg(not(windows))]
    if cfg!(target_os = "macos") {
        vec!["/Applications".into()]
    } else {
        vec!["/usr/bin".into(), "/usr/sbin".into(), "/opt".into()]
    }
}
fn resolve(paths: &str, dirs: &[PathBuf]) -> Option<PathBuf> {
    for name in paths.split('|').filter(|n| !n.is_empty()) {
        for root in dirs {
            let path = root.join(name);
            let Ok(real) = path.canonicalize() else {
                continue;
            };
            if !dirs
                .iter()
                .any(|d| d.canonicalize().is_ok_and(|base| real.starts_with(base)))
            {
                continue;
            }
            if cfg!(target_os = "macos") && name.ends_with(".app") && real.is_dir() {
                return Some(real);
            }
            if !real.is_file() {
                continue;
            }
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                if !real
                    .metadata()
                    .is_ok_and(|m| m.permissions().mode() & 0o111 != 0)
                {
                    continue;
                }
            }
            return Some(real);
        }
    }
    None
}
fn tool(id: &str) -> Result<Tool> {
    let spec = ALL
        .iter()
        .find(|s| s.id == id)
        .ok_or("Fournisseur inconnu")?;
    let dirs = roots();
    let mut cli = resolve(spec.cli, &dirs);
    #[allow(unused_mut)]
    let mut app = resolve(spec.app, &dirs);
    #[cfg(windows)]
    if spec.id != "system" && (cli.is_none() || app.is_none()) {
        for (_, installed) in crate::apps::identities().map_err(|e| e.to_string())? {
            if !installed
                .name
                .to_lowercase()
                .contains(&spec.name.to_lowercase())
            {
                continue;
            }
            if let Some(dir) = installed.install_location {
                for (patterns, slot) in [(spec.cli, &mut cli), (spec.app, &mut app)] {
                    if slot.is_some() {
                        continue;
                    }
                    for pattern in patterns.split('|').filter(|s| !s.is_empty()) {
                        if let Some(name) = Path::new(pattern).file_name() {
                            *slot = resolve(&dir.join(name).to_string_lossy(), &dirs);
                            if slot.is_some() {
                                break;
                            }
                        }
                    }
                }
            }
        }
    }
    if id == "system" {
        #[cfg(windows)]
        {
            cli = crate::roots::known_folder(&windows_sys::Win32::UI::Shell::FOLDERID_System)
                .map(|p| p.join("rasdial.exe"))
                .filter(|p| p.is_file());
        }
        #[cfg(not(windows))]
        {
            cli = if cfg!(target_os = "macos") {
                resolve("scutil", &["/usr/sbin".into()])
            } else {
                resolve("nmcli", &dirs)
            };
        }
    }
    Ok(Tool { spec, cli, app })
}
pub fn list() -> Result<Vec<Provider>> {
    ALL.iter()
        .map(|s| {
            let t = tool(s.id)?;
            let profiles = s.id == "system";
            let mut error = None;
            let available = if profiles && t.cli.is_some() {
                match t.locations() {
                    Ok(rows) => !rows.is_empty(),
                    Err(e) => {
                        error = Some(e);
                        false
                    }
                }
            } else {
                true
            };
            let level = if t.cli.is_some() && available {
                "control"
            } else if t.app.is_some() || error.is_some() || registered(s.name)? {
                "open"
            } else {
                "absent"
            };
            Ok(Provider {
                id: s.id,
                name: if profiles {
                    ["VPN Windows", "VPN macOS", "NetworkManager"][OS]
                } else {
                    s.name
                },
                level,
                profiles,
                can_open: t.app.is_some(),
                error,
                default_optimal: matches!(s.id, "express" | "ivpn" | "windscribe"),
            })
        })
        .collect()
}
fn command(path: &Path) -> Command {
    let mut c = Command::new(path);
    c.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x08000000);
    }
    c
}
pub fn open(id: &str) -> Result<()> {
    let path = tool(id)?.app.ok_or("Application indisponible")?;
    let mut c = if cfg!(target_os = "macos") {
        let mut c = command(Path::new("/usr/bin/open"));
        c.arg(path);
        c
    } else {
        command(&path)
    };
    let mut child = c.spawn().map_err(|e| e.to_string())?;
    std::thread::sleep(Duration::from_millis(250));
    if let Some(code) = child.try_wait().map_err(|e| e.to_string())? {
        return if code.success() {
            Ok(())
        } else {
            Err(format!("L’application n’a pas pu être ouverte ({code})"))
        };
    }
    std::thread::spawn(move || child.wait());
    Ok(())
}
impl Tool {
    fn run(&self, args: &[&str]) -> Result<String> {
        String::from_utf8(self.output(args)?).map_err(|_| "Encodage de réponse inconnu".into())
    }
    fn execute(&self, args: &[&str]) -> Result<()> {
        self.output(args).map(|_| ())
    }
    fn output(&self, args: &[&str]) -> Result<Vec<u8>> {
        let path = self.cli.as_ref().ok_or("Commande indisponible")?;
        let mut child = command(path)
            .args(args)
            .env("LC_ALL", "C")
            .env("NO_COLOR", "1")
            .stdout(Stdio::piped())
            .spawn()
            .map_err(|e| e.to_string())?;
        let out = child.stdout.take().ok_or("Lecture impossible")?;
        let (send, receive) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let mut buf = Vec::new();
            let result = out.take(4_194_305).read_to_end(&mut buf).map(|_| buf);
            let _ = send.send(result);
        });
        let start = Instant::now();
        loop {
            if let Some(code) = child.try_wait().map_err(|e| e.to_string())? {
                if !code.success() {
                    return Err(format!(
                        "{} ({code}) : vérifie la session et les droits dans l’application.",
                        self.spec.name
                    ));
                }
                break;
            }
            if start.elapsed() > Duration::from_secs(30) {
                child.kill().map_err(|e| e.to_string())?;
                child.wait().map_err(|e| e.to_string())?;
                return Err("Délai de commande dépassé".into());
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        let buf = receive
            .recv_timeout(Duration::from_secs(2))
            .map_err(|_| "Lecture de la réponse interrompue ou trop longue")?
            .map_err(|e| e.to_string())?;
        if buf.len() > 4_194_304 {
            return Err("Réponse trop longue".into());
        }
        Ok(buf)
    }
    fn locations(&self) -> Result<Vec<Location>> {
        let id = self.spec.id;
        let args: &[&str] = match id {
            "system" => {
                #[cfg(windows)]
                return ras::profiles();
                #[cfg(target_os = "macos")]
                {
                    &["--nc", "list"]
                }
                #[cfg(target_os = "linux")]
                {
                    &["-t", "-f", "UUID,TYPE,NAME", "connection", "show"]
                }
            }
            "mullvad" => &["relay", "list"],
            "express" | "pia" => &["get", "regions"],
            "nord" => &["countries"],
            "ivpn" => &["servers"],
            "proton" => &["countries", "list"],
            // Avec le client graphique, « locations » ouvre sa propre fenêtre.
            "windscribe" => return Ok(vec![]),
            _ => return Err("Sélection indisponible".into()),
        };
        let parser = if id == "system" && OS == 1 {
            "system-macos"
        } else {
            id
        };
        let mut rows = parse_locations(parser, &self.run(args)?);
        if matches!(id, "nord" | "proton") {
            for row in &mut rows {
                row.children = true;
            }
        }
        if rows.is_empty() && id != "system" {
            return Err("Liste d’emplacements illisible ou vide".into());
        }
        Ok(rows)
    }
    fn cities(&self, parent: &str) -> Result<Vec<Location>> {
        if !matches!(self.spec.id, "nord" | "proton") {
            return Err("Sélection de villes indisponible".into());
        }
        let country = select(self.locations()?, parent)?;
        let args = if self.spec.id == "nord" {
            vec!["cities", &country.value]
        } else {
            vec!["cities", "list", &country.value]
        };
        let rows = parse_cities(self.spec.id, &self.run(&args)?, &country);
        if rows.is_empty() {
            return Err("Liste de villes vide ou illisible".into());
        }
        Ok(rows)
    }
    fn selected(&self, location: Option<&str>) -> Result<Option<Location>> {
        match location {
            None if self.spec.id != "system" => Ok(None),
            Some(key)
                if !key.is_empty()
                    && key.len() <= 512
                    && key.bytes().all(|b| b.is_ascii_hexdigit() || b == b'.') =>
            {
                let rows = if let Some((parent, _)) = key.split_once('.') {
                    self.cities(parent)?
                } else {
                    self.locations()?
                };
                select(rows, key).map(Some)
            }
            Some(_) => Err("Emplacement inconnu".into()),
            None => Err("Choisis un profil VPN".into()),
        }
    }
}
pub fn locations(id: &str, parent: Option<&str>) -> Result<Vec<Location>> {
    let t = tool(id)?;
    if let Some(key) = parent {
        if key.is_empty() || key.len() > 512 || !key.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err("Pays inconnu".into());
        }
        t.cities(key)
    } else {
        t.locations()
    }
}
fn read_status(id: &str, location: Option<&str>) -> Result<Status> {
    let t = tool(id)?;
    if id == "system" {
        let profile = t.selected(location)?.ok_or("Profil introuvable")?;
        #[cfg(windows)]
        return ras::status(&profile.value);
        #[cfg(target_os = "macos")]
        return Ok(parse_status(&t.run(&["--nc", "status", &profile.value])?));
        #[cfg(target_os = "linux")]
        {
            let active = t.run(&["-t", "-f", "UUID,STATE", "connection", "show", "--active"])?;
            return Ok(network_state(&active, &profile.value));
        }
    }
    if t.cli.is_none() {
        return if t.app.is_some() || registered(t.spec.name)? {
            Ok(Status::unknown())
        } else {
            Err("Non installé".into())
        };
    }
    if location.is_some() {
        t.selected(location)?;
    }
    let args: &[&str] = if id == "pia" {
        &["get", "connectionstate"]
    } else {
        &["status"]
    };
    Ok(parse_status(&t.run(args)?))
}
static MUTATION: std::sync::Mutex<()> = std::sync::Mutex::new(());
pub fn change(id: &str, location: Option<&str>, connect: bool) -> Result<()> {
    let _guard = MUTATION
        .try_lock()
        .map_err(|_| "Commande VPN déjà en cours")?;
    let t = tool(id)?;
    if t.cli.is_none() {
        return Err("Pilotage indisponible".into());
    }
    let loc = t.selected(location)?;
    let value = loc.as_ref().map(|l| l.value.as_str());
    if id == "system" {
        let p = value.ok_or("Profil requis")?;
        let args: &[&str] = match OS {
            0 if connect => &[p],
            0 => &[p, "/disconnect"],
            1 => &["--nc", if connect { "start" } else { "stop" }, p],
            _ => &["connection", if connect { "up" } else { "down" }, "uuid", p],
        };
        t.execute(args)?;
    } else if !connect {
        t.execute(&["disconnect"])?;
    } else {
        match (id, value) {
            ("mullvad", Some(v)) => {
                let mut args = vec!["relay", "set", "location"];
                args.extend(v.split_whitespace());
                t.execute(&args)?;
                t.execute(&["connect"])?;
            }
            ("pia", Some(v)) => {
                t.execute(&["set", "region", v])?;
                t.execute(&["connect"])?;
            }
            ("proton", Some(v)) => {
                if let Some(city) = loc.as_ref().and_then(|l| l.city.as_deref()) {
                    t.execute(&["connect", "--country", v, "--city", city])?;
                } else {
                    t.execute(&["connect", "--country", v])?;
                }
            }
            ("nord", Some(v)) => {
                if let Some(city) = loc.as_ref().and_then(|l| l.city.as_deref()) {
                    t.execute(&["connect", v, city])?;
                } else {
                    t.execute(&["connect", v])?;
                }
            }
            ("express", None) => {
                t.execute(&["connect", "smart"])?;
            }
            ("windscribe", None) => {
                t.execute(&["connect", "best"])?;
            }
            ("ivpn", None) => {
                t.execute(&["connect", "-fastest"])?;
            }
            (_, Some(v)) => {
                t.execute(&["connect", v])?;
            }
            (_, None) => {
                t.execute(&["connect"])?;
            }
        }
    }
    Ok(())
}

// L'heure est celle de la première observation continue, jamais celle du clic.
static OBSERVED: std::sync::Mutex<std::collections::BTreeMap<String, (u64, u64)>> =
    std::sync::Mutex::new(std::collections::BTreeMap::new());
pub fn status(id: &str, location: Option<&str>) -> Result<Status> {
    if location.is_some_and(|s| s.len() > 512) {
        return Err("Emplacement inconnu".into());
    }
    let key = format!("{id}/{}", location.unwrap_or(""));
    let result = read_status(id, location);
    let mut seen = OBSERVED.lock().map_err(|_| "Suivi VPN indisponible")?;
    match result {
        Ok(mut s) => {
            if s.state == "connected" {
                let now = std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map_err(|e| e.to_string())?
                    .as_secs();
                let observed = seen.entry(key).or_insert((now, now));
                if now.saturating_sub(observed.1) > 8 {
                    observed.0 = now;
                }
                observed.1 = now;
                s.observed_since = Some(observed.0);
            } else {
                seen.remove(&key);
            }
            Ok(s)
        }
        Err(e) => {
            seen.remove(&key);
            Err(e)
        }
    }
}
fn registered(name: &str) -> Result<bool> {
    #[cfg(windows)]
    {
        Ok(crate::apps::identities()
            .map_err(|e| e.to_string())?
            .iter()
            .any(|(_, a)| a.name.to_lowercase().contains(&name.to_lowercase())))
    }
    #[cfg(not(windows))]
    {
        let paths = match name {
            "WireGuard" => "wg",
            "OpenVPN" => "openvpn",
            "CyberGhost" => "cyberghostvpn",
            _ => "",
        };
        Ok(resolve(paths, &roots()).is_some())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn catalogue_ferme() {
        for id in ["", "../mullvad", "Mullvad", "cmd.exe"] {
            assert!(tool(id).is_err());
            assert!(change(id, None, true).is_err());
        }
    }
    #[test]
    fn executable_hors_installation_refuse() {
        let dir = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let p = outside.path().join("vpn");
        std::fs::write(&p, b"test").unwrap();
        assert!(resolve(p.to_str().unwrap(), &[dir.path().to_owned()]).is_none());
    }
}
