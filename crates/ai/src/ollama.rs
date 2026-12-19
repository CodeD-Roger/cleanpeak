//! IA locale en un clic, pour qui n'en a pas : Ollama installé par winget (qui vérifie l'empreinte de
//! l'installateur officiel), démarré sans fenêtre, puis un modèle adapté à la mémoire. Seulement sur demande.
use crate::{
    fail, get,
    http::{error_of, Line},
    open, Access, AiError, Provider, Stop,
};
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    path::PathBuf,
    process::{Command, Stdio},
    time::{Duration, Instant},
};

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Suggested {
    pub id: &'static str,
    pub bytes: u64,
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

fn suggest(memory: u64) -> Option<Suggested> {
    MODELS
        .iter()
        .find(|(need, _)| memory >= *need)
        .map(|(_, m)| m.clone())
}

pub fn suggest_here() -> Option<Suggested> {
    let kind = sysinfo::RefreshKind::nothing()
        .with_memory(sysinfo::MemoryRefreshKind::nothing().with_ram());
    // Mémoire inconnue : aucun modèle conseillé plutôt qu'un trop gros.
    sysinfo::System::new_with_specifics(kind)
        .ok()
        .and_then(|s| suggest(s.total_memory()))
}

pub(crate) fn exe() -> Option<PathBuf> {
    // Emplacement fixé par l'installateur officiel, pour l'utilisateur seul.
    std::env::var_os("LOCALAPPDATA")
        .filter(|_| cfg!(windows))
        .map(|p| PathBuf::from(p).join(r"Programs\Ollama\ollama.exe"))
        .filter(|p| p.is_absolute() && p.is_file())
}

pub fn install() -> Result<(), AiError> {
    if exe().is_some() {
        return Ok(());
    }
    let r = cleanpeak_platform::winget::install("Ollama.Ollama")
        .map_err(|e| fail("ai_failed", e.to_string()))?;
    if exe().is_some() {
        return Ok(());
    }
    let code = r.code.unwrap_or_default();
    Err(fail(
        "ai_failed",
        format!(
            "l'installation d'Ollama n'a pas abouti ({}, code {code:#010x})",
            r.detail
        ),
    ))
}

/// Démarre Ollama sans fenêtre et attend qu'il réponde.
pub fn start(stop: Stop) -> Result<(), AiError> {
    let up = || get(Provider::Ollama, &Access::default(), "/api/version").is_ok();
    if up() {
        return Ok(());
    }
    let exe = exe().ok_or_else(|| fail("ai_missing", "Ollama n'est pas installé"))?;
    let mut cmd = Command::new(exe);
    cmd.arg("serve")
        .env("OLLAMA_HOST", "127.0.0.1:11434")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    cmd.spawn()
        .map_err(|e| fail("ai_failed", format!("Ollama ne démarre pas : {e}")))?;
    let end = Instant::now() + Duration::from_secs(40);
    while Instant::now() < end {
        if stop() || up() {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(400));
    }
    Err(fail(
        "ai_unreachable",
        "Ollama a été lancé mais ne répond pas",
    ))
}

/// Télécharge un modèle de la liste conseillée. `Ok(false)` : arrêté ; Ollama reprendra où il en était.
pub fn pull(model: &str, stop: Stop, progress: &mut dyn FnMut(u64, u64)) -> Result<bool, AiError> {
    if !MODELS.iter().any(|(_, m)| m.id == model) {
        return Err(fail("ai_missing", "modèle inconnu"));
    }
    pull_from(&Access::default(), model, stop, progress)
}

pub(crate) fn pull_from(
    a: &Access,
    model: &str,
    stop: Stop,
    progress: &mut dyn FnMut(u64, u64),
) -> Result<bool, AiError> {
    let body = json!({ "model": model, "stream": true });
    let Some(mut r) = open(Provider::Ollama, a, "/api/pull", Some(&body), stop)? else {
        return Ok(false);
    };
    // Un modèle est fait de plusieurs fichiers, annoncés au fur et à mesure.
    let mut parts: HashMap<String, (u64, u64)> = HashMap::new();
    let mut told: Option<Instant> = None;
    loop {
        let line = match r.next(stop)? {
            Line::Text(l) if l.is_empty() => continue,
            Line::Text(l) => l,
            Line::Stopped => return Ok(false),
            Line::End => return Err(fail("ai_unreachable", "le téléchargement s'est interrompu")),
        };
        let v: Value = serde_json::from_str(&line)
            .map_err(|_| fail("ai_failed", "réponse illisible d'Ollama"))?;
        if let Some(m) = error_of(&v) {
            return Err(fail("ai_failed", m));
        }
        if let (Some(d), Some(total)) = (v["digest"].as_str(), v["total"].as_u64()) {
            parts.insert(d.into(), (v["completed"].as_u64().unwrap_or(0), total));
        }
        let end = v["status"] == "success";
        let due = told.is_none_or(|t| t.elapsed() >= Duration::from_millis(200));
        if !parts.is_empty() && (end || due) {
            told = Some(Instant::now());
            let (done, total) = parts.values().fold((0, 0), |s, p| (s.0 + p.0, s.1 + p.1));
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
    #[test]
    fn modele_selon_la_memoire() {
        assert_eq!(suggest(32 * GIB).unwrap().id, "qwen3.5:9b");
        assert_eq!(suggest(16 * GIB - GIB / 2).unwrap().id, "qwen3.5:4b");
        assert_eq!(suggest(8 * GIB - GIB / 4).unwrap().id, "qwen3.5:2b");
        assert!(suggest(4 * GIB).is_none());
        assert!(pull("inconnu", &|| false, &mut |_, _| {}).is_err());
    }
}
