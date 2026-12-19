//! Liaison HTTP commune : jamais de redirection (une clé ne part qu'à l'adresse prévue), et chaque attente
//! s'interrompt au clic sur « Arrêter ».
use crate::{fail, AiError, Stop};
use reqwest::{Client, Method, Response};
use serde_json::Value;
use std::{
    sync::Once,
    time::{Duration, Instant},
};
use tokio::{runtime::Runtime, time::timeout};

/// Chargement d'un modèle depuis un disque lent, ou réflexion d'un agent.
const SILENCE: Duration = Duration::from_secs(300);
const STEP: Duration = Duration::from_millis(150);
const MAX_LINE: usize = 1 << 20;

pub struct Request<'a> {
    pub url: String,
    pub body: Option<&'a Value>,
    pub headers: Vec<(&'static str, String)>,
    /// Moteur de ce PC : aucun mandataire.
    pub local: bool,
}

pub struct Lines {
    rt: Runtime,
    response: Response,
    buf: Vec<u8>,
    ended: bool,
}

pub enum Line {
    Text(String),
    End,
    Stopped,
}

fn client(local: bool) -> Result<Client, AiError> {
    static TLS: Once = Once::new();
    TLS.call_once(|| {
        // Le même que la mise à jour à distance ; échoue seulement si elle l'a déjà posé. L'autre fournisseur
        // demanderait un compilateur C de plus pour Windows.
        #[allow(deprecated)]
        let _ = rustls::crypto::ring::default_provider().install_default();
    });
    let b = Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(if local {
            Duration::from_millis(800)
        } else {
            Duration::from_secs(10)
        });
    if local { b.no_proxy() } else { b }
        .build()
        .map_err(|e| fail("ai_failed", format!("liaison impossible : {e}")))
}

/// Cause utile d'une panne : celle de `reqwest` cite l'adresse, la suivante dit pourquoi.
fn unreachable(e: reqwest::Error) -> AiError {
    let e = e.without_url();
    let mut why: &dyn std::error::Error = &e;
    while let Some(next) = why.source() {
        why = next;
    }
    fail("ai_unreachable", format!("IA injoignable : {why}"))
}

/// Attend `f` par petits pas. `Ok(None)` : arrêté.
fn wait<T>(
    rt: &Runtime,
    stop: Stop,
    f: impl std::future::Future<Output = Result<T, reqwest::Error>>,
) -> Result<Option<T>, AiError> {
    rt.block_on(async {
        let since = Instant::now();
        let mut f = std::pin::pin!(f);
        loop {
            if stop() {
                return Ok(None);
            }
            match timeout(STEP, &mut f).await {
                Ok(r) => return r.map(Some).map_err(unreachable),
                Err(_) if since.elapsed() > SILENCE => {
                    return Err(fail("ai_unreachable", "l'IA ne répond plus"))
                }
                Err(_) => {}
            }
        }
    })
}

/// `Ok(None)` : arrêté par l'utilisateur.
pub fn open(q: Request, stop: Stop) -> Result<Option<Lines>, AiError> {
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|e| fail("ai_failed", e.to_string()))?;
    let method = if q.body.is_some() {
        Method::POST
    } else {
        Method::GET
    };
    let mut r = client(q.local)?.request(method, &q.url);
    for (k, v) in &q.headers {
        let mut v = reqwest::header::HeaderValue::from_str(v)
            .map_err(|_| fail("ai_key", "cette clé contient des caractères interdits"))?;
        v.set_sensitive(true);
        r = r.header(*k, v);
    }
    if let Some(b) = q.body {
        r = r
            .header("content-type", "application/json")
            .body(b.to_string());
    }
    let Some(response) = wait(&rt, stop, r.send())? else {
        return Ok(None);
    };
    let code = response.status().as_u16();
    let mut lines = Lines {
        rt,
        response,
        buf: vec![],
        ended: false,
    };
    if code == 200 {
        return Ok(Some(lines));
    }
    let Some(text) = lines.rest(stop)? else {
        return Ok(None);
    };
    let why = serde_json::from_str::<Value>(&text)
        .ok()
        .and_then(|v| error_of(&v));
    let kind = match code {
        401 | 403 => "ai_key",
        402 | 429 => "ai_quota",
        404 | 405 => "ai_missing",
        _ => "ai_failed",
    };
    let why = why.map(|w| format!(" : {w}")).unwrap_or_default();
    Err(fail(
        kind,
        format!("l'IA a refusé la demande (code {code}){why}"),
    ))
}

pub fn error_of(v: &Value) -> Option<String> {
    let e = v.get("error").filter(|e| !e.is_null())?;
    let text = e
        .as_str()
        .or_else(|| e.get("message")?.as_str())
        .unwrap_or("erreur non précisée");
    Some(text.chars().take(300).collect())
}

impl Lines {
    pub fn next(&mut self, stop: Stop) -> Result<Line, AiError> {
        loop {
            if let Some(i) = self.buf.iter().position(|b| *b == b'\n') {
                let line = self.buf.drain(..=i).collect::<Vec<_>>();
                return Ok(Line::Text(String::from_utf8_lossy(&line).trim().into()));
            }
            if self.ended {
                if self.buf.is_empty() {
                    return Ok(Line::End);
                }
                let line = std::mem::take(&mut self.buf);
                return Ok(Line::Text(String::from_utf8_lossy(&line).trim().into()));
            }
            if self.buf.len() > MAX_LINE {
                return Err(fail(
                    "ai_failed",
                    "réponse illisible de l'IA (ligne trop longue)",
                ));
            }
            match wait(&self.rt, stop, self.response.chunk())? {
                None => return Ok(Line::Stopped),
                Some(Some(b)) => self.buf.extend_from_slice(&b),
                Some(None) => self.ended = true,
            }
        }
    }

    pub fn rest(&mut self, stop: Stop) -> Result<Option<String>, AiError> {
        // Les listes de modèles tiennent sur une seule ligne de plusieurs mégaoctets.
        while !self.ended {
            if self.buf.len() > 16 * MAX_LINE {
                return Err(fail("ai_failed", "réponse trop longue de l'IA"));
            }
            match wait(&self.rt, stop, self.response.chunk())? {
                None => return Ok(None),
                Some(Some(b)) => self.buf.extend_from_slice(&b),
                Some(None) => self.ended = true,
            }
        }
        Ok(Some(
            String::from_utf8_lossy(&std::mem::take(&mut self.buf)).into(),
        ))
    }
}
