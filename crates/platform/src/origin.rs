//! Site d'où vient un fichier téléchargé. Windows le note dans le flux `Zone.Identifier` du fichier ; seul
//! le nom du site est gardé, jamais l'adresse complète (elle peut contenir un jeton).
use std::path::Path;

fn parse(text: &str) -> Option<String> {
    let value = |key: &str| {
        text.lines()
            .find_map(|l| l.trim().strip_prefix(key))
            .and_then(site)
    };
    // La page visitée parle plus que le serveur de fichiers qui a répondu.
    value("ReferrerUrl=").or_else(|| value("HostUrl="))
}

fn site(url: &str) -> Option<String> {
    let rest = url
        .strip_prefix("https://")
        .or_else(|| url.strip_prefix("http://"))?;
    let authority = rest.split(['/', '?', '#']).next()?;
    let host = authority.rsplit('@').next()?.split(':').next()?;
    let host = host.strip_prefix("www.").unwrap_or(host).to_lowercase();
    let ok = host.contains('.')
        && host.len() <= 253
        && host
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-'));
    ok.then_some(host)
}

/// `None` : Windows n'a rien noté (fichier créé ici, copié depuis une clé, flux retiré).
pub fn host(file: &Path) -> Option<String> {
    if !cfg!(windows) {
        return None;
    }
    use std::io::Read;
    let mut stream = file.as_os_str().to_owned();
    stream.push(":Zone.Identifier");
    let mut text = Vec::new();
    std::fs::File::open(stream)
        .ok()?
        .take(8192)
        .read_to_end(&mut text)
        .ok()?;
    parse(&String::from_utf8_lossy(&text))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn site_seul_jamais_l_adresse() {
        let z = "[ZoneTransfer]\r\nZoneId=3\r\nReferrerUrl=https://www.Exemple.fr/a?jeton=x\r\nHostUrl=https://cdn.exemple.net/f.zip\r\n";
        assert_eq!(parse(z).as_deref(), Some("exemple.fr"));
        assert_eq!(
            parse("HostUrl=https://moi:mdp@dl.exemple.net:8443/f").as_deref(),
            Some("dl.exemple.net")
        );
        for none in ["", "ZoneId=3", "HostUrl=about:internet", "HostUrl=https://"] {
            assert_eq!(parse(none), None, "{none}");
        }
    }

    #[cfg(windows)]
    #[test]
    fn flux_reel() {
        let f = std::env::temp_dir().join(format!("cp-origin-{}.txt", std::process::id()));
        std::fs::write(&f, "x").unwrap();
        assert_eq!(host(&f), None);
        let mut s = f.clone().into_os_string();
        s.push(":Zone.Identifier");
        std::fs::write(
            &s,
            "[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=https://exemple.fr/x\r\n",
        )
        .unwrap();
        assert_eq!(host(&f).as_deref(), Some("exemple.fr"));
        std::fs::remove_file(&f).unwrap();
    }
}
