//! ClamAV reste un programme externe. Aucune action destructive de clamscan.
use crate::roots;
use cleanpeak_core::safefs::DirGuard;
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::{self, BufRead, BufReader, Read},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc,
    },
    time::{Duration, Instant, UNIX_EPOCH},
};

#[cfg(any(windows, test))]
mod installer;
#[cfg(windows)]
pub use installer::install;

#[derive(Clone, Copy, Deserialize, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Quick,
    Balanced,
    Deep,
    Folder,
}

/// Choix de l'utilisateur dans « Configurer », traduits en options officielles de `clamscan`.
#[derive(Clone, Copy, Deserialize, Debug, PartialEq)]
pub struct Options {
    /// Ouvrir les archives (zip, 7z, rar…) pour contrôler leur contenu.
    pub archives: bool,
    /// Signaler aussi les programmes indésirables (plus de fausses alertes).
    pub unwanted: bool,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            archives: true,
            unwanted: false,
        }
    }
}

impl Options {
    fn args(self) -> [&'static str; 2] {
        [
            if self.archives {
                "--scan-archive=yes"
            } else {
                "--scan-archive=no"
            },
            if self.unwanted {
                "--detect-pua=yes"
            } else {
                "--detect-pua=no"
            },
        ]
    }
}

#[derive(Serialize, Debug)]
pub struct Status {
    pub installed: bool,
    pub version: Option<String>,
    pub database: bool,
    pub database_at: Option<u64>,
    pub age_days: Option<u64>,
    pub install_command: Option<&'static str>,
}

#[derive(Serialize, Clone, Debug)]
pub struct Progress {
    pub operation: &'static str,
    pub current: String,
    pub scanned: u64,
}

#[derive(Serialize, Debug)]
pub struct Detection {
    pub path: String,
    pub signature: String,
    pub id: Option<String>,
    #[serde(skip)]
    pub candidate: Option<cleanpeak_core::personal::PersonalFile>,
}

#[derive(Default, Serialize, Debug)]
pub struct Scan {
    pub scanned: u64,
    pub duration_ms: u64,
    pub detections: Vec<Detection>,
    pub incomplete: bool,
    pub reason: Option<String>,
}

fn base(data: &Path) -> io::Result<PathBuf> {
    if !data.is_absolute() {
        return Err(io::Error::other("dossier de données relatif"));
    }
    Ok(data.join("clamav"))
}

fn executable(data: &Path, name: &str) -> io::Result<Option<PathBuf>> {
    let dir = base(data)?;
    let mut dirs = vec![dir.join("bin"), dir];
    #[cfg(windows)]
    if let Some(p) = roots::known_folder(&windows_sys::Win32::UI::Shell::FOLDERID_ProgramFiles) {
        dirs.push(p.join("ClamAV"));
    }
    #[cfg(unix)]
    dirs.extend(
        [
            "/usr/bin",
            "/usr/local/bin",
            "/opt/homebrew/bin",
            "/opt/local/bin",
        ]
        .map(PathBuf::from),
    );
    for dir in dirs {
        let path = dir.join(format!("{name}{}", std::env::consts::EXE_SUFFIX));
        if path.try_exists()? && path.metadata()?.is_file() {
            return Ok(Some(path));
        }
    }
    Ok(None)
}

fn command(path: &Path) -> Command {
    let mut cmd = Command::new(path);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    cmd.stdin(Stdio::null()).env("LC_ALL", "C");
    cmd
}

// Deux lecteurs indépendants, file bornée. Même après un arrêt on vide les tubes
// pour conserver les détections déjà écrites par clamscan.
fn run(
    cmd: &mut Command,
    cancel: &AtomicBool,
    timeout: Duration,
    mut line: impl FnMut(&[u8], bool),
) -> io::Result<Option<i32>> {
    if cancel.load(Ordering::Acquire) {
        return Err(io::Error::other("opération arrêtée"));
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    let mut child = cmd.stdout(Stdio::piped()).stderr(Stdio::piped()).spawn()?;
    let (tx, rx) = mpsc::sync_channel(256);
    let read = |input: Box<dyn Read + Send>, stderr| {
        let tx = tx.clone();
        std::thread::spawn(move || {
            for item in BufReader::new(input).split(b'\n') {
                if tx.send((item, stderr)).is_err() {
                    break;
                }
            }
        })
    };
    let out = read(Box::new(child.stdout.take().unwrap()), false);
    let err = read(Box::new(child.stderr.take().unwrap()), true);
    drop(tx);
    let start = Instant::now();
    let mut failure = None;
    let mut stopped = false;
    let mut closed = false;
    let mut status = None;
    while !closed || status.is_none() {
        if !stopped
            && (failure.is_some() || cancel.load(Ordering::Acquire) || start.elapsed() >= timeout)
        {
            stopped = true;
            if failure.is_none() {
                failure = Some(io::Error::other(if cancel.load(Ordering::Acquire) {
                    "opération arrêtée"
                } else {
                    "délai dépassé"
                }));
            }
            if status.is_none() {
                #[cfg(unix)]
                {
                    // SAFETY: groupe privé créé ci-dessus, fils pas encore récolté.
                    // Un auxiliaire qui garde un tube ouvert ne doit pas bloquer l'arrêt.
                    if unsafe { libc::killpg(child.id() as i32, libc::SIGKILL) } != 0 {
                        child.kill()?;
                    }
                }
                #[cfg(windows)]
                child.kill()?;
            }
        }
        if closed {
            std::thread::sleep(Duration::from_millis(25));
        } else {
            match rx.recv_timeout(Duration::from_millis(40)) {
                Ok((Ok(bytes), stderr)) => {
                    line(bytes.strip_suffix(b"\r").unwrap_or(&bytes), stderr)
                }
                Ok((Err(e), _)) => {
                    failure.get_or_insert(e);
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => closed = true,
                Err(mpsc::RecvTimeoutError::Timeout) => (),
            }
        }
        if status.is_none() {
            status = child.try_wait()?;
        }
    }
    for reader in [out, err] {
        reader
            .join()
            .map_err(|_| io::Error::other("lecture interrompue"))?;
    }
    if let Some(e) = failure {
        return Err(e);
    }
    Ok(status.unwrap().code())
}

fn database(data: &Path) -> io::Result<Option<(PathBuf, u64)>> {
    let mut dirs = vec![base(data)?.join("db")];
    #[cfg(unix)]
    dirs.extend(
        [
            "/var/lib/clamav",
            "/usr/local/share/clamav",
            "/usr/local/var/lib/clamav",
            "/opt/homebrew/var/lib/clamav",
            "/opt/homebrew/share/clamav",
        ]
        .map(PathBuf::from),
    );
    #[cfg(windows)]
    if let Some(exe) = executable(data, "clamscan")? {
        dirs.push(exe.with_file_name("database"));
    }
    // Plusieurs bases possibles : la plus récente sert. Sans `main`, elle est incomplète (téléchargement
    // interrompu) et laisserait passer l'essentiel des menaces connues.
    let mut best: Option<(PathBuf, u64)> = None;
    for dir in dirs {
        let mut main = false;
        for file in ["main.cld", "main.cvd"] {
            main |= dir.join(file).try_exists()?;
        }
        if !main {
            continue;
        }
        for file in ["daily.cld", "daily.cvd"] {
            let path = dir.join(file);
            if !path.try_exists()? {
                continue;
            }
            let meta = path.symlink_metadata()?;
            if !meta.is_file() || meta.len() == 0 {
                continue;
            }
            // Le dernier champ de l'en-tête CVD/CLD donne la date de construction.
            let mut header = Vec::new();
            fs::File::open(path)?.take(512).read_to_end(&mut header)?;
            let stamp = String::from_utf8_lossy(&header)
                .split(':')
                .nth(8)
                .and_then(|v| v.trim().parse().ok())
                .unwrap_or(
                    meta.modified()?
                        .duration_since(UNIX_EPOCH)
                        .map_err(io::Error::other)?
                        .as_secs(),
                );
            if best.as_ref().is_none_or(|(_, b)| stamp > *b) {
                best = Some((dir.clone(), stamp));
            }
        }
    }
    Ok(best)
}

pub fn status(data: &Path) -> io::Result<Status> {
    let exe = executable(data, "clamscan")?;
    let mut version = None;
    if let Some(path) = &exe {
        let mut errors = String::new();
        let code = run(
            command(path).arg("--version"),
            &AtomicBool::new(false),
            Duration::from_secs(15),
            |bytes, stderr| {
                let s = String::from_utf8_lossy(bytes);
                if stderr {
                    errors.push_str(&s);
                } else if !s.is_empty() {
                    version = Some(s.into_owned());
                }
            },
        )?;
        if code != Some(0) || version.is_none() {
            return Err(io::Error::other(format!(
                "version ClamAV illisible ({code:?}) {errors}"
            )));
        }
    }
    let database_at = database(data)?.map(|(_, at)| at);
    let now = std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(io::Error::other)?
        .as_secs();
    Ok(Status {
        installed: exe.is_some(),
        version,
        database: database_at.is_some(),
        database_at,
        age_days: database_at.map(|at| now.saturating_sub(at) / 86400),
        install_command: if cfg!(windows) {
            None
        } else if cfg!(target_os = "macos") {
            Some("brew install clamav")
        } else if Path::new("/usr/bin/dnf").exists() {
            Some("sudo dnf install clamav clamav-update")
        } else if Path::new("/usr/bin/pacman").exists() {
            Some("sudo pacman -S clamav")
        } else {
            Some("sudo apt install clamav clamav-freshclam")
        },
    })
}

#[cfg(not(windows))]
pub fn install(
    data: &Path,
    _cancel: &AtomicBool,
    _progress: impl FnMut(Progress),
) -> io::Result<Status> {
    status(data)
}

fn diagnostic(s: &str) -> bool {
    s.starts_with("ERROR")
        || s.starts_with("WARNING")
        || s.contains(" Error:")
        || s.ends_with(" ERROR")
        || s.contains(" Warning:")
}

/// Seule une vraie erreur annoncée compte : sous Windows, freshclam écrit aussi des lignes normales sur
/// la sortie d'erreur. Le code de sortie et la présence de la base font foi.
fn update_failed(s: &str) -> bool {
    diagnostic(s) && !s.to_ascii_uppercase().contains("WARNING")
}

pub fn update_db(
    data: &Path,
    cancel: &AtomicBool,
    mut progress: impl FnMut(Progress),
) -> io::Result<Status> {
    let exe =
        executable(data, "freshclam")?.ok_or_else(|| io::Error::other("freshclam introuvable"))?;
    let dir = base(data)?;
    let db = dir.join("db");
    fs::create_dir_all(&dir)?;
    let _guard = DirGuard::open(&dir)?;
    fs::create_dir_all(&db)?;
    let _db_guard = DirGuard::open(&db)?;
    let conf = dir.join("freshclam.conf");
    cleanpeak_core::quarantine::atomic_write(
        &dir,
        "freshclam.conf",
        b"DatabaseMirror database.clamav.net\nTestDatabases yes\n",
    )?;
    let mut cmd = command(&exe);
    cmd.arg("--config-file")
        .arg(conf)
        .arg("--datadir")
        .arg(&db)
        .arg("--stdout");
    let mut problem = None;
    let mut last = String::new();
    let mut sent = None;
    let code = run(&mut cmd, cancel, Duration::from_secs(1800), |bytes, _| {
        let s = String::from_utf8_lossy(bytes).into_owned();
        if s.is_empty() {
            return;
        }
        // « Your ClamAV installation is OUTDATED » revient à chaque nouvelle version du moteur :
        // un avertissement n'est pas un échec, le code de sortie et la base font foi.
        if update_failed(&s) {
            problem.get_or_insert(s.clone());
        }
        if due(&mut sent) {
            progress(Progress {
                operation: "update",
                current: s.clone(),
                scanned: 0,
            });
        }
        last = s;
    })?;
    let found = database(data)?;
    // Debian et Ubuntu confinent freshclam (AppArmor) : il ne lit que /etc/clamav. La base y est tenue à
    // jour par le service du système ; récente, il n'y a rien à faire de plus.
    #[cfg(target_os = "linux")]
    if code == Some(2) && Path::new("/etc/apparmor.d/usr.bin.freshclam").exists() {
        let s = status(data)?;
        return if s.age_days.is_some_and(|d| d <= 3) {
            Ok(s)
        } else {
            Err(io::Error::other(
                "la base est gérée par le système : lancez « sudo freshclam » dans un terminal",
            ))
        };
    }
    // Sous Windows, freshclam range la base à côté du programme malgré `--datadir` (vu en CI) : seul
    // compte qu'une base complète soit lisible par l'analyse.
    if code != Some(0) || problem.is_some() || found.is_none() {
        let files: Vec<_> = fs::read_dir(&db)?
            .filter_map(|e| e.ok().map(|e| e.file_name().to_string_lossy().into_owned()))
            .collect();
        return Err(io::Error::other(format!(
            "mise à jour incomplète ({code:?}) {} [{}]",
            problem.unwrap_or(last),
            files.join(", ")
        )));
    }
    status(data)
}

fn due(sent: &mut Option<Instant>) -> bool {
    if sent.is_some_and(|t| t.elapsed() < Duration::from_millis(100)) {
        return false;
    }
    *sent = Some(Instant::now());
    true
}

#[cfg(windows)]
fn fixed_disks() -> io::Result<Vec<PathBuf>> {
    use windows_sys::Win32::Storage::FileSystem::{GetDriveTypeW, GetLogicalDrives};
    // SAFETY: aucun pointeur fourni, puis racine UTF-16 terminée par zéro.
    let mask = unsafe { GetLogicalDrives() };
    if mask == 0 {
        return Err(io::Error::last_os_error());
    }
    let mut disks = vec![];
    for i in 0..26 {
        let path = format!("{}:\\", (b'A' + i) as char);
        let wide: Vec<_> = path.encode_utf16().chain([0]).collect();
        if mask & (1 << i) != 0 && unsafe { GetDriveTypeW(wide.as_ptr()) } == 3 {
            disks.push(path.into());
        }
    }
    Ok(disks)
}

#[cfg(unix)]
fn fixed_disks() -> io::Result<Vec<PathBuf>> {
    let disks = sysinfo::Disks::new_with_refreshed_list().map_err(io::Error::other)?;
    let mut paths = vec![PathBuf::from("/")];
    for d in disks.iter() {
        if !d.is_removable()
            && (cfg!(target_os = "macos") || d.name().as_encoded_bytes().starts_with(b"/dev/"))
            && !paths.iter().any(|p| p == d.mount_point())
        {
            paths.push(d.mount_point().to_owned());
        }
    }
    Ok(paths)
}

fn targets(mode: Mode, selected: &[PathBuf]) -> io::Result<Vec<PathBuf>> {
    let home = || roots::home_dir().ok_or_else(|| io::Error::other("profil introuvable"));
    let paths = match mode {
        Mode::Folder => selected.to_vec(),
        Mode::Balanced => vec![home()?],
        Mode::Deep => fixed_disks()?,
        Mode::Quick => {
            #[cfg(target_os = "macos")]
            let temp = std::env::temp_dir().canonicalize()?;
            #[cfg(not(target_os = "macos"))]
            let temp = std::env::temp_dir();
            let mut paths = vec![temp];
            #[cfg(windows)]
            {
                use windows_sys::Win32::UI::Shell::*;
                for id in [
                    &FOLDERID_Downloads,
                    &FOLDERID_Desktop,
                    &FOLDERID_Startup,
                    &FOLDERID_CommonStartup,
                ] {
                    paths.push(
                        roots::known_folder(id)
                            .ok_or_else(|| io::Error::other("dossier Windows introuvable"))?,
                    );
                }
            }
            #[cfg(unix)]
            {
                let h = home()?;
                paths.extend([
                    h.join("Downloads"),
                    h.join("Desktop"),
                    h.join(".config/autostart"),
                ]);
                #[cfg(target_os = "linux")]
                {
                    paths.push("/etc/xdg/autostart".into());
                    let config = std::env::var_os("XDG_CONFIG_HOME")
                        .map(PathBuf::from)
                        .filter(|p| p.is_absolute())
                        .unwrap_or_else(|| h.join(".config"));
                    paths.push(config.join("autostart"));
                    let dirs = config.join("user-dirs.dirs");
                    if dirs.try_exists()? {
                        for line in fs::read_to_string(dirs)?.lines() {
                            if let Some(("XDG_DOWNLOAD_DIR" | "XDG_DESKTOP_DIR", value)) =
                                line.split_once('=')
                            {
                                let value = value.trim_matches('"');
                                let path = value
                                    .strip_prefix("$HOME/")
                                    .map_or_else(|| PathBuf::from(value), |v| h.join(v));
                                if path.is_absolute() && path != h {
                                    paths.push(path);
                                }
                            }
                        }
                    }
                }
                #[cfg(target_os = "macos")]
                paths.extend([
                    h.join("Library/LaunchAgents"),
                    "/Library/LaunchAgents".into(),
                    "/Library/LaunchDaemons".into(),
                ]);
            }
            let mut existing = vec![];
            for path in paths {
                if path.try_exists()? && !existing.contains(&path) {
                    existing.push(path);
                }
            }
            existing
        }
    };
    if paths.is_empty() {
        return Err(io::Error::other("aucun dossier à analyser"));
    }
    for path in &paths {
        if !path.is_absolute()
            || path
                .components()
                .any(|c| matches!(c, std::path::Component::ParentDir))
        {
            return Err(io::Error::other("dossier non absolu ou ambigu"));
        }
        #[cfg(windows)]
        if !matches!(path.components().next(),Some(std::path::Component::Prefix(p)) if matches!(p.kind(),std::path::Prefix::Disk(_) | std::path::Prefix::VerbatimDisk(_)))
        {
            return Err(io::Error::other("dossier réseau ou périphérique refusé"));
        }
        let components: Vec<_> = path.ancestors().collect();
        for part in components.into_iter().rev() {
            let meta = part.symlink_metadata()?;
            #[cfg(windows)]
            {
                use std::os::windows::fs::MetadataExt;
                use windows_sys::Win32::Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT;
                if meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
                    return Err(io::Error::other("dossier redirigé"));
                }
            }
            if !meta.is_dir() || meta.is_symlink() {
                return Err(io::Error::other(format!(
                    "dossier refusé {}",
                    path.display()
                )));
            }
        }
    }
    Ok(paths)
}

impl Scan {
    fn fail(&mut self, reason: impl ToString) {
        self.incomplete = true;
        self.reason.get_or_insert_with(|| reason.to_string());
    }

    fn parse(&mut self, bytes: &[u8], stderr: bool) -> Option<String> {
        let s = String::from_utf8_lossy(bytes);
        if s.is_empty() {
            return None;
        }
        if stderr
            || diagnostic(&s)
            || s.contains("Access denied")
            || s.contains("Permission denied")
            || s.contains("Can't open")
            || s.contains("Can't access")
            || s.contains("Size limit reached")
            || s.contains("Max file size exceeded")
            || s.ends_with("Excluded (another filesystem)")
        {
            self.fail(&s);
        }
        if let Some(value) = s.strip_prefix("Total errors:") {
            if value.trim() != "0" {
                self.fail(&s);
            }
        }
        if let Some(path) = s.strip_suffix(": OK") {
            self.scanned += 1;
            return Some(path.into());
        }
        if let Some(found) = s.strip_suffix(" FOUND") {
            if let Some((path, signature)) = found
                .rsplit_once(": ")
                .filter(|(p, s)| !p.is_empty() && !s.is_empty())
            {
                self.scanned += 1;
                self.detections.push(Detection {
                    path: path.into(),
                    signature: signature.into(),
                    id: None,
                    candidate: None,
                });
                return Some(path.into());
            }
            self.fail("détection illisible");
        }
        None
    }

    fn finish(&mut self, result: io::Result<Option<i32>>) {
        match result {
            Ok(Some(0)) if self.detections.is_empty() && self.scanned > 0 => (),
            Ok(Some(1)) if !self.detections.is_empty() => (),
            Ok(code) => self.fail(format!(
                "analyse incomplète (code {code:?}, {} fichiers lus)",
                self.scanned
            )),
            Err(e) => self.fail(e),
        }
    }
}

fn scanner(data: &Path, options: Options) -> io::Result<Command> {
    let exe =
        executable(data, "clamscan")?.ok_or_else(|| io::Error::other("clamscan introuvable"))?;
    let (db, _) = database(data)?.ok_or_else(|| io::Error::other("base ClamAV absente"))?;
    let mut cmd = command(&exe);
    cmd.arg("--database").arg(db).args(options.args()).args([
        "--stdout",
        "--recursive",
        "--follow-dir-symlinks=0",
        "--follow-file-symlinks=0",
        "--cross-fs=no",
        "--max-filesize=256M",
        "--max-scansize=512M",
        "--max-recursion=32",
        "--max-files=10000",
        "--",
    ]);
    Ok(cmd)
}

pub fn scan(
    selected: &[PathBuf],
    mode: Mode,
    options: Options,
    data: &Path,
    cancel: &AtomicBool,
    mut progress: impl FnMut(Progress),
) -> Scan {
    let start = Instant::now();
    let mut report = Scan::default();
    let mut sent = None;
    let result = (|| {
        let paths = targets(mode, selected)?;
        let mut cmd = scanner(data, options)?;
        cmd.args(&paths);
        let mut summary = None;
        let mut infected = None;
        let code = run(
            &mut cmd,
            cancel,
            Duration::from_secs(86400),
            |bytes, stderr| {
                let line = String::from_utf8_lossy(bytes);
                if let Some(v) = line.strip_prefix("Scanned files:") {
                    summary = v.trim().parse::<u64>().ok();
                    if summary.is_none() {
                        report.fail("nombre de fichiers illisible");
                    }
                }
                if let Some(v) = line.strip_prefix("Infected files:") {
                    infected = v.trim().parse::<usize>().ok();
                    if infected.is_none() {
                        report.fail("nombre de détections illisible");
                    }
                }
                if let Some(path) = report.parse(bytes, stderr) {
                    #[cfg(windows)]
                    if bytes.ends_with(b" FOUND") && std::str::from_utf8(bytes).is_ok() {
                        if let Some(hit) = report.detections.last_mut() {
                            hit.candidate = candidate(Path::new(&path), &paths);
                        }
                    }
                    if due(&mut sent) {
                        progress(Progress {
                            operation: "scan",
                            current: path,
                            scanned: report.scanned,
                        });
                    }
                }
            },
        )?;
        if summary.is_some_and(|n| n != report.scanned)
            || infected.is_some_and(|n| n != report.detections.len())
        {
            report.fail("résumé de clamscan incohérent");
        }
        if database(data)?.is_none() {
            report.fail("base ClamAV disparue");
        }
        Ok(code)
    })();
    report.finish(result);
    report.duration_ms = start.elapsed().as_millis() as u64;
    report
}

#[cfg(windows)]
fn candidate(path: &Path, paths: &[PathBuf]) -> Option<cleanpeak_core::personal::PersonalFile> {
    use cleanpeak_core::{model::FileKind, personal::PersonalFile, safefs::*};
    for component in path.components() {
        if let std::path::Component::Normal(name) = component {
            if suspicious_name(name.to_str()?) {
                return None;
            }
        }
    }
    if !path.is_absolute() || probe(path).ok()?.kind != FileKind::Regular {
        return None;
    }
    let path = path.canonicalize().ok()?;
    let root = canonical_root(&roots::home_dir()?).ok()?;
    if !is_within(&root, &path)
        || !paths
            .iter()
            .any(|p| canonical_root(p).is_ok_and(|r| is_within(&r, &path)))
    {
        return None;
    }
    let facts = probe(&path).ok()?;
    (facts.kind == FileKind::Regular && facts.links == 1).then(|| PersonalFile {
        path,
        root,
        expected: Expected::from_facts(&facts),
    })
}

/// La sortie textuelle seule ne fait jamais autorité pour déplacer un fichier.
/// Nouvelle lecture de l'objet verrouillé en partage lecture seule, via stdin.
#[cfg(windows)]
pub fn confirm(
    data: &Path,
    file: &cleanpeak_core::personal::PersonalFile,
    signature: &str,
    cancel: &AtomicBool,
) -> io::Result<()> {
    let handle = cleanpeak_core::safefs::read_verified(&file.path, &file.expected, &file.root)
        .map_err(|why| io::Error::other(format!("fichier refusé {why:?}")))?;
    // Un programme indésirable n'est revu que si cette détection est active pour la relecture aussi.
    let options = Options {
        unwanted: signature.starts_with("PUA."),
        ..Options::default()
    };
    let mut cmd = scanner(data, options)?;
    cmd.arg("-").stdin(handle);
    let mut report = Scan::default();
    let result = run(
        &mut cmd,
        cancel,
        Duration::from_secs(300),
        |line, stderr| {
            report.parse(line, stderr);
        },
    );
    report.finish(result);
    if let Some(e) = report.reason {
        return Err(io::Error::other(e));
    }
    if !report.detections.iter().any(|d| d.signature == signature) {
        return Err(io::Error::other("détection non confirmée"));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_outdated_engine_warning_does_not_fail_the_update() {
        assert!(!update_failed(
            "WARNING: Your ClamAV installation is OUTDATED!"
        ));
        assert!(!update_failed("LibClamAV Warning: old database"));
        // Ligne normale écrite sur la sortie d'erreur par freshclam sous Windows (essai réel du 18/12).
        assert!(!update_failed(
            "bytecode.cvd updated (version: 339, sigs: 80)"
        ));
        assert!(update_failed("ERROR: Can't download daily.cvd"));
    }

    #[test]
    fn verdicts() {
        for (code, output, incomplete) in [
            (Some(0), "", true),
            (Some(0), "f: OK", false),
            (Some(1), "f: OK", true),
            (Some(0), "f: Test FOUND", true),
            (Some(1), "f: Test FOUND", false),
            (Some(2), "f: Test FOUND", true),
            (None, "f: Test FOUND", true),
            (Some(0), "f: OK\nTotal errors: 1", true),
            (Some(0), "f: OK\nWARNING: failed", true),
        ] {
            let mut r = Scan::default();
            for line in output.lines() {
                r.parse(line.as_bytes(), false);
            }
            r.finish(Ok(code));
            assert_eq!(r.incomplete, incomplete, "{code:?} {output}");
            assert_eq!(r.detections.len(), usize::from(output.contains("FOUND")));
        }
    }

    #[cfg(target_os = "linux")]
    mod linux {
        use super::*;
        use std::os::unix::ffi::OsStrExt;
        fn fixture(script: &str) -> tempfile::TempDir {
            let t = tempfile::tempdir().unwrap();
            let dir = t.path().join("clamav");
            fs::create_dir_all(dir.join("db")).unwrap();
            fs::write(dir.join("db/main.cvd"), "x").unwrap();
            fs::write(
                dir.join("db/daily.cvd"),
                b"ClamAV-VDB:test:1:2:3:x:x:x:1700000000 ",
            )
            .unwrap();
            tool(&dir, "clamscan", script);
            t
        }
        fn tool(dir: &Path, name: &str, body: &str) {
            // Écrit par un autre processus : un descripteur d'écriture ouvert ici serait hérité par les
            // programmes que les tests voisins lancent au même moment (« Text file busy »).
            let path = dir.join(name);
            let ok = Command::new("/bin/sh")
                .args([
                    "-c",
                    "printf '%s' \"$2\" > \"$1\" && chmod 700 \"$1\"",
                    "sh",
                ])
                .arg(&path)
                .arg(format!("#!/bin/sh\nset -eu\n{body}\n"))
                .status()
                .unwrap();
            assert!(ok.success());
        }
        #[test]
        fn fake_scan() {
            let t = fixture(
                r#"
while [ "$1" != -- ]; do shift; done
shift
[ "$#" = 1 ]
case "$1" in */-*) ;; *) exit 2 ;; esac
printf '%s: OK\n' "$1"
printf '%s: Test.Signature FOUND\n' "$1"
echo 'Scanned files: 2'
exit 1"#,
            );
            let dir = t.path().join(std::ffi::OsStr::from_bytes(b"-a b\xff"));
            fs::create_dir(&dir).unwrap();
            let mut events = vec![];
            let report = scan(
                &[dir],
                Mode::Folder,
                Options::default(),
                t.path(),
                &AtomicBool::new(false),
                |p| events.push(p),
            );
            assert!(!report.incomplete, "{report:?}");
            assert_eq!(report.scanned, 2);
            assert_eq!(report.detections[0].signature, "Test.Signature");
            assert_eq!(events.len(), 1);
        }

        #[test]
        fn empty_or_contradictory_summary() {
            for (output, incomplete) in [
                ("echo 'Scanned files: 0'", true),
                ("echo 'f: OK'; echo 'Scanned files: 0'", true),
                ("echo 'f: OK'; echo 'Scanned files: 1'", false),
                ("echo 'f: OK'; echo 'Infected files: 1'", true),
                ("echo 'f: OK'; echo 'Scanned files: ?'", true),
            ] {
                let t = fixture(output);
                let r = scan(
                    &[t.path().into()],
                    Mode::Folder,
                    Options::default(),
                    t.path(),
                    &AtomicBool::new(false),
                    |_| {},
                );
                assert_eq!(r.incomplete, incomplete, "{r:?}");
            }
        }

        #[test]
        fn refuses_symlink_or_relative_option() {
            let t = fixture("echo 'f: OK'");
            let link = t.path().join("link");
            std::os::unix::fs::symlink(t.path(), &link).unwrap();
            for path in [link, PathBuf::from("--help")] {
                let r = scan(
                    &[path],
                    Mode::Folder,
                    Options::default(),
                    t.path(),
                    &AtomicBool::new(false),
                    |_| {},
                );
                assert!(r.incomplete && r.scanned == 0);
            }
        }

        #[test]
        fn cancelled_keeps_hits() {
            let t = fixture("echo 'file: Test FOUND'\n/bin/sleep 15; exit 0");
            let cancel = AtomicBool::new(false);
            let r = scan(
                &[t.path().into()],
                Mode::Folder,
                Options::default(),
                t.path(),
                &cancel,
                |_| cancel.store(true, Ordering::Release),
            );
            assert!(r.incomplete && r.duration_ms < 3000, "{r:?}");
            assert_eq!(r.detections.len(), 1);
        }

        #[test]
        fn base_sans_fichier_principal_absente() {
            let t = fixture("exit 0");
            assert!(database(t.path()).unwrap().is_some());
            fs::remove_file(base(t.path()).unwrap().join("db/main.cvd")).unwrap();
            assert!(database(t.path())
                .unwrap()
                .is_none_or(|(d, _)| !d.starts_with(t.path())));
        }

        #[test]
        fn drains_stderr() {
            let t = fixture("i=0; while [ $i -lt 6000 ]; do echo 'WARNING: cannot read' >&2; i=$((i+1)); done; echo 'file: Test FOUND'; exit 2");
            let r = scan(
                &[t.path().into()],
                Mode::Folder,
                Options::default(),
                t.path(),
                &AtomicBool::new(false),
                |_| {},
            );
            assert!(r.incomplete);
            assert_eq!(r.detections.len(), 1);
        }

        #[test]
        fn freshclam_and_version() {
            let t = fixture("echo ClamAV-1.5.5");
            let dir = t.path().join("clamav");
            let cancel = AtomicBool::new(false);
            let script = r#"test "$1" = --config-file && test -s "$2" && test "$3" = --datadir && test -d "$4" || exit 2
echo 'daily.cld database is up-to-date'"#;
            tool(&dir, "freshclam", script);
            let mut events = Vec::new();
            let s = update_db(t.path(), &cancel, |p| events.push(p)).unwrap();
            assert_eq!(s.version.as_deref(), Some("ClamAV-1.5.5"));
            assert_eq!(s.database_at, Some(1700000000));
            assert!(events[0].current.contains("up-to-date"));
            tool(&dir, "freshclam", "echo 'ERROR: download failed'");
            assert!(update_db(t.path(), &cancel, |_| {})
                .unwrap_err()
                .to_string()
                .contains("download failed"));
            tool(&dir, "freshclam", "exit 2");
            assert!(update_db(t.path(), &cancel, |_| {}).is_err());
        }
    }

    #[test]
    fn options_de_l_analyse() {
        assert_eq!(
            Options::default().args(),
            ["--scan-archive=yes", "--detect-pua=no"]
        );
        let o = Options {
            archives: false,
            unwanted: true,
        };
        assert_eq!(o.args(), ["--scan-archive=no", "--detect-pua=yes"]);
    }
}
