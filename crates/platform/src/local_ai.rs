//! IA locale de l'Assistant : Ollama ou LM Studio, joints en 127.0.0.1 et nulle part ailleurs.
//! Client HTTP minimal, exprès : ni mandataire, ni redirection, ni autre adresse possibles, et chaque
//! attente s'interrompt au clic sur « Arrêter ». Les modèles qu'Ollama fait tourner sur ses serveurs
//! sont écartés : rien de ce que dit l'utilisateur ne doit quitter ce PC.
use crate::types::PlatformError;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    io::{BufRead, BufReader, ErrorKind, Read, Write},
    net::{Ipv4Addr, SocketAddr, TcpStream},
    time::{Duration, Instant},
};

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Engine {
    Ollama,
    LmStudio,
}

impl Engine {
    fn port(self) -> u16 {
        match self {
            Engine::Ollama => 11434,
            Engine::LmStudio => 1234,
        }
    }
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Model {
    pub id: String,
    pub size: Option<u64>,
}

#[derive(Serialize, Clone, Debug)]
pub struct Running {
    pub id: Engine,
    pub models: Vec<Model>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Suggested {
    pub id: &'static str,
    pub bytes: u64,
}

#[derive(Serialize, Clone, Debug)]
pub struct Status {
    pub engines: Vec<Running>,
    pub ollama_installed: bool,
    pub can_setup: bool,
    pub suggested: Option<Suggested>,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    System,
    User,
    Assistant,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Message {
    pub role: Role,
    pub content: String,
}

#[derive(Serialize, Clone, Debug, PartialEq, Default)]
pub struct Reply {
    pub text: String,
    pub stopped: bool,
    pub cut: bool,
}

const GIB: u64 = 1 << 30;
/// Modèles conseillés (Apache 2.0, bons en français), du plus grand au plus petit, avec la mémoire
/// installée qu'il faut pour laisser Windows respirer. Tailles lues dans le registre d'Ollama.
const MODELS: [(u64, Suggested); 3] = [
    (
        28 * GIB,
        Suggested {
            id: "qwen3.5:9b",
            bytes: 6_550_825_373,
        },
    ),
    (
        13 * GIB,
        Suggested {
            id: "qwen3.5:4b",
            bytes: 3_324_173_757,
        },
    ),
    (
        7 * GIB,
        Suggested {
            id: "qwen3.5:2b",
            bytes: 2_683_396_637,
        },
    ),
];
/// Chargement d'un modèle depuis un disque lent compris.
const SILENCE: Duration = Duration::from_secs(300);
const MAX_LINE: u64 = 1 << 20;
const MAX_REPLY: usize = 64 * 1024;
const MAX_INPUT: usize = 64 * 1024;
const TOKENS: u32 = 1024;

fn failed(m: impl Into<String>) -> PlatformError {
    PlatformError::Failed(m.into())
}

pub fn suggest(memory: u64) -> Option<Suggested> {
    MODELS
        .iter()
        .find(|(need, _)| memory >= *need)
        .map(|(_, m)| m.clone())
}

// ------------------------------------------------------------------ HTTP en boucle locale

enum Read1 {
    Line(String),
    End,
    Cancelled,
}

struct Response {
    reader: BufReader<TcpStream>,
    pending: Vec<u8>,
}

impl Response {
    fn line(&mut self, cancelled: &dyn Fn() -> bool) -> Result<Read1, PlatformError> {
        let since = Instant::now();
        loop {
            if cancelled() {
                return Ok(Read1::Cancelled);
            }
            let room = MAX_LINE.saturating_sub(self.pending.len() as u64);
            if room == 0 {
                return Err(failed(
                    "réponse illisible du moteur d'IA (ligne trop longue)",
                ));
            }
            // Un délai dépassé garde dans `pending` ce qui est déjà arrivé.
            match (&mut self.reader)
                .take(room)
                .read_until(b'\n', &mut self.pending)
            {
                Ok(_) if self.pending.is_empty() => return Ok(Read1::End),
                Ok(_)
                    if self.pending.len() as u64 >= MAX_LINE && !self.pending.ends_with(b"\n") => {}
                Ok(_) => {
                    let line = String::from_utf8_lossy(&self.pending).trim().to_string();
                    self.pending.clear();
                    return Ok(Read1::Line(line));
                }
                Err(e)
                    if matches!(
                        e.kind(),
                        ErrorKind::WouldBlock | ErrorKind::TimedOut | ErrorKind::Interrupted
                    ) =>
                {
                    if since.elapsed() > SILENCE {
                        return Err(failed("le moteur d'IA ne répond plus"));
                    }
                }
                Err(e) => return Err(failed(format!("liaison coupée avec le moteur d'IA : {e}"))),
            }
        }
    }

    fn rest(&mut self, cancelled: &dyn Fn() -> bool) -> Result<Option<String>, PlatformError> {
        let mut out = String::new();
        loop {
            match self.line(cancelled)? {
                Read1::Line(l) => out.push_str(&l),
                Read1::End => return Ok(Some(out)),
                Read1::Cancelled => return Ok(None),
            }
            if out.len() as u64 > 8 * MAX_LINE {
                return Err(failed("réponse trop longue du moteur d'IA"));
            }
        }
    }
}

/// `Ok(None)` : arrêté par l'utilisateur. HTTP/1.0 : la réponse n'est pas découpée, elle finit avec la liaison.
fn request(
    port: u16,
    path: &str,
    body: Option<&Value>,
    cancelled: &dyn Fn() -> bool,
) -> Result<Option<Response>, PlatformError> {
    let link = |e: std::io::Error| failed(format!("moteur d'IA injoignable : {e}"));
    let at = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
    let mut s = TcpStream::connect_timeout(&at, Duration::from_millis(800)).map_err(link)?;
    s.set_read_timeout(Some(Duration::from_millis(150)))
        .map_err(link)?;
    s.set_write_timeout(Some(Duration::from_secs(10)))
        .map_err(link)?;
    let body = body.map(Value::to_string).unwrap_or_default();
    let method = if body.is_empty() { "GET" } else { "POST" };
    write!(
        s,
        "{method} {path} HTTP/1.0\r\nHost: 127.0.0.1:{port}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    )
    .map_err(link)?;
    let mut r = Response {
        reader: BufReader::new(s),
        pending: vec![],
    };
    let Read1::Line(first) = r.line(cancelled)? else {
        return if cancelled() {
            Ok(None)
        } else {
            Err(failed("le moteur d'IA a fermé la liaison sans répondre"))
        };
    };
    let code: u16 = first
        .strip_prefix("HTTP/1.")
        .and_then(|l| l.split_whitespace().nth(1))
        .and_then(|c| c.parse().ok())
        .ok_or_else(|| failed("ce programme n'est pas un moteur d'IA"))?;
    loop {
        match r.line(cancelled)? {
            Read1::Line(h) if h.is_empty() => break,
            Read1::Line(h) => {
                let h = h.to_ascii_lowercase();
                if h.starts_with("transfer-encoding:") && h.contains("chunked") {
                    return Err(failed("réponse découpée non prise en charge"));
                }
            }
            Read1::End => return Err(failed("réponse incomplète du moteur d'IA")),
            Read1::Cancelled => return Ok(None),
        }
    }
    if code != 200 {
        let Some(text) = r.rest(cancelled)? else {
            return Ok(None);
        };
        let why = serde_json::from_str::<Value>(&text)
            .ok()
            .and_then(|v| error_of(&v))
            .unwrap_or_default();
        return Err(failed(
            format!("le moteur d'IA a refusé (code {code}) {why}")
                .trim_end()
                .to_string(),
        ));
    }
    Ok(Some(r))
}

fn error_of(v: &Value) -> Option<String> {
    let e = v.get("error")?;
    let text = e
        .as_str()
        .or_else(|| e.get("message")?.as_str())
        .unwrap_or("erreur non précisée");
    Some(text.chars().take(300).collect())
}

fn get(port: u16, path: &str) -> Result<Value, PlatformError> {
    let end = Instant::now() + Duration::from_secs(5);
    let late = || Instant::now() > end;
    let text = match request(port, path, None, &late)? {
        Some(mut r) => r.rest(&late)?,
        None => None,
    }
    .ok_or_else(|| failed("le moteur d'IA met trop de temps à répondre"))?;
    serde_json::from_str(&text).map_err(|_| failed("réponse illisible du moteur d'IA"))
}

// ------------------------------------------------------------------ modèles

fn valid_model(id: &str) -> bool {
    !id.is_empty() && id.len() <= 200 && !id.chars().any(char::is_control)
}

/// Modèles de conversation présents sur ce PC.
fn ollama_models(v: &Value) -> Vec<Model> {
    let filled = |m: &Value, k: &str| m[k].as_str().is_some_and(|s| !s.is_empty());
    v["models"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|m| !filled(m, "remote_host") && !filled(m, "remote_model"))
        .filter(|m| {
            m["capabilities"]
                .as_array()
                .is_none_or(|c| c.iter().any(|x| x == "completion"))
        })
        .filter_map(|m| {
            let id = m["name"].as_str()?;
            let remote = id.ends_with(":cloud") || id.ends_with("-cloud");
            (valid_model(id) && !remote && !id.contains("embed")).then(|| Model {
                id: id.into(),
                size: m["size"].as_u64(),
            })
        })
        .collect()
}

fn lmstudio_models(v: &Value) -> Vec<Model> {
    v["data"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|m| m["type"].as_str().is_none_or(|t| t == "llm" || t == "vlm"))
        .filter_map(|m| m["id"].as_str())
        .filter(|id| valid_model(id) && !id.contains("embed"))
        .map(|id| Model {
            id: id.into(),
            size: None,
        })
        .collect()
}

fn models(e: Engine, port: u16) -> Result<Vec<Model>, PlatformError> {
    match e {
        Engine::Ollama => get(port, "/api/tags").map(|v| ollama_models(&v)),
        // L'interface propre à LM Studio donne le type de chaque modèle ; l'autre existe partout.
        Engine::LmStudio => get(port, "/api/v0/models")
            .or_else(|_| get(port, "/v1/models"))
            .map(|v| lmstudio_models(&v)),
    }
}

/// Un moteur absent est le cas normal : il ne figure pas dans la liste, sans erreur.
pub fn status() -> Status {
    let memory = sysinfo::System::new_with_specifics(
        sysinfo::RefreshKind::nothing()
            .with_memory(sysinfo::MemoryRefreshKind::nothing().with_ram()),
    )
    .map(|s| s.total_memory())
    // Mémoire inconnue : aucun modèle conseillé plutôt qu'un trop gros.
    .unwrap_or(0);
    let found = |e: Engine| {
        models(e, e.port())
            .ok()
            .map(|models| Running { id: e, models })
    };
    let (a, b) = std::thread::scope(|s| {
        let b = s.spawn(|| found(Engine::LmStudio));
        (found(Engine::Ollama), b.join().ok().flatten())
    });
    Status {
        engines: a.into_iter().chain(b).collect(),
        ollama_installed: ollama_exe().is_some(),
        can_setup: cfg!(windows),
        suggested: suggest(memory),
    }
}

// ------------------------------------------------------------------ conversation

/// Raisonnement écrit entre balises par certains modèles : jamais montré, même inachevé.
fn visible(raw: &str) -> String {
    let mut out = String::new();
    let mut rest = raw;
    while let Some(i) = rest.find("<think>") {
        out.push_str(&rest[..i]);
        match rest[i..].find("</think>") {
            Some(j) => rest = &rest[i + j + "</think>".len()..],
            None => return out.trim_start().into(),
        }
    }
    // Balise en train d'arriver.
    let cut = (1.."<think>".len())
        .rev()
        .find(|n| rest.ends_with(&"<think>"[..*n]))
        .unwrap_or(0);
    out.push_str(&rest[..rest.len() - cut]);
    out.trim_start().into()
}

#[derive(Default)]
struct Piece {
    text: String,
    end: bool,
    cut: bool,
}

fn piece(e: Engine, line: &str) -> Result<Piece, PlatformError> {
    let data = match e {
        Engine::Ollama => line,
        Engine::LmStudio => match line.strip_prefix("data:") {
            Some(d) => d.trim(),
            // Ligne vide, commentaire ou nom d'événement ; une panne peut arriver sans préfixe.
            None if !line.starts_with('{') => return Ok(Piece::default()),
            None => line,
        },
    };
    if data.is_empty() {
        return Ok(Piece::default());
    }
    if data == "[DONE]" {
        return Ok(Piece {
            end: true,
            ..Piece::default()
        });
    }
    let v: Value =
        serde_json::from_str(data).map_err(|_| failed("réponse illisible du moteur d'IA"))?;
    if let Some(m) = error_of(&v) {
        return Err(failed(m));
    }
    let (text, reason, end) = match e {
        Engine::Ollama => (
            &v["message"]["content"],
            &v["done_reason"],
            v["done"] == true,
        ),
        Engine::LmStudio => {
            let c = &v["choices"][0];
            (&c["delta"]["content"], &c["finish_reason"], false)
        }
    };
    Ok(Piece {
        text: text.as_str().unwrap_or_default().into(),
        end,
        cut: reason == "length",
    })
}

/// Pose la question et rend la réponse entière ; `on_text` reçoit chaque nouveau morceau visible.
pub fn chat(
    engine: Engine,
    model: &str,
    messages: &[Message],
    cancelled: &dyn Fn() -> bool,
    on_text: &mut dyn FnMut(&str),
) -> Result<Reply, PlatformError> {
    chat_at(engine, engine.port(), model, messages, cancelled, on_text)
}

fn chat_at(
    engine: Engine,
    port: u16,
    model: &str,
    messages: &[Message],
    cancelled: &dyn Fn() -> bool,
    on_text: &mut dyn FnMut(&str),
) -> Result<Reply, PlatformError> {
    if messages.is_empty() || messages.iter().map(|m| m.content.len()).sum::<usize>() > MAX_INPUT {
        return Err(failed("question vide ou trop longue"));
    }
    // Relu ici : le modèle doit être installé sur ce PC, quoi que demande l'interface.
    if !models(engine, port)?.iter().any(|m| m.id == model) {
        return Err(failed("ce modèle n'est plus installé sur ce PC"));
    }
    let (path, body) = match engine {
        Engine::Ollama => (
            "/api/chat",
            json!({ "model": model, "messages": messages, "stream": true, "think": false,
                "options": { "num_ctx": 8192, "num_predict": TOKENS, "temperature": 0.3 } }),
        ),
        Engine::LmStudio => (
            "/v1/chat/completions",
            json!({ "model": model, "messages": messages, "stream": true, "max_tokens": TOKENS, "temperature": 0.3 }),
        ),
    };
    let (mut raw, mut shown, mut cut) = (String::new(), 0, false);
    let done = |text: String, stopped, cut| Reply {
        text: text.trim_end().into(),
        stopped,
        cut,
    };
    let Some(mut r) = request(port, path, Some(&body), cancelled)? else {
        return Ok(done(String::new(), true, false));
    };
    loop {
        let p = match r.line(cancelled)? {
            Read1::Line(l) => piece(engine, &l)?,
            Read1::Cancelled => return Ok(done(visible(&raw), true, false)),
            Read1::End => return Err(failed("la réponse s'est interrompue avant la fin")),
        };
        raw.push_str(&p.text);
        cut |= p.cut;
        let seen = visible(&raw);
        if let Some(new) = seen.get(shown..).filter(|n| !n.is_empty()) {
            on_text(new);
            shown = seen.len();
        }
        if p.end || raw.len() > MAX_REPLY {
            return Ok(done(seen, false, cut || !p.end));
        }
    }
}

// ------------------------------------------------------------------ installation (Windows)

fn ollama_exe() -> Option<std::path::PathBuf> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::Shell::FOLDERID_LocalAppData;
        crate::roots::known_folder(&FOLDERID_LocalAppData)
            .map(|p| p.join(r"Programs\Ollama\ollama.exe"))
            .filter(|p| p.is_file())
    }
    #[cfg(not(windows))]
    {
        None
    }
}

/// Installe Ollama par winget, qui vérifie l'empreinte de l'installateur officiel.
pub fn install() -> Result<(), PlatformError> {
    if !cfg!(windows) {
        return Err(PlatformError::Unsupported);
    }
    if ollama_exe().is_some() {
        return Ok(());
    }
    let r = crate::winget::install("Ollama.Ollama")?;
    if ollama_exe().is_some() {
        return Ok(());
    }
    Err(failed(format!(
        "l'installation d'Ollama n'a pas abouti ({}, code {:#010x})",
        r.detail,
        r.code.unwrap_or_default()
    )))
}

/// Démarre Ollama sans fenêtre et attend qu'il réponde.
pub fn start(cancelled: &dyn Fn() -> bool) -> Result<(), PlatformError> {
    let up = || get(Engine::Ollama.port(), "/api/version").is_ok();
    if up() {
        return Ok(());
    }
    let exe = ollama_exe().ok_or_else(|| failed("Ollama n'est pas installé"))?;
    let mut cmd = std::process::Command::new(exe);
    cmd.arg("serve")
        .env("OLLAMA_HOST", "127.0.0.1:11434")
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    cmd.spawn()
        .map_err(|e| failed(format!("Ollama ne démarre pas : {e}")))?;
    let end = Instant::now() + Duration::from_secs(40);
    while Instant::now() < end {
        if cancelled() || up() {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(400));
    }
    Err(failed("Ollama a été lancé mais ne répond pas"))
}

/// Télécharge un modèle de la liste conseillée. `Ok(false)` : arrêté ; Ollama reprendra où il en était.
pub fn pull(
    model: &str,
    cancelled: &dyn Fn() -> bool,
    progress: &mut dyn FnMut(u64, u64),
) -> Result<bool, PlatformError> {
    if !MODELS.iter().any(|(_, m)| m.id == model) {
        return Err(failed("modèle inconnu"));
    }
    pull_at(Engine::Ollama.port(), model, cancelled, progress)
}

fn pull_at(
    port: u16,
    model: &str,
    cancelled: &dyn Fn() -> bool,
    progress: &mut dyn FnMut(u64, u64),
) -> Result<bool, PlatformError> {
    let Some(mut r) = request(
        port,
        "/api/pull",
        Some(&json!({ "model": model, "stream": true })),
        cancelled,
    )?
    else {
        return Ok(false);
    };
    // Un modèle est fait de plusieurs fichiers, annoncés au fur et à mesure.
    let mut parts: HashMap<String, (u64, u64)> = HashMap::new();
    let mut told = Instant::now() - Duration::from_secs(1);
    loop {
        let line = match r.line(cancelled)? {
            Read1::Line(l) if l.is_empty() => continue,
            Read1::Line(l) => l,
            Read1::Cancelled => return Ok(false),
            Read1::End => return Err(failed("le téléchargement s'est interrompu")),
        };
        let v: Value =
            serde_json::from_str(&line).map_err(|_| failed("réponse illisible d'Ollama"))?;
        if let Some(m) = error_of(&v) {
            return Err(failed(m));
        }
        if let (Some(d), Some(total)) = (v["digest"].as_str(), v["total"].as_u64()) {
            parts.insert(d.into(), (v["completed"].as_u64().unwrap_or(0), total));
        }
        let end = v["status"] == "success";
        if !parts.is_empty() && (end || told.elapsed() >= Duration::from_millis(200)) {
            told = Instant::now();
            let (done, total) = parts.values().fold((0, 0), |a, p| (a.0 + p.0, a.1 + p.1));
            progress(done, total);
        }
        if end {
            return Ok(true);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{net::TcpListener, sync::mpsc};

    const TAGS: &str = r#"{"models":[{"name":"local:4b","size":7},{"name":"gros:cloud","size":0},{"name":"x:1","remote_host":"https://ollama.com"},{"name":"nomic-embed-text:latest"},{"name":"v:1","capabilities":["embedding"]}]}"#;

    /// Faux moteur : une réponse par liaison, dans l'ordre ; rend les requêtes reçues.
    fn serve(replies: Vec<String>, hold: bool) -> (u16, mpsc::Receiver<String>) {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            for reply in replies {
                let (s, _) = l.accept().unwrap();
                let mut r = BufReader::new(s.try_clone().unwrap());
                let (mut head, mut len) = (String::new(), 0);
                loop {
                    let mut line = String::new();
                    r.read_line(&mut line).unwrap();
                    if let Some(n) = line.strip_prefix("Content-Length: ") {
                        len = n.trim().parse().unwrap();
                    }
                    head.push_str(&line);
                    if line == "\r\n" {
                        break;
                    }
                }
                let mut body = vec![0; len];
                r.read_exact(&mut body).unwrap();
                tx.send(head + &String::from_utf8(body).unwrap()).unwrap();
                (&s).write_all(reply.as_bytes()).unwrap();
                if hold {
                    std::thread::sleep(Duration::from_secs(3));
                }
            }
        });
        (port, rx)
    }
    fn ok(body: &str) -> String {
        format!("HTTP/1.0 200 OK\r\nContent-Type: application/json\r\n\r\n{body}")
    }
    fn ask(
        e: Engine,
        port: u16,
        model: &str,
        stop: &dyn Fn() -> bool,
    ) -> (Result<Reply, PlatformError>, Vec<String>) {
        let m = [Message {
            role: Role::User,
            content: "Bonjour é".into(),
        }];
        let mut parts = vec![];
        let r = chat_at(e, port, model, &m, stop, &mut |t| parts.push(t.into()));
        (r, parts)
    }

    #[test]
    fn modele_selon_la_memoire() {
        assert_eq!(suggest(32 * GIB).unwrap().id, "qwen3.5:9b");
        assert_eq!(suggest(16 * GIB - GIB / 2).unwrap().id, "qwen3.5:4b");
        assert_eq!(suggest(8 * GIB - GIB / 4).unwrap().id, "qwen3.5:2b");
        assert!(suggest(4 * GIB).is_none());
    }

    #[test]
    fn modeles_distants_et_non_conversationnels_ecartes() {
        let l = ollama_models(&serde_json::from_str(TAGS).unwrap());
        assert_eq!(
            l,
            [Model {
                id: "local:4b".into(),
                size: Some(7)
            }]
        );
        let v = json!({ "data": [{ "id": "a", "type": "llm" }, { "id": "b", "type": "embeddings" }, { "id": "c" }] });
        assert_eq!(lmstudio_models(&v).len(), 2);
    }

    #[test]
    fn ollama_au_fil_de_l_eau_sans_raisonnement() {
        let (port, rx) = serve(
            vec![
                ok(TAGS),
                ok("{\"message\":{\"content\":\"<thi\"}}\n{\"message\":{\"content\":\"nk>secret</think>Bon\"}}\n{\"message\":{\"content\":\"jour é\"}}\n{\"message\":{\"content\":\"\"},\"done\":true,\"done_reason\":\"length\"}\n"),
            ],
            false,
        );
        let (r, parts) = ask(Engine::Ollama, port, "local:4b", &|| false);
        assert_eq!(
            r.unwrap(),
            Reply {
                text: "Bonjour é".into(),
                stopped: false,
                cut: true
            }
        );
        assert_eq!(parts, ["Bon", "jour é"]);
        rx.recv().unwrap();
        let sent = rx.recv().unwrap();
        assert!(
            sent.starts_with("POST /api/chat HTTP/1.0\r\nHost: 127.0.0.1:")
                && sent.contains("\"think\":false")
        );
    }

    #[test]
    fn lmstudio_et_pannes() {
        let tags = || ok(r#"{"data":[{"id":"m","type":"llm"}]}"#);
        let (port, _rx) = serve(
            vec![
                tags(),
                ok("data: {\"choices\":[{\"delta\":{\"content\":\"Oui\"}}]}\n\ndata: {\"choices\":[{\"delta\":{},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n"),
                tags(),
                "HTTP/1.0 500 Non\r\n\r\n{\"error\":{\"message\":\"mémoire insuffisante\"}}".into(),
                tags(),
                ok("data: {\"choices\":[{\"delta\":{\"content\":\"Ou\"}}]}\n\n"),
            ],
            false,
        );
        let go = || ask(Engine::LmStudio, port, "m", &|| false).0;
        assert_eq!(go().unwrap().text, "Oui");
        assert!(go()
            .unwrap_err()
            .to_string()
            .contains("mémoire insuffisante"));
        // Coupée avant la marque de fin : une panne, pas une réponse.
        assert!(go().unwrap_err().to_string().contains("interrompue"));
    }

    #[test]
    fn modele_distant_refuse_meme_demande_expres() {
        let (port, _rx) = serve(vec![ok(TAGS)], false);
        assert!(ask(Engine::Ollama, port, "gros:cloud", &|| false)
            .0
            .is_err());
    }

    #[test]
    fn arret_pendant_le_silence_du_modele() {
        let (port, _rx) = serve(vec![ok(TAGS)], false);
        models(Engine::Ollama, port).unwrap();
        let (port, _rx) = serve(vec![ok("{\"status\":\"pulling\"}\n")], true);
        let since = Instant::now();
        let r = pull_at(
            port,
            "x",
            &|| since.elapsed() > Duration::from_millis(400),
            &mut |_, _| {},
        );
        assert!(!r.unwrap() && since.elapsed() < Duration::from_secs(2));
    }

    #[test]
    fn telechargement_additionne_les_fichiers() {
        let (port, _rx) = serve(
            vec![ok("{\"status\":\"a\",\"digest\":\"1\",\"total\":10,\"completed\":4}\n{\"status\":\"b\",\"digest\":\"2\",\"total\":30,\"completed\":30}\n{\"status\":\"a\",\"digest\":\"1\",\"total\":10,\"completed\":10}\n{\"status\":\"success\"}\n")],
            false,
        );
        let mut seen = vec![];
        assert!(pull_at(port, "x", &|| false, &mut |d, t| seen.push((d, t))).unwrap());
        assert_eq!(seen.last(), Some(&(40, 40)));
        assert!(pull("inconnu", &|| false, &mut |_, _| {}).is_err());
    }
}
