//! Enregistre une **trace réelle** des événements d'analyse du moteur, sur une arborescence
//! générée dans un dossier temporaire (aucun accès aux vrais dossiers de l'utilisateur).
//! Sert à l'Animation Lab : les animations y sont pilotées par ces événements, rejoués avec
//! leurs horodatages d'origine (ou ralentis, ce que le Lab affiche).
//!
//! `cargo run -p cleanpeak-core --example trace_scan -- <sortie.json> [nombre_de_fichiers]`

use cleanpeak_core::scan::Roots;
use cleanpeak_core::{Engine, Settings};
use std::path::Path;
use std::sync::atomic::AtomicBool;
use std::time::{Duration, Instant, SystemTime};

fn file(p: &Path, bytes: usize, days: u64) {
    std::fs::create_dir_all(p.parent().unwrap()).unwrap();
    std::fs::write(p, vec![7u8; bytes]).unwrap();
    let t = SystemTime::now() - Duration::from_secs(days * 86_400);
    std::fs::File::options()
        .write(true)
        .open(p)
        .unwrap()
        .set_modified(t)
        .unwrap();
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let out = args.get(1).expect("chemin de sortie");
    let n: usize = args.get(2).and_then(|v| v.parse().ok()).unwrap_or(30_000);
    let dir = tempfile::tempdir().unwrap();
    let lad = dir.path().join("LocalAppData");
    let temp = lad.join("Temp");
    // Répartition inégale entre règles, comme sur un vrai poste : beaucoup de petits
    // fichiers temporaires, quelques gros caches de shaders, de rares rapports.
    let plan: [(&str, f64, usize); 5] = [
        ("Temp", 0.55, 4_096),
        ("D3DSCache", 0.2, 65_536),
        ("NVIDIA/DXCache", 0.15, 131_072),
        ("CrashDumps", 0.02, 1_048_576),
        ("Microsoft/Windows/WER/ReportArchive", 0.08, 16_384),
    ];
    let mut k = 0usize;
    for (sub, share, size) in plan {
        let count = (n as f64 * share) as usize;
        for i in 0..count {
            let ext = if sub == "CrashDumps" { "dmp" } else { "bin" };
            let age = if i % 3 == 0 { 1 } else { 40 }; // un tiers trop récent
            let p = lad
                .join(sub)
                .join(format!("d{:03}", i % 97))
                .join(format!("f{k:06}.{ext}"));
            file(&p, size / 64 + (k * 37) % 512, age);
            k += 1;
        }
    }
    std::fs::create_dir_all(&temp).unwrap();
    let engine = Engine::new(
        Roots {
            roaming_app_data: None,
            local_app_data: Some(lad.clone()),
            temp: Some(temp),
        },
        &lad.join("CleanPeakData"),
        false,
    )
    .unwrap();
    let cancel = AtomicBool::new(false);
    let start = Instant::now();
    let mut events = Vec::new();
    let report = engine
        .scan(&Settings::default(), &cancel, &mut |p| {
            events.push(serde_json::json!({ "t_ms": start.elapsed().as_secs_f64() * 1000.0, "progress": p }));
        })
        .expect("analyse");
    let total_ms = start.elapsed().as_secs_f64() * 1000.0;
    let json = serde_json::json!({
        "kind": "cleanpeak-scan-trace",
        "note": "Trace réelle du moteur sur une arborescence générée (dossier temporaire).",
        "files_generated": k,
        "duration_ms": total_ms,
        "events": events,
        // Résumé seulement (la liste des candidats ne sert pas aux animations).
        "report": {
            "rules": report.rules,
            "candidates": report.candidates.len(),
            "bytes": report.candidates.iter().map(|c| c.size).sum::<u64>(),
        },
    });
    std::fs::write(out, serde_json::to_vec_pretty(&json).unwrap()).unwrap();
    eprintln!(
        "{} événements en {:.0} ms, {} fichiers générés",
        events_len(&json),
        total_ms,
        k
    );
}

fn events_len(v: &serde_json::Value) -> usize {
    v["events"].as_array().map_or(0, |a| a.len())
}
