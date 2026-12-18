use super::*;

fn safe_name(name: &str) -> io::Result<PathBuf> {
    let mut path = PathBuf::new();
    for part in name.trim_end_matches('/').split('/') {
        let stem = part
            .split('.')
            .next()
            .unwrap()
            .trim_end()
            .to_ascii_uppercase();
        if part.is_empty()
            || part.ends_with(['.', ' '])
            || part.contains(['\\', ':', '\0'])
            || matches!(
                stem.as_str(),
                "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
            )
            || ((stem.starts_with("COM") || stem.starts_with("LPT")) && stem.chars().count() == 4)
        {
            return Err(io::Error::other(format!("chemin ZIP refusé {name}")));
        }
        path.push(part);
    }
    Ok(path)
}

fn verify(file: &mut fs::File, size: u64, digest: &str, cancel: &AtomicBool) -> io::Result<()> {
    use sha2::{Digest, Sha256};
    use std::io::Seek;
    file.rewind()?;
    if file.metadata()?.len() != size {
        return Err(io::Error::other("taille ClamAV incorrecte"));
    }
    let mut hash = Sha256::new();
    let mut buffer = vec![0; 128 * 1024];
    loop {
        if cancel.load(Ordering::Acquire) {
            return Err(io::Error::other("installation arrêtée"));
        }
        let n = file.read(&mut buffer)?;
        if n == 0 {
            break;
        }
        hash.update(&buffer[..n]);
    }
    if hash
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect::<String>()
        != digest
    {
        return Err(io::Error::other("empreinte ClamAV incorrecte"));
    }
    file.rewind()?;
    Ok(())
}

fn extract(file: fs::File, dir: &Path, cancel: &AtomicBool) -> io::Result<PathBuf> {
    let mut zip = zip::ZipArchive::new(file).map_err(io::Error::other)?;
    let mut root = None;
    for i in 0..zip.len() {
        if cancel.load(Ordering::Acquire) {
            return Err(io::Error::other("installation arrêtée"));
        }
        let mut entry = zip.by_index(i).map_err(io::Error::other)?;
        if entry.is_symlink() || entry.enclosed_name().is_none() {
            return Err(io::Error::other("entrée ZIP interdite"));
        }
        let path = dir.join(safe_name(&entry.name().map_err(io::Error::other)?)?);
        if entry.is_dir() {
            fs::create_dir_all(path)?;
            continue;
        }
        let parent = path.parent().unwrap();
        fs::create_dir_all(parent)?;
        let mut out = fs::File::create_new(&path)?;
        if io::copy(&mut entry, &mut out)? != entry.size() {
            return Err(io::Error::other("fichier ZIP tronqué"));
        }
        if path.file_name().is_some_and(|s| s == "clamscan.exe") {
            root = Some(parent.to_owned());
        }
    }
    root.filter(|p| p.join("freshclam.exe").is_file())
        .ok_or_else(|| io::Error::other("archive ClamAV incomplète"))
}

#[cfg(windows)]
pub fn install(
    data: &Path,
    cancel: &AtomicBool,
    mut progress: impl FnMut(Progress),
) -> io::Result<Status> {
    use std::os::windows::fs::OpenOptionsExt;
    const URL: &str = "https://github.com/Cisco-Talos/clamav/releases/download/clamav-1.5.5/clamav-1.5.5.win.x64.zip";
    const HASH: &str = "90169f5e551010bfbd0208b50d9b2fa8988ef396cccbd46b0cc8cae03e22a4a4";
    const SIZE: u64 = 225800047;
    let dir = base(data)?;
    let dest = dir.join("bin");
    if dest.try_exists()? {
        if !dest.join("clamscan.exe").is_file() || !dest.join("freshclam.exe").is_file() {
            return Err(io::Error::other("installation ClamAV existante incomplète"));
        }
        return status(data);
    }
    fs::create_dir_all(&dir)?;
    let _guard = DirGuard::open(&dir)?;
    let stage = tempfile::Builder::new()
        .prefix("installation-")
        .tempdir_in(&dir)?;
    let archive = stage.path().join("clamav.zip");
    let curl = roots::known_folder(&windows_sys::Win32::UI::Shell::FOLDERID_System)
        .ok_or_else(|| io::Error::other("dossier système introuvable"))?
        .join("curl.exe");
    let mut cmd = command(&curl);
    cmd.args([
        "-q",
        "--fail",
        "--silent",
        "--show-error",
        "--location",
        "--proto",
        "=https",
        "--proto-redir",
        "=https",
        "--max-filesize",
        &SIZE.to_string(),
        "--output",
    ])
    .arg(&archive)
    .arg(URL);
    let mut phase = |name: &str| {
        progress(Progress {
            operation: "install",
            current: name.into(),
            scanned: 0,
        })
    };
    phase("download");
    let mut log = String::new();
    let code = run(&mut cmd, cancel, Duration::from_secs(1800), |bytes, _| {
        log.push_str(&String::from_utf8_lossy(bytes))
    })?;
    if code != Some(0) {
        return Err(io::Error::other(format!(
            "téléchargement interrompu ({code:?}) {log}"
        )));
    }
    phase("verify");
    // Conserver le même handle exclusif entre vérification et décompression.
    let mut file = fs::OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(archive)?;
    verify(&mut file, SIZE, HASH, cancel)?;
    phase("extract");
    let root = extract(file, &stage.path().join("unpacked"), cancel)?;
    if cancel.load(Ordering::Acquire) {
        return Err(io::Error::other("installation arrêtée"));
    }
    // Refuser une installation inutilisable (ex. DLL manquante) avant publication.
    let mut version = String::new();
    let code = run(
        command(&root.join("clamscan.exe")).arg("--version"),
        cancel,
        Duration::from_secs(15),
        |line, _| version.push_str(&String::from_utf8_lossy(line)),
    )?;
    if code != Some(0) || !version.contains("1.5.5") {
        return Err(io::Error::other(format!(
            "ClamAV 1.5.5 inutilisable ({code:?}) {version}"
        )));
    }
    fs::rename(root, dest)?;
    stage.close()?;
    status(data)
}

#[test]
fn zip_slip() {
    for name in [
        "../bad",
        "a/../bad",
        "/bad",
        "C:/bad",
        "a\\..\\bad",
        "a:x",
        "aux.txt",
        "a/.. /b",
        "//server/share",
    ] {
        assert!(safe_name(name).is_err(), "{name}");
    }
    assert_eq!(
        safe_name("clamav/bin/clamscan.exe").unwrap(),
        Path::new("clamav/bin/clamscan.exe")
    );
}

#[test]
fn extraction_confinee() {
    use std::io::Write;
    for name in ["bundle/clamscan.exe", "../escape"] {
        let temp = tempfile::tempdir().unwrap();
        let mut writer = zip::ZipWriter::new(tempfile::tempfile().unwrap());
        for entry in ["bundle/freshclam.exe", name] {
            writer
                .start_file(entry, zip::write::SimpleFileOptions::default())
                .unwrap();
            writer.write_all(b"fixture").unwrap();
        }
        let result = extract(
            writer.finish().unwrap(),
            &temp.path().join("stage"),
            &AtomicBool::new(false),
        );
        assert_eq!(result.is_ok(), name.starts_with("bundle/"));
        assert!(!temp.path().join("escape").exists());
    }
}

#[test]
fn verify_before_extract() {
    use std::io::Write;
    let mut file = tempfile::tempfile().unwrap();
    file.write_all(b"abc").unwrap();
    let digest = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
    let cancel = AtomicBool::new(false);
    assert!(verify(&mut file, 4, digest, &cancel).is_err());
    assert!(verify(&mut file, 3, "wrong", &cancel).is_err());
    verify(&mut file, 3, digest, &cancel).unwrap();
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes).unwrap();
    assert_eq!(bytes, b"abc");
}
