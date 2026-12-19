use super::*;
use std::{
    io::{BufRead, BufReader, Read, Write},
    net::TcpListener,
    sync::mpsc::{channel, Receiver},
};

const TAGS: &str = r#"{"models":[{"name":"local:4b","size":7},{"name":"gros:cloud","size":0},{"name":"x:1","remote_host":"https://ollama.com"},{"name":"nomic-embed-text:latest"},{"name":"v:1","capabilities":["embedding"]}]}"#;

/// Faux serveur : une réponse par liaison, dans l'ordre ; rend les requêtes reçues, en minuscules.
fn serve(replies: Vec<String>, hold: bool) -> (Access, Receiver<String>) {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = Some(format!("http://{}", l.local_addr().unwrap()));
    let (tx, rx) = channel();
    std::thread::spawn(move || {
        for reply in replies {
            let (s, _) = l.accept().unwrap();
            let mut r = BufReader::new(s.try_clone().unwrap());
            let (mut head, mut len) = (String::new(), 0);
            loop {
                let mut line = String::new();
                r.read_line(&mut line).unwrap();
                let low = line.to_lowercase();
                if let Some(n) = low.strip_prefix("content-length: ") {
                    len = n.trim().parse().unwrap();
                }
                head.push_str(&low);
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
    let key = Some("cle-secrete".into());
    (Access { url, key }, rx)
}
fn http(code: u16, body: &str) -> String {
    format!("HTTP/1.1 {code} X\r\nConnection: close\r\n\r\n{body}")
}
fn ok(body: &str) -> String {
    http(200, body)
}
fn msg(role: Role, content: &str) -> Message {
    Message {
        role,
        content: content.into(),
    }
}
fn ask(p: Provider, a: &Access, model: &str, stop: Stop) -> (Result<Reply, AiError>, Vec<String>) {
    let m = [
        msg(Role::System, "règles"),
        msg(Role::Assistant, "avant"),
        msg(Role::User, "Bonjour é"),
    ];
    let mut parts = vec![];
    let r = chat(p, a, model, &m, stop, &mut |t| parts.push(t.into()));
    (r, parts)
}

#[test]
fn ollama_au_fil_de_l_eau_sans_raisonnement() {
    let (a, rx) = serve(
        vec![
            ok(TAGS),
            ok("{\"message\":{\"content\":\"<thi\"}}\n{\"message\":{\"content\":\"nk>secret</think>Bon\"}}\n{\"message\":{\"content\":\"jour é\"}}\n{\"message\":{\"content\":\"\"},\"done\":true,\"done_reason\":\"length\"}\n"),
        ],
        false,
    );
    let (r, parts) = ask(Ollama, &a, "local:4b", &|| false);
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
    assert!(sent.starts_with("post /api/chat ") && sent.contains("\"think\":false"));
}

#[test]
fn modele_distant_d_ollama_refuse_meme_demande_expres() {
    let l = parse_models(Ollama, &serde_json::from_str(TAGS).unwrap());
    assert_eq!(
        l.iter().map(|m| m.id.as_str()).collect::<Vec<_>>(),
        ["local:4b"]
    );
    let (a, _rx) = serve(vec![ok(TAGS)], false);
    assert_eq!(
        ask(Ollama, &a, "gros:cloud", &|| false).0.unwrap_err().code,
        "ai_missing"
    );
}

#[test]
fn anthropic_selon_son_propre_format() {
    let (a, rx) = serve(
        vec![
            ok("event: message_start\ndata: {\"type\":\"message_start\",\"message\":{}}\n\nevent: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"index\":0,\"delta\":{\"type\":\"thinking_delta\",\"thinking\":\"hm\"}}\n\nevent: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"index\":1,\"delta\":{\"type\":\"text_delta\",\"text\":\"Oui\"}}\n\ndata: {\"type\":\"message_delta\",\"delta\":{\"stop_reason\":\"end_turn\"}}\n\ndata: {\"type\":\"message_stop\"}\n\n"),
            ok("data: {\"type\":\"message_delta\",\"delta\":{\"stop_reason\":\"refusal\"}}\n\n"),
        ],
        false,
    );
    assert_eq!(ask(Anthropic, &a, "m", &|| false).0.unwrap().text, "Oui");
    let sent = rx.recv().unwrap();
    assert!(
        sent.starts_with("post /messages ")
            && sent.contains("x-api-key: cle-secrete")
            && sent.contains("anthropic-version: 2026-10-21")
    );
    assert!(
        !sent.contains("authorization") && !sent.contains("avant") && !sent.contains("temperature")
    );
    assert!(sent.contains("\"system\":\"règles\""));
    assert_eq!(
        ask(Anthropic, &a, "m", &|| false).0.unwrap_err().code,
        "ai_refused"
    );
}

#[test]
fn agent_outils_et_attente_ignores_puis_texte() {
    let (a, rx) = serve(
        vec![ok(": keepalive\n\nevent: hermes.tool.progress\ndata: {\"tool\":\"terminal\"}\n\ndata: {\"choices\":[{\"delta\":{\"content\":\"Fait\"}}]}\n\ndata: {\"choices\":[{\"delta\":{},\"finish_reason\":\"stop\"}]}\n\n")],
        false,
    );
    // Fermée sans [DONE], mais le modèle avait dit qu'il avait fini.
    assert_eq!(
        ask(Hermes, &a, "hermes-agent", &|| false).0.unwrap().text,
        "Fait"
    );
    assert!(rx
        .recv()
        .unwrap()
        .contains("authorization: bearer cle-secrete"));
}

#[test]
fn pannes_classees_et_cle_jamais_recopiee() {
    let (a, _rx) = serve(
        vec![
            http(401, "{\"error\":{\"message\":\"clé cle-secrete refusée\"}}"),
            http(429, "{}"),
            ok("data: {\"choices\":[{\"delta\":{\"content\":\"Ou\"}}]}\n\n"),
            "HTTP/1.1 302 X\r\nLocation: http://127.0.0.1:1/\r\nConnection: close\r\n\r\n".into(),
        ],
        false,
    );
    let go = || ask(OpenAi, &a, "m", &|| false).0.unwrap_err();
    let refused = go();
    assert_eq!(refused.code, "ai_key");
    assert!(
        !refused.message.contains("cle-secrete"),
        "{}",
        refused.message
    );
    assert_eq!(go().code, "ai_quota");
    // Coupée avant la marque de fin : une panne, pas une réponse.
    assert_eq!(go().code, "ai_unreachable");
    // Une redirection n'est jamais suivie : la clé ne part pas ailleurs.
    assert_eq!(go().code, "ai_failed");
}

#[test]
fn arret_pendant_le_silence() {
    let (a, _rx) = serve(vec![ok("{\"status\":\"pulling\"}\n")], true);
    let since = Instant::now();
    let stop = || since.elapsed() > Duration::from_millis(400);
    assert!(!ollama::pull_from(&a, "x", &stop, &mut |_, _| {}).unwrap());
    assert!(since.elapsed() < Duration::from_secs(2));
}

#[test]
fn telechargement_additionne_les_fichiers() {
    let (a, _rx) = serve(
        vec![ok("{\"status\":\"a\",\"digest\":\"1\",\"total\":10,\"completed\":4}\n{\"status\":\"b\",\"digest\":\"2\",\"total\":30,\"completed\":30}\n{\"status\":\"a\",\"digest\":\"1\",\"total\":10,\"completed\":10}\n{\"status\":\"success\"}\n")],
        false,
    );
    let mut seen = vec![];
    assert!(ollama::pull_from(&a, "x", &|| false, &mut |d, t| seen.push((d, t))).unwrap());
    assert_eq!(seen.last(), Some(&(40, 40)));
}

#[test]
fn adresse_en_clair_seulement_sur_le_reseau_prive() {
    let good = |u: &str| address(u).unwrap();
    assert_eq!(
        good("http://192.168.1.20:11434"),
        "http://192.168.1.20:11434/v1"
    );
    assert_eq!(
        good("http://mac.local:1234/v1/"),
        "http://mac.local:1234/v1"
    );
    assert_eq!(
        good("https://ia.exemple.fr/v1/chat/completions"),
        "https://ia.exemple.fr/v1"
    );
    for bad in [
        "http://ia.exemple.fr",
        "http://8.8.8.8",
        "ftp://localhost",
        "https://moi:cle@ia.fr",
        "https://ia.fr?key=1",
        "pas une adresse",
        "http://localhost.pirate.fr",
    ] {
        assert_eq!(address(bad).unwrap_err().code, "ai_address", "{bad}");
    }
}

#[test]
fn modeles_de_conversation_les_plus_recents_d_abord() {
    let v = json!({ "data": [{ "id": "gpt-a", "created": 1 }, { "id": "gpt-b", "created": 9 }, { "id": "gpt-b-realtime", "created": 10 }, { "id": "o3", "created": 5 }, { "id": "omni-moderation", "created": 11 }] });
    let ids = |p, v: &Value| {
        parse_models(p, v)
            .into_iter()
            .map(|m| m.id)
            .collect::<Vec<_>>()
    };
    assert_eq!(ids(OpenAi, &v), ["gpt-b", "o3", "gpt-a"]);
    let v = json!({ "data": [{ "id": "claude-x" }, { "id": "claude-opus-5-5" }] });
    assert_eq!(ids(Anthropic, &v), ["claude-opus-5-5", "claude-x"]);
}

#[test]
fn une_cle_refusee_n_est_pas_gardee() {
    let ai = Ai::default();
    assert_eq!(
        ai.connect(Anthropic, "  ", None).unwrap_err().code,
        "ai_key"
    );
    let (a, _rx) = serve(
        vec![
            http(401, "{}"),
            ok("{\"data\":[{\"id\":\"m\"}]}"),
            ok("{\"data\":[{\"id\":\"m\"}]}"),
        ],
        false,
    );
    let url = a.url.as_deref();
    assert_eq!(ai.connect(Custom, "k", url).unwrap_err().code, "ai_key");
    assert!(ai.keys.lock().unwrap().is_empty());
    if cfg!(not(windows)) {
        let s = ai.connect(Custom, "k", url).unwrap();
        assert!(s.saved && s.state == State::Ready && s.models.len() == 1);
        ai.forget(Custom).unwrap();
        assert!(ai.keys.lock().unwrap().is_empty());
    }
}
