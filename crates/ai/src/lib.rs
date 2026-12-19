//! L'Assistant se branche à l'IA que l'utilisateur a déjà : un moteur de ce PC (Ollama, LM Studio), son agent
//! (Hermes, OpenClaw), un service en ligne avec SA clé, ou toute adresse compatible avec l'API d'OpenAI.
//! Pas d'abonnement Claude ni ChatGPT : leurs éditeurs réservent cette connexion à leurs applications.
//! Les clés ne reviennent jamais à l'interface et ne partent qu'à l'adresse pour laquelle elles ont été données.
mod http;
pub mod ollama;

use cleanpeak_platform::secrets;
use http::{error_of, Line, Lines, Request};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    net::Ipv4Addr,
    sync::Mutex,
    time::{Duration, Instant},
};

pub type Stop<'a> = &'a dyn Fn() -> bool;

#[derive(Debug, Clone, PartialEq)]
pub struct AiError {
    /// `ai_key`, `ai_quota`, `ai_missing`, `ai_unreachable`, `ai_refused`, `ai_failed`.
    pub code: &'static str,
    pub message: String,
}
pub(crate) fn fail(code: &'static str, message: impl Into<String>) -> AiError {
    AiError {
        code,
        message: message.into(),
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Hash)]
#[serde(rename_all = "lowercase")]
pub enum Provider {
    Ollama,
    LmStudio,
    Hermes,
    OpenClaw,
    Anthropic,
    OpenAi,
    Gemini,
    Mistral,
    OpenRouter,
    Custom,
}
use Provider::*;

#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    /// Le modèle tourne sur ce PC : rien n'en sort.
    Local,
    /// Agent de l'utilisateur : il a ses propres outils, et peut agir.
    Agent,
    Cloud,
    Custom,
}

const ALL: [Provider; 10] = [
    Ollama, LmStudio, Hermes, OpenClaw, Anthropic, OpenAi, Gemini, Mistral, OpenRouter, Custom,
];

impl Provider {
    fn kind(self) -> Kind {
        match self {
            Ollama | LmStudio => Kind::Local,
            Hermes | OpenClaw => Kind::Agent,
            Custom => Kind::Custom,
            _ => Kind::Cloud,
        }
    }
    fn on_this_pc(self) -> bool {
        matches!(self.kind(), Kind::Local | Kind::Agent)
    }
    fn base(self) -> &'static str {
        match self {
            Ollama => "http://127.0.0.1:11434",
            LmStudio => "http://127.0.0.1:1234/v1",
            Hermes => "http://127.0.0.1:8642/v1",
            OpenClaw => "http://127.0.0.1:18789/v1",
            Anthropic => "https://api.anthropic.com/v1",
            OpenAi => "https://api.openai.com/v1",
            Gemini => "https://generativelanguage.googleapis.com/v1beta/openai",
            Mistral => "https://api.mistral.ai/v1",
            OpenRouter => "https://openrouter.ai/api/v1",
            Custom => "",
        }
    }
    fn slot(self) -> String {
        format!("ia/{self:?}").to_lowercase()
    }
}

#[derive(Serialize, Deserialize, Clone, Default)]
struct Access {
    url: Option<String>,
    key: Option<String>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Model {
    pub id: String,
    pub label: Option<String>,
    pub size: Option<u64>,
}

#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum State {
    Ready,
    /// Trouvé sur ce PC, mais il demande sa clé.
    NeedsKey,
    /// Pas installé, pas lancé, ou aucune clé donnée.
    Absent,
    Error,
}

#[derive(Serialize, Clone, Debug)]
pub struct Source {
    pub id: Provider,
    pub kind: Kind,
    pub state: State,
    pub models: Vec<Model>,
    /// Une clé ou une adresse a été donnée : elle peut être oubliée.
    pub saved: bool,
    pub url: Option<String>,
    pub error: Option<String>,
}

#[derive(Serialize, Clone, Debug)]
pub struct Status {
    pub sources: Vec<Source>,
    /// Les clés survivent à la fermeture (coffre de Windows).
    pub keeps_keys: bool,
    pub ollama_installed: bool,
    /// L'application peut installer et démarrer Ollama sur ce système.
    pub can_setup: bool,
    pub suggested: Option<ollama::Suggested>,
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

const MAX_REPLY: usize = 64 * 1024;
const MAX_INPUT: usize = 64 * 1024;
/// Version de l'API d'Anthropic ; elle refuse `temperature`.
const ANTHROPIC_VERSION: &str = "2026-10-21";

/// Accès en cours de session ; sous Windows, une copie est dans le coffre.
#[derive(Default)]
pub struct Ai {
    keys: Mutex<HashMap<Provider, Access>>,
}

impl Ai {
    fn access(&self, p: Provider) -> Result<Option<Access>, AiError> {
        let mut keys = self.keys.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(a) = keys.get(&p) {
            return Ok(Some(a.clone()));
        }
        let Some(text) = secrets::read(&p.slot()).map_err(|e| fail("ai_failed", e.to_string()))?
        else {
            return Ok(None);
        };
        let a: Access = serde_json::from_str(&text)
            .map_err(|_| fail("ai_failed", "clé enregistrée illisible"))?;
        keys.insert(p, a.clone());
        Ok(Some(a))
    }

    fn look(&self, p: Provider) -> Source {
        let (access, unread) = match self.access(p) {
            Ok(a) => (a, None),
            Err(e) => (None, Some(e.message)),
        };
        let saved = access.is_some();
        let access = access.unwrap_or_default();
        let found = if let Some(e) = unread {
            Err(fail("ai_failed", e))
        } else if saved || p.on_this_pc() {
            models(p, &access)
        } else {
            Err(fail("ai_absent", ""))
        };
        let (state, models, error) = match found {
            Ok(m) => (State::Ready, m, None),
            Err(e) => match e.code {
                "ai_absent" => (State::Absent, vec![], None),
                // Moteur non lancé : le cas normal, pas une panne.
                "ai_unreachable" if p.on_this_pc() => (State::Absent, vec![], None),
                "ai_key" if !saved => (State::NeedsKey, vec![], None),
                // Un autre programme occupe ce port. OpenClaw, lui, répond ainsi tant que son accès est fermé.
                _ if !saved && p.on_this_pc() && !(p == OpenClaw && e.code == "ai_missing") => {
                    (State::Absent, vec![], None)
                }
                _ => (State::Error, vec![], Some(e.message)),
            },
        };
        Source {
            id: p,
            kind: p.kind(),
            state,
            models,
            saved,
            url: access.url,
            error,
        }
    }

    pub fn status(&self) -> Status {
        let sources = std::thread::scope(|s| {
            ALL.map(|p| s.spawn(move || self.look(p)))
                .into_iter()
                .filter_map(|h| h.join().ok())
                .collect()
        });
        Status {
            sources,
            keeps_keys: secrets::AVAILABLE,
            ollama_installed: ollama::exe().is_some(),
            can_setup: cfg!(windows),
            suggested: ollama::suggest_here(),
        }
    }

    /// Essaie la clé (et l'adresse) avant de les garder : une clé refusée n'est jamais enregistrée.
    pub fn connect(&self, p: Provider, key: &str, url: Option<&str>) -> Result<Source, AiError> {
        let key = key.trim();
        let a = Access {
            key: (!key.is_empty()).then(|| key.into()),
            url: match (p, url) {
                (Custom, Some(u)) => Some(address(u)?),
                (Custom, None) => return Err(fail("ai_address", "adresse manquante")),
                _ => None,
            },
        };
        if a.key.is_none() && p != Custom {
            return Err(fail("ai_key", "clé manquante"));
        }
        if p == OpenRouter {
            // Sa liste de modèles est publique : elle ne dirait rien de la clé.
            get(p, &a, "/key").map_err(|e| redact(e, &a))?;
        }
        if models(p, &a)?.is_empty() {
            return Err(fail(
                "ai_missing",
                "aucun modèle de conversation à cette adresse",
            ));
        }
        if secrets::AVAILABLE {
            let text = serde_json::to_string(&a).map_err(|e| fail("ai_failed", e.to_string()))?;
            secrets::write(&p.slot(), &text).map_err(|e| fail("ai_failed", e.to_string()))?;
        }
        self.keys
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(p, a);
        Ok(self.look(p))
    }

    pub fn forget(&self, p: Provider) -> Result<(), AiError> {
        secrets::delete(&p.slot()).map_err(|e| fail("ai_failed", e.to_string()))?;
        self.keys
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&p);
        Ok(())
    }

    /// Pose la question et rend la réponse entière ; `on_text` reçoit chaque nouveau morceau visible.
    pub fn chat(
        &self,
        p: Provider,
        model: &str,
        messages: &[Message],
        stop: Stop,
        on_text: &mut dyn FnMut(&str),
    ) -> Result<Reply, AiError> {
        let access = match self.access(p)? {
            Some(a) => a,
            None if p.on_this_pc() => Access::default(),
            None => return Err(fail("ai_key", "aucune clé enregistrée pour ce service")),
        };
        chat(p, &access, model, messages, stop, on_text)
    }
}

/// Adresse d'un serveur compatible OpenAI. En clair seulement sur le réseau privé : ailleurs, la clé et les
/// questions seraient lisibles en chemin.
fn address(raw: &str) -> Result<String, AiError> {
    let bad = |m: &str| Err(fail("ai_address", m));
    let Ok(u) = reqwest::Url::parse(raw.trim()) else {
        return bad("adresse invalide : elle commence par https:// ou http://");
    };
    let Some(host) = u.host_str() else {
        return bad("adresse invalide");
    };
    if !u.username().is_empty()
        || u.password().is_some()
        || u.query().is_some()
        || u.fragment().is_some()
    {
        return bad("mettez la clé dans son champ, pas dans l'adresse");
    }
    let private = host == "localhost"
        || host == "[::1]"
        || host.ends_with(".local")
        || host.parse::<Ipv4Addr>().is_ok_and(|ip| {
            let o = ip.octets();
            ip.is_loopback() || ip.is_private() || (o[0] == 100 && o[1] & 0xc0 == 64)
        });
    if !(u.scheme() == "https" || (u.scheme() == "http" && private)) {
        return bad("hors de votre réseau, l'adresse doit commencer par https://");
    }
    let s = u.as_str().trim_end_matches('/');
    let s = s
        .strip_suffix("/chat/completions")
        .or_else(|| s.strip_suffix("/models"))
        .unwrap_or(s);
    Ok(if u.path() == "/" {
        format!("{s}/v1")
    } else {
        s.into()
    })
}

/// Certains services recopient la clé dans leur message d'erreur.
fn redact(mut e: AiError, a: &Access) -> AiError {
    if let Some(k) = &a.key {
        e.message = e.message.replace(k, "…");
    }
    e
}

fn open(
    p: Provider,
    a: &Access,
    path: &str,
    body: Option<&Value>,
    stop: Stop,
) -> Result<Option<Lines>, AiError> {
    let mut headers = vec![];
    if let Some(k) = &a.key {
        if p == Anthropic {
            headers.push(("x-api-key", k.clone()));
        } else {
            headers.push(("authorization", format!("Bearer {k}")));
        }
    }
    if p == Anthropic {
        headers.push(("anthropic-version", ANTHROPIC_VERSION.into()));
    }
    // Une adresse n'est acceptée que pour « Custom » : une clé connue ne part jamais ailleurs.
    let base = match p {
        // Les essais visent un faux serveur.
        _ if cfg!(test) && a.url.is_some() => a.url.as_deref().unwrap_or_default(),
        Custom => a
            .url
            .as_deref()
            .ok_or_else(|| fail("ai_address", "adresse manquante"))?,
        _ => p.base(),
    };
    http::open(
        Request {
            url: format!("{base}{path}"),
            body,
            headers,
            local: p.on_this_pc() || base.starts_with("http://"),
        },
        stop,
    )
    .map_err(|e| redact(e, a))
}

fn get(p: Provider, a: &Access, path: &str) -> Result<Value, AiError> {
    // Moteur absent : la connexion échoue d'elle-même en moins d'une seconde. Ce délai ne sert qu'à un
    // moteur lancé mais occupé (Ollama, juste après le téléchargement d'un modèle de plusieurs Go).
    let end = Instant::now() + Duration::from_secs(20);
    let late = || Instant::now() > end;
    let text = match open(p, a, path, None, &late)? {
        Some(mut r) => r.rest(&late)?,
        None => None,
    }
    .ok_or_else(|| fail("ai_unreachable", "l'IA met trop de temps à répondre"))?;
    serde_json::from_str(&text)
        .map_err(|_| fail("ai_failed", "cette adresse ne répond pas comme une IA"))
}

// ------------------------------------------------------------------ modèles

fn models(p: Provider, a: &Access) -> Result<Vec<Model>, AiError> {
    let path = match p {
        Ollama => "/api/tags",
        Anthropic => "/models?limit=1000",
        _ => "/models",
    };
    Ok(parse_models(p, &get(p, a, path)?))
}

fn parse_models(p: Provider, v: &Value) -> Vec<Model> {
    let items = if p == Ollama {
        &v["models"]
    } else {
        &v["data"]
    };
    let mut l: Vec<(i64, Model)> = items
        .as_array()
        .into_iter()
        .flatten()
        .filter(|m| talks(p, m))
        .filter_map(|m| {
            let id = m[if p == Ollama { "name" } else { "id" }].as_str()?;
            let ok = !id.is_empty() && id.len() <= 200 && !id.chars().any(char::is_control);
            let label = m["display_name"]
                .as_str()
                .or(m["name"].as_str())
                .filter(|l| *l != id);
            ok.then(|| {
                (
                    m["created"].as_i64().unwrap_or(0),
                    Model {
                        id: id.into(),
                        label: label.map(|l| l.chars().take(80).collect()),
                        size: m["size"].as_u64(),
                    },
                )
            })
        })
        .collect();
    // Les plus récents d'abord ; l'ordre du service est gardé s'il ne date pas ses modèles.
    l.sort_by_key(|(at, _)| -at);
    if p == Anthropic {
        l.sort_by_key(|(_, m)| m.id != "claude-opus-5-5");
    }
    l.into_iter().map(|(_, m)| m).collect()
}

/// Le modèle sait tenir une conversation, et, pour Ollama, tourne vraiment sur ce PC.
fn talks(p: Provider, m: &Value) -> bool {
    let id = m["id"].as_str().or(m["name"].as_str()).unwrap_or_default();
    let filled = |k: &str| m[k].as_str().is_some_and(|s| !s.is_empty());
    if id.contains("embed") {
        return false;
    }
    match p {
        Ollama => {
            !filled("remote_host")
                && !filled("remote_model")
                && !id.ends_with(":cloud")
                && !id.ends_with("-cloud")
                && m["capabilities"]
                    .as_array()
                    .is_none_or(|c| c.iter().any(|x| x == "completion"))
        }
        OpenAi => {
            let other = [
                "audio",
                "realtime",
                "image",
                "tts",
                "transcribe",
                "search",
                "instruct",
                "moderation",
                "codex",
            ];
            let known = id.starts_with("gpt-")
                || id.starts_with("chatgpt-")
                || (id.starts_with('o') && id[1..].starts_with(|c: char| c.is_ascii_digit()));
            known && !other.iter().any(|o| id.contains(o))
        }
        Mistral => m["capabilities"]["completion_chat"] != false,
        Gemini => {
            id.contains("gemini")
                && !["image", "tts", "live", "audio"]
                    .iter()
                    .any(|o| id.contains(o))
        }
        _ => true,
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
    /// Dernier morceau.
    end: bool,
    /// Le modèle a dit pourquoi il s'arrête : la liaison peut se fermer sans autre marque.
    finished: bool,
    cut: bool,
}

fn piece(p: Provider, line: &str) -> Result<Piece, AiError> {
    let data = match line.strip_prefix("data:") {
        Some(d) => d.trim(),
        // Ollama : un objet par ligne. Ailleurs, ligne vide, commentaire ou nom d'événement.
        None if line.starts_with('{') => line,
        None => return Ok(Piece::default()),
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
        serde_json::from_str(data).map_err(|_| fail("ai_failed", "réponse illisible de l'IA"))?;
    if let Some(m) = error_of(&v) {
        return Err(fail("ai_failed", m));
    }
    let (text, reason, end) = match p {
        Ollama => (
            &v["message"]["content"],
            &v["done_reason"],
            v["done"] == true,
        ),
        Anthropic => (
            &v["delta"]["text"],
            &v["delta"]["stop_reason"],
            v["type"] == "message_stop",
        ),
        _ => {
            let c = &v["choices"][0];
            (&c["delta"]["content"], &c["finish_reason"], false)
        }
    };
    let reason = reason.as_str().unwrap_or_default();
    if matches!(reason, "refusal" | "content_filter") {
        return Err(fail(
            "ai_refused",
            "le modèle n'a pas voulu répondre à cette demande",
        ));
    }
    Ok(Piece {
        text: text.as_str().unwrap_or_default().into(),
        end,
        finished: !reason.is_empty(),
        cut: matches!(reason, "length" | "max_tokens"),
    })
}

fn body(p: Provider, model: &str, messages: &[Message]) -> (&'static str, Value) {
    match p {
        Ollama => (
            "/api/chat",
            json!({ "model": model, "messages": messages, "stream": true, "think": false,
                "options": { "num_ctx": 8192, "num_predict": 1024, "temperature": 0.3 } }),
        ),
        Anthropic => {
            let system: Vec<&str> = messages
                .iter()
                .filter(|m| m.role == Role::System)
                .map(|m| m.content.as_str())
                .collect();
            // La conversation doit commencer par l'utilisateur.
            let talk: Vec<&Message> = messages
                .iter()
                .filter(|m| m.role != Role::System)
                .skip_while(|m| m.role == Role::Assistant)
                .collect();
            (
                "/messages",
                json!({ "model": model, "system": system.join("\n\n"), "messages": talk, "stream": true, "max_tokens": 8192 }),
            )
        }
        _ => {
            let mut b = json!({ "model": model, "messages": messages, "stream": true });
            // Les agents et les serveurs inconnus gardent leurs propres limites.
            match p {
                OpenAi => b["max_completion_tokens"] = json!(8192),
                Gemini | Mistral => b["max_tokens"] = json!(8192),
                LmStudio | OpenRouter => b["max_tokens"] = json!(2048),
                _ => {}
            }
            ("/chat/completions", b)
        }
    }
}

fn chat(
    p: Provider,
    a: &Access,
    model: &str,
    messages: &[Message],
    stop: Stop,
    on_text: &mut dyn FnMut(&str),
) -> Result<Reply, AiError> {
    if messages.is_empty() || messages.iter().map(|m| m.content.len()).sum::<usize>() > MAX_INPUT {
        return Err(fail("ai_failed", "question vide ou trop longue"));
    }
    // Relu ici pour les moteurs locaux : un modèle distant d'Ollama est refusé, quoi que demande l'interface.
    if p.kind() == Kind::Local && !models(p, a)?.iter().any(|m| m.id == model) {
        return Err(fail(
            "ai_missing",
            "ce modèle n'est plus installé sur ce PC",
        ));
    }
    let (path, body) = body(p, model, messages);
    let (mut raw, mut shown) = (String::new(), 0);
    let (mut cut, mut finished) = (false, false);
    let done = |text: String, stopped, cut| Reply {
        text: text.trim_end().into(),
        stopped,
        cut,
    };
    let Some(mut r) = open(p, a, path, Some(&body), stop)? else {
        return Ok(done(String::new(), true, false));
    };
    loop {
        let part = match r.next(stop)? {
            Line::Text(l) => piece(p, &l).map_err(|e| redact(e, a))?,
            Line::Stopped => return Ok(done(visible(&raw), true, false)),
            Line::End if finished => Piece {
                end: true,
                ..Piece::default()
            },
            Line::End => {
                return Err(fail(
                    "ai_unreachable",
                    "la réponse s'est interrompue avant la fin",
                ))
            }
        };
        raw.push_str(&part.text);
        cut |= part.cut;
        finished |= part.finished;
        let seen = visible(&raw);
        if let Some(new) = seen.get(shown..).filter(|n| !n.is_empty()) {
            on_text(new);
            shown = seen.len();
        }
        if part.end || raw.len() > MAX_REPLY {
            return Ok(done(seen, false, cut || !part.end));
        }
    }
}

#[cfg(test)]
mod tests;
