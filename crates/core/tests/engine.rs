//! Tests du moteur, exclusivement dans des dossiers temporaires.

use cleanpeak_core::model::{DeletionMode, RuleStatus, SkipReason};
use cleanpeak_core::scan::Roots;
use cleanpeak_core::{Engine, EngineError, Settings};
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::time::{Duration, SystemTime};

struct Env {
    _dir: tempfile::TempDir,
    lad: PathBuf,
    temp: PathBuf,
    data: PathBuf,
}

fn env() -> Env {
    let dir = tempfile::tempdir().unwrap();
    let lad = dir.path().join("LocalAppData");
    let temp = lad.join("Temp");
    std::fs::create_dir_all(&temp).unwrap();
    let data = lad.join("CleanPeak");
    Env {
        lad,
        temp,
        data,
        _dir: dir,
    }
}

fn old_file(p: &Path, bytes: usize, days: u64) {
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

fn engine(e: &Env) -> Engine {
    let roots = Roots {
        roaming_app_data: None,
        local_app_data: Some(e.lad.clone()),
        temp: Some(e.temp.clone()),
    };
    Engine::new(roots, &e.data, true).unwrap()
}

fn scan(eng: &Engine, s: &Settings) -> cleanpeak_core::model::ScanReport {
    eng.scan(s, &AtomicBool::new(false), &mut |_| {}).unwrap()
}

fn ids(r: &cleanpeak_core::model::ScanReport) -> Vec<String> {
    r.candidates.iter().map(|c| c.id.clone()).collect()
}

#[test]
fn scan_is_read_only_and_respects_age() {
    let e = env();
    old_file(&e.temp.join("old.tmp"), 100, 30);
    old_file(&e.temp.join("recent.tmp"), 100, 1);
    old_file(&e.temp.join("sub/deep.log"), 50, 30);
    let eng = engine(&e);
    let r = scan(&eng, &Settings::default());
    let names: Vec<_> = r
        .candidates
        .iter()
        .map(|c| c.display_path.replace('\\', "/"))
        .collect();
    assert!(names.contains(&"old.tmp".to_string()));
    assert!(names.contains(&"sub/deep.log".to_string()));
    assert!(!names.iter().any(|n| n.contains("recent")));
    assert_eq!(r.total_bytes, 150);
    assert!(r.skipped.iter().any(|s| s.reason == SkipReason::TooRecent));
    // Rien n'a bougé.
    assert!(e.temp.join("old.tmp").exists());
    // Les règles sans dossier sont signalées, pas en erreur.
    assert!(r.rules.iter().any(|v| v.status == RuleStatus::RootMissing));
}

#[test]
fn cleanup_moves_to_quarantine_and_reports_honest_metrics() {
    let e = env();
    old_file(&e.temp.join("a.tmp"), 1000, 30);
    old_file(&e.lad.join("D3DSCache/x/blob.bin"), 500, 60);
    let eng = engine(&e);
    let r = scan(&eng, &Settings::default());
    assert_eq!(r.candidates.len(), 2);
    let out = eng
        .clean(
            &r.session_id,
            &ids(&r),
            &Settings::default(),
            DeletionMode::Quarantine,
        )
        .unwrap();
    assert_eq!(out.moved, 2);
    assert_eq!(out.bytes_selected, 1500);
    assert_eq!(out.bytes_moved, 1500);
    assert_eq!(out.bytes_freed, 0, "la quarantaine ne libère rien");
    assert!(!e.temp.join("a.tmp").exists());
    let ops = eng.quarantine().list().unwrap().operations;
    assert_eq!(ops.len(), 1);
    assert_eq!(ops[0].in_quarantine, 2);
}

#[test]
fn plan_is_single_use_and_rejects_forged_ids() {
    let e = env();
    old_file(&e.temp.join("a.tmp"), 10, 30);
    old_file(&e.temp.join("b.tmp"), 10, 30);
    let eng = engine(&e);
    let r = scan(&eng, &Settings::default());
    assert_eq!(
        eng.clean(
            "bogus",
            &ids(&r),
            &Settings::default(),
            DeletionMode::Quarantine
        ),
        Err(EngineError::PlanInvalid)
    );
    // Un identifiant inconnu invalide toute la demande, et consomme la session.
    let mut forged = ids(&r);
    forged.push("c999".into());
    assert_eq!(
        eng.clean(
            &r.session_id,
            &forged,
            &Settings::default(),
            DeletionMode::Quarantine
        ),
        Err(EngineError::PlanInvalid)
    );
    assert!(e.temp.join("a.tmp").exists());
    assert_eq!(
        eng.clean(
            &r.session_id,
            &ids(&r),
            &Settings::default(),
            DeletionMode::Quarantine
        ),
        Err(EngineError::PlanInvalid),
        "pas de rejeu"
    );
    let r2 = scan(&eng, &Settings::default());
    eng.clean(
        &r2.session_id,
        &ids(&r2)[..1],
        &Settings::default(),
        DeletionMode::Quarantine,
    )
    .unwrap();
    assert_eq!(
        eng.clean(
            &r2.session_id,
            &ids(&r2),
            &Settings::default(),
            DeletionMode::Quarantine
        ),
        Err(EngineError::PlanInvalid),
        "pas de rejeu après succès"
    );
}

#[test]
fn empty_selection_and_expired_plan_are_refused() {
    let e = env();
    old_file(&e.temp.join("a.tmp"), 10, 30);
    let mut eng = engine(&e);
    let r = scan(&eng, &Settings::default());
    assert_eq!(
        eng.clean(
            &r.session_id,
            &[],
            &Settings::default(),
            DeletionMode::Quarantine
        ),
        Err(EngineError::EmptySelection)
    );
    eng.set_ttl_for_tests(Duration::from_millis(1));
    let r = scan(&eng, &Settings::default());
    std::thread::sleep(Duration::from_millis(20));
    assert_eq!(
        eng.clean(
            &r.session_id,
            &ids(&r),
            &Settings::default(),
            DeletionMode::Quarantine
        ),
        Err(EngineError::PlanExpired)
    );
    assert!(e.temp.join("a.tmp").exists());
}

#[test]
fn file_changed_after_scan_is_skipped() {
    let e = env();
    let f = e.temp.join("a.tmp");
    old_file(&f, 10, 30);
    let eng = engine(&e);
    let r = scan(&eng, &Settings::default());
    // Remplacé par un autre fichier, ancien lui aussi.
    std::fs::remove_file(&f).unwrap();
    old_file(&f, 10, 30);
    let out = eng
        .clean(
            &r.session_id,
            &ids(&r),
            &Settings::default(),
            DeletionMode::Quarantine,
        )
        .unwrap();
    assert_eq!(out.moved, 0);
    assert_eq!(out.skipped[0].reason, SkipReason::Changed);
    assert!(f.exists());
}

#[test]
fn vanished_file_is_reported_not_fatal() {
    let e = env();
    old_file(&e.temp.join("a.tmp"), 10, 30);
    old_file(&e.temp.join("b.tmp"), 10, 30);
    let eng = engine(&e);
    let r = scan(&eng, &Settings::default());
    std::fs::remove_file(e.temp.join("a.tmp")).unwrap();
    let out = eng
        .clean(
            &r.session_id,
            &ids(&r),
            &Settings::default(),
            DeletionMode::Quarantine,
        )
        .unwrap();
    assert_eq!(out.moved, 1);
    assert_eq!(out.skipped[0].reason, SkipReason::Vanished);
}

#[test]
fn user_exclusions_apply_at_scan_and_at_cleanup() {
    let e = env();
    old_file(&e.temp.join("keep/a.tmp"), 10, 30);
    old_file(&e.temp.join("b.tmp"), 10, 30);
    let eng = engine(&e);
    let r = scan(&eng, &Settings::default());
    assert_eq!(r.candidates.len(), 2);
    let excl = Settings {
        excluded_paths: vec![std::fs::canonicalize(e.temp.join("keep")).unwrap()],
        disabled_rules: vec![],
    };
    let out = eng
        .clean(&r.session_id, &ids(&r), &excl, DeletionMode::Quarantine)
        .unwrap();
    assert_eq!(out.moved, 1);
    assert!(e.temp.join("keep/a.tmp").exists());
    let r2 = scan(&eng, &excl);
    assert_eq!(r2.candidates.len(), 0);
}

#[test]
fn ignored_files_are_never_found_nor_cleaned_again() {
    let e = env();
    old_file(&e.temp.join("garde.tmp"), 10, 30);
    old_file(&e.temp.join("b.tmp"), 10, 30);
    let eng = engine(&e);
    let r = scan(&eng, &Settings::default());
    let keep = r
        .candidates
        .iter()
        .find(|c| c.display_path.ends_with("garde.tmp"))
        .unwrap();
    let one = std::slice::from_ref(&keep.id);
    assert!(eng.candidate_paths("autre", one).is_err());
    assert!(eng
        .candidate_paths(&r.session_id, &[keep.id.clone(), "inconnu".into()])
        .is_err());
    let excl = Settings {
        excluded_paths: eng.candidate_paths(&r.session_id, one).unwrap(),
        disabled_rules: vec![],
    };
    // Même si l'interface l'envoyait encore, il reste en place.
    let out = eng
        .clean(&r.session_id, &ids(&r), &excl, DeletionMode::Quarantine)
        .unwrap();
    assert_eq!(out.moved, 1);
    assert!(e.temp.join("garde.tmp").exists());
    assert!(scan(&eng, &excl).candidates.is_empty());
}

#[test]
fn disabled_rule_is_not_scanned() {
    let e = env();
    old_file(&e.temp.join("a.tmp"), 10, 30);
    let eng = engine(&e);
    let s = Settings {
        excluded_paths: vec![],
        disabled_rules: vec!["user_temp".into()],
    };
    let r = scan(&eng, &s);
    assert!(r.candidates.is_empty());
    assert!(r
        .rules
        .iter()
        .any(|v| v.id == "user_temp" && v.status == RuleStatus::Disabled));
}

#[test]
fn cancelled_scan_yields_no_plan() {
    let e = env();
    old_file(&e.temp.join("a.tmp"), 10, 30);
    let eng = engine(&e);
    let r = eng
        .scan(&Settings::default(), &AtomicBool::new(true), &mut |_| {})
        .unwrap();
    assert!(r.cancelled);
    assert_eq!(
        eng.clean(
            &r.session_id,
            &ids(&r),
            &Settings::default(),
            DeletionMode::Quarantine
        ),
        Err(EngineError::PlanInvalid)
    );
}

#[test]
fn mutation_disabled_engine_refuses() {
    let e = env();
    old_file(&e.temp.join("a.tmp"), 10, 30);
    let roots = Roots {
        roaming_app_data: None,
        local_app_data: Some(e.lad.clone()),
        temp: Some(e.temp.clone()),
    };
    let eng = Engine::new(roots, &e.data, false).unwrap();
    let r = scan(&eng, &Settings::default());
    assert_eq!(
        eng.clean(
            &r.session_id,
            &ids(&r),
            &Settings::default(),
            DeletionMode::Quarantine
        ),
        Err(EngineError::Unsupported)
    );
    assert!(e.temp.join("a.tmp").exists());
}

#[test]
fn temp_outside_local_app_data_is_unsupported() {
    let e = env();
    let outside = e._dir.path().join("elsewhere");
    old_file(&outside.join("a.tmp"), 10, 30);
    let roots = Roots {
        roaming_app_data: None,
        local_app_data: Some(e.lad.clone()),
        temp: Some(outside.clone()),
    };
    let eng = Engine::new(roots, &e.data, true).unwrap();
    let r = scan(&eng, &Settings::default());
    assert!(r.candidates.is_empty());
    assert!(r
        .rules
        .iter()
        .any(|v| v.id == "user_temp" && v.status == RuleStatus::Unsupported));
}

#[test]
fn data_dir_is_never_scanned() {
    let e = env();
    // Données de CleanPeak placées (à tort) sous %TEMP%.
    let roots = Roots {
        roaming_app_data: None,
        local_app_data: Some(e.lad.clone()),
        temp: Some(e.temp.clone()),
    };
    let data = e.temp.join("CleanPeakData");
    let eng = Engine::new(roots, &data, true).unwrap();
    old_file(&data.join("quarantine/x.tmp"), 10, 30);
    old_file(&e.temp.join("ok.tmp"), 10, 30);
    let r = scan(&eng, &Settings::default());
    assert_eq!(r.candidates.len(), 1);
    assert_eq!(r.candidates[0].display_path, "ok.tmp");
}

#[test]
fn restore_brings_files_back_without_overwriting() {
    let e = env();
    let f = e.temp.join("dir/a.tmp");
    old_file(&f, 10, 30);
    old_file(&e.temp.join("b.tmp"), 20, 30);
    let eng = engine(&e);
    let r = scan(&eng, &Settings::default());
    let out = eng
        .clean(
            &r.session_id,
            &ids(&r),
            &Settings::default(),
            DeletionMode::Quarantine,
        )
        .unwrap();
    assert_eq!(out.moved, 2);
    // Un nouveau fichier occupe la place d'origine, et le dossier b a disparu.
    std::fs::write(&f, b"new content").unwrap();
    let res = eng.restore(&out.operation_id, None).unwrap();
    assert_eq!(res.restored, 2);
    assert_eq!(res.renamed_on_collision, 1);
    assert_eq!(std::fs::read(&f).unwrap(), b"new content");
    assert_eq!(
        std::fs::read(e.temp.join("dir/a (restored).tmp")).unwrap(),
        vec![7u8; 10]
    );
    assert!(e.temp.join("b.tmp").exists());
    let ops = eng.quarantine().list().unwrap().operations;
    assert_eq!(ops[0].in_quarantine, 0);
    assert_eq!(ops[0].restored, 2);
    // Une seconde restauration ne fait rien.
    assert_eq!(eng.restore(&out.operation_id, None).unwrap().restored, 0);
}

#[test]
fn restore_rejects_bad_operation_ids() {
    let e = env();
    let eng = engine(&e);
    assert!(eng.restore("../../etc", None).is_err());
    assert!(eng.restore("unknown-op", None).is_err());
}

#[test]
fn history_records_scan_cleanup_restore() {
    let e = env();
    old_file(&e.temp.join("a.tmp"), 10, 30);
    let eng = engine(&e);
    let r = scan(&eng, &Settings::default());
    let out = eng
        .clean(
            &r.session_id,
            &ids(&r),
            &Settings::default(),
            DeletionMode::Quarantine,
        )
        .unwrap();
    eng.restore(&out.operation_id, None).unwrap();
    let (h, corrupt) = eng.history().recent(10).unwrap();
    assert_eq!(corrupt, 0);
    let kinds: Vec<_> = h.iter().map(|x| format!("{:?}", x.kind)).collect();
    assert_eq!(kinds, vec!["Restore", "Cleanup", "Scan"]);
    assert_eq!(h[1].bytes_freed, 0);
}

#[cfg(unix)]
#[test]
fn symlinks_are_never_followed_or_moved() {
    let e = env();
    let outside = e._dir.path().join("precious");
    old_file(&outside.join("doc.txt"), 10, 30);
    std::os::unix::fs::symlink(&outside, e.temp.join("link_dir")).unwrap();
    std::os::unix::fs::symlink(outside.join("doc.txt"), e.temp.join("link_file.tmp")).unwrap();
    let eng = engine(&e);
    let r = scan(&eng, &Settings::default());
    assert!(r.candidates.is_empty(), "{:?}", r.candidates);
    assert!(r
        .skipped
        .iter()
        .any(|s| s.reason == SkipReason::Special && s.count == 2));
}

#[cfg(unix)]
#[test]
fn directory_swapped_for_symlink_after_scan_is_refused() {
    let e = env();
    old_file(&e.temp.join("sub/a.tmp"), 10, 30);
    let eng = engine(&e);
    let r = scan(&eng, &Settings::default());
    // Après l'analyse, le dossier est remplacé par un lien vers un fichier homonyme ailleurs.
    let outside = e._dir.path().join("victim");
    old_file(&outside.join("a.tmp"), 10, 30);
    std::fs::remove_dir_all(e.temp.join("sub")).unwrap();
    std::os::unix::fs::symlink(&outside, e.temp.join("sub")).unwrap();
    let out = eng
        .clean(
            &r.session_id,
            &ids(&r),
            &Settings::default(),
            DeletionMode::Quarantine,
        )
        .unwrap();
    assert_eq!(out.moved, 0);
    assert!(outside.join("a.tmp").exists());
}

#[cfg(unix)]
#[test]
fn hardlinked_files_are_skipped() {
    let e = env();
    old_file(&e.temp.join("a.tmp"), 10, 30);
    std::fs::hard_link(e.temp.join("a.tmp"), e._dir.path().join("elsewhere-link")).unwrap();
    let eng = engine(&e);
    let r = scan(&eng, &Settings::default());
    assert!(r.candidates.is_empty());
    assert!(r.skipped.iter().any(|s| s.reason == SkipReason::HardLinked));
}

#[cfg(unix)]
#[test]
fn unreadable_directory_is_counted_not_fatal() {
    use std::os::unix::fs::PermissionsExt;
    if unsafe { libc_geteuid() } == 0 {
        return; // root ignore les permissions
    }
    let e = env();
    let locked = e.temp.join("locked");
    old_file(&locked.join("x.tmp"), 10, 30);
    old_file(&e.temp.join("ok.tmp"), 10, 30);
    std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o000)).unwrap();
    let eng = engine(&e);
    let r = scan(&eng, &Settings::default());
    std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o755)).unwrap();
    assert_eq!(r.candidates.len(), 1);
    assert!(r
        .skipped
        .iter()
        .any(|s| s.reason == SkipReason::AccessDenied));
}

#[cfg(unix)]
unsafe fn libc_geteuid() -> u32 {
    extern "C" {
        fn geteuid() -> u32;
    }
    geteuid()
}

#[cfg(windows)]
#[test]
fn locked_file_is_skipped_on_windows() {
    let e = env();
    let f = e.temp.join("locked.tmp");
    old_file(&f, 10, 30);
    let eng = engine(&e);
    let r = scan(&eng, &Settings::default());
    let _hold = std::fs::File::open(&f).unwrap();
    let out = eng
        .clean(
            &r.session_id,
            &ids(&r),
            &Settings::default(),
            DeletionMode::Quarantine,
        )
        .unwrap();
    assert_eq!(out.moved, 0);
    assert_eq!(out.skipped[0].reason, SkipReason::Locked);
    assert!(f.exists());
}

#[cfg(windows)]
#[test]
fn junction_is_not_traversed_on_windows() {
    let e = env();
    let outside = e._dir.path().join("precious");
    old_file(&outside.join("doc.tmp"), 10, 30);
    let status = std::process::Command::new("cmd")
        .args(["/C", "mklink", "/J"])
        .arg(e.temp.join("junction"))
        .arg(&outside)
        .status()
        .unwrap();
    assert!(status.success());
    let eng = engine(&e);
    let r = scan(&eng, &Settings::default());
    assert!(r.candidates.is_empty(), "{:?}", r.candidates);
    assert!(r.skipped.iter().any(|s| s.reason == SkipReason::Special));
}

#[test]
fn crash_during_cleanup_is_recovered() {
    use cleanpeak_core::quarantine::{new_manifest, Item, ItemStatus, Quarantine};
    let e = env();
    let f = e.temp.join("a.tmp");
    old_file(&f, 10, 30);
    let g = e.temp.join("b.tmp");
    old_file(&g, 10, 30);
    let q = Quarantine::open(&e.data.join("quarantine")).unwrap();
    let root = std::fs::canonicalize(&e.temp).unwrap();
    let mk = |n: u32, p: &Path| {
        let facts = cleanpeak_core::safefs::probe(p).unwrap();
        Item {
            n,
            rule_id: "user_temp".into(),
            root: root.clone(),
            original: root.join(p.file_name().unwrap()),
            size: facts.size,
            modified: facts.modified,
            identity: facts.identity,
            precise_mtime: facts.precise_mtime,
            birth: facts.birth,
            inventory: None,
            status: ItemStatus::Pending,
        }
    };
    let m = new_manifest("1-crash".into(), vec![mk(0, &f), mk(1, &g)]);
    q.begin(&m).unwrap();
    // Simule un arrêt brutal juste après le déplacement du premier fichier.
    std::fs::rename(&f, e.data.join("quarantine/1-crash/files/0")).unwrap();
    let eng = engine(&e);
    let ops = eng.quarantine().list().unwrap().operations;
    assert_eq!(ops.len(), 1);
    assert_eq!(ops[0].in_quarantine, 1);
    assert!(g.exists());
    let restored = eng.restore("1-crash", None).unwrap();
    assert_eq!(restored.restored, 1);
    assert!(f.exists());
}

#[test]
fn storage_analysis_aggregates_without_following_links() {
    let e = env();
    old_file(&e.temp.join("a/big.bin"), 5000, 1);
    old_file(&e.temp.join("a/b/small.bin"), 10, 1);
    old_file(&e.temp.join("c.bin"), 100, 1);
    #[cfg(unix)]
    std::os::unix::fs::symlink(e._dir.path(), e.temp.join("loop")).unwrap();
    let t =
        cleanpeak_core::storage::analyze(&e.temp, &AtomicBool::new(false), &mut |_, _| {}).unwrap();
    assert_eq!(t.summary.total_bytes, 5110);
    assert_eq!(t.summary.files, 3);
    let kids = t.children(0).unwrap();
    assert_eq!(kids[0].name, "a");
    assert_eq!(kids[0].size, 5010);
    assert_eq!(t.top_files()[0].name, "big.bin");
    assert_eq!(t.top_files()[0].folder, "a");
    assert_eq!(t.own_files(0).unwrap(), (100, 1));
    #[cfg(unix)]
    assert_eq!(t.summary.skipped_special, 1);
    assert!(t.file_path(0).unwrap().ends_with("big.bin"));
    assert!(t.children(9999).is_none());
}

#[cfg(unix)]
#[test]
fn root_reached_through_an_intermediate_link_is_refused() {
    let e = env();
    // %LOCALAPPDATA%\NVIDIA est un lien vers un autre dossier qui contient un « DXCache ».
    let elsewhere = e._dir.path().join("elsewhere");
    old_file(&elsewhere.join("DXCache/precious.bin"), 10, 60);
    std::os::unix::fs::symlink(&elsewhere, e.lad.join("NVIDIA")).unwrap();
    let eng = engine(&e);
    let r = scan(&eng, &Settings::default());
    assert!(r.candidates.is_empty(), "{:?}", r.candidates);
    assert!(r
        .rules
        .iter()
        .any(|v| v.id == "nvidia_shader_cache" && v.status == RuleStatus::Unsupported));
}

#[test]
fn temp_must_be_exactly_local_app_data_temp() {
    let e = env();
    let other = e.lad.join("Packages/SomeApp/LocalState");
    old_file(&other.join("state.db"), 10, 60);
    let roots = Roots {
        roaming_app_data: None,
        local_app_data: Some(e.lad.clone()),
        temp: Some(other),
    };
    let eng = Engine::new(roots, &e.data, true).unwrap();
    let r = scan(&eng, &Settings::default());
    assert!(r.candidates.is_empty());
}

#[test]
fn second_instance_is_refused() {
    let e = env();
    let _first = engine(&e);
    let roots = Roots {
        roaming_app_data: None,
        local_app_data: Some(e.lad.clone()),
        temp: Some(e.temp.clone()),
    };
    let second = Engine::new(roots, &e.data, true);
    assert!(second.is_err());
}

#[test]
fn tampered_manifest_is_reported_and_cannot_redirect_restore() {
    let e = env();
    old_file(&e.temp.join("a.tmp"), 10, 30);
    let eng = engine(&e);
    let r = scan(&eng, &Settings::default());
    let out = eng
        .clean(
            &r.session_id,
            &ids(&r),
            &Settings::default(),
            DeletionMode::Quarantine,
        )
        .unwrap();
    let mpath = e
        .data
        .join("quarantine")
        .join(&out.operation_id)
        .join("manifest.json");
    let original = std::fs::read_to_string(&mpath).unwrap();
    // 1. La racine et la destination sont réécrites vers un autre dossier.
    let victim = e._dir.path().join("victim");
    std::fs::create_dir_all(&victim).unwrap();
    let canon_temp = std::fs::canonicalize(&e.temp).unwrap();
    let canon_victim = std::fs::canonicalize(&victim).unwrap();
    let mut v: serde_json::Value = serde_json::from_str(&original).unwrap();
    let item = &mut v["items"][0];
    item["root"] = serde_json::json!(canon_victim);
    item["original"] = serde_json::json!(canon_victim.join("a.tmp"));
    // La falsification est bien effective (sinon le test ne prouverait rien).
    assert_ne!(item["root"], serde_json::json!(canon_temp));
    std::fs::write(&mpath, serde_json::to_vec(&v).unwrap()).unwrap();
    let res = eng.restore(&out.operation_id, None).unwrap();
    assert_eq!(res.restored, 0);
    assert!(std::fs::read_dir(&victim).unwrap().next().is_none());
    // 2. Un identifiant interne différent du dossier : manifeste invalide, signalé.
    let mut v: serde_json::Value = serde_json::from_str(&original).unwrap();
    v["operation_id"] = serde_json::json!("1-other");
    std::fs::write(&mpath, serde_json::to_vec(&v).unwrap()).unwrap();
    let l = eng.quarantine().list().unwrap();
    assert_eq!(l.invalid_manifests, 1);
    assert!(eng.restore(&out.operation_id, None).is_err());
    // 3. Manifeste d'origine : la restauration fonctionne.
    std::fs::write(&mpath, original).unwrap();
    assert_eq!(eng.restore(&out.operation_id, None).unwrap().restored, 1);
    assert!(e.temp.join("a.tmp").exists());
}

#[test]
fn interrupted_restore_is_reconciled() {
    let e = env();
    old_file(&e.temp.join("a.tmp"), 10, 30);
    let out = {
        let eng = engine(&e);
        let r = scan(&eng, &Settings::default());
        eng.clean(
            &r.session_id,
            &ids(&r),
            &Settings::default(),
            DeletionMode::Quarantine,
        )
        .unwrap()
    };
    // Simule un arrêt pendant la restauration : état « restoring » écrit, fichier déjà revenu
    // sous un nom de collision, manifeste pas encore mis à jour.
    let mpath = e
        .data
        .join("quarantine")
        .join(&out.operation_id)
        .join("manifest.json");
    let mut v: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(&mpath).unwrap()).unwrap();
    v["items"][0]["status"] = serde_json::json!({ "kind": "restoring" });
    std::fs::write(&mpath, serde_json::to_vec(&v).unwrap()).unwrap();
    std::fs::write(e.temp.join("a.tmp"), b"occupant").unwrap();
    std::fs::rename(
        e.data
            .join("quarantine")
            .join(&out.operation_id)
            .join("files/0"),
        e.temp.join("a (restored).tmp"),
    )
    .unwrap();
    let eng = engine(&e);
    let ops = eng.quarantine().list().unwrap().operations;
    assert_eq!(ops[0].restored, 1);
    assert_eq!(ops[0].unresolved, 0);
}

#[test]
fn ids_from_a_previous_scan_never_match_the_next_plan() {
    // Audit Codex E6 : chaque analyse recommençait à « c0 ».
    let e = env();
    old_file(&e.temp.join("a.tmp"), 10, 30);
    let eng = engine(&e);
    let r1 = scan(&eng, &Settings::default());
    let r2 = scan(&eng, &Settings::default());
    assert!(ids(&r1).iter().all(|id| !ids(&r2).contains(id)));
    assert_eq!(
        eng.clean(
            &r2.session_id,
            &ids(&r1),
            &Settings::default(),
            DeletionMode::Quarantine
        ),
        Err(EngineError::PlanInvalid)
    );
    assert!(e.temp.join("a.tmp").exists());
}

#[test]
fn a_single_selected_file_is_the_only_one_moved() {
    let e = env();
    old_file(&e.temp.join("keep.tmp"), 10, 30);
    old_file(&e.temp.join("go.tmp"), 20, 30);
    let eng = engine(&e);
    let r = scan(&eng, &Settings::default());
    let go: Vec<String> = r
        .candidates
        .iter()
        .filter(|c| c.display_path.ends_with("go.tmp"))
        .map(|c| c.id.clone())
        .collect();
    assert_eq!(go.len(), 1);
    let o = eng
        .clean(
            &r.session_id,
            &go,
            &Settings::default(),
            DeletionMode::Quarantine,
        )
        .unwrap();
    assert_eq!((o.requested, o.moved, o.bytes_moved), (1, 1, 20));
    assert!(e.temp.join("keep.tmp").exists());
    assert!(!e.temp.join("go.tmp").exists());
}

#[cfg(unix)]
#[test]
fn unreadable_quarantine_is_an_error_not_an_empty_list() {
    // Audit Codex E7 : une quarantaine illisible passait pour vide.
    use std::os::unix::fs::PermissionsExt;
    let e = env();
    let eng = engine(&e);
    let base = eng.quarantine().base().to_path_buf();
    std::fs::set_permissions(&base, std::fs::Permissions::from_mode(0o000)).unwrap();
    let res = eng.quarantine().list();
    std::fs::set_permissions(&base, std::fs::Permissions::from_mode(0o700)).unwrap();
    // root lit tout : le test n'a de sens que pour un utilisateur ordinaire.
    if unsafe { libc::geteuid() } != 0 {
        assert!(res.is_err());
    }
}

#[test]
fn no_operation_starts_while_an_update_installs() {
    // Audit Codex E10.
    let e = env();
    old_file(&e.temp.join("a.tmp"), 10, 30);
    let eng = engine(&e);
    let r = scan(&eng, &Settings::default());
    eng.freeze().unwrap();
    assert_eq!(
        eng.clean(
            &r.session_id,
            &ids(&r),
            &Settings::default(),
            DeletionMode::Quarantine
        ),
        Err(EngineError::Busy)
    );
    assert!(e.temp.join("a.tmp").exists());
    eng.unfreeze();
    let r = scan(&eng, &Settings::default());
    assert!(eng
        .clean(
            &r.session_id,
            &ids(&r),
            &Settings::default(),
            DeletionMode::Quarantine
        )
        .is_ok());
}

#[test]
fn permanent_mode_deletes_only_the_selection_and_reports_freed_bytes() {
    let e = env();
    old_file(&e.temp.join("keep.tmp"), 10, 30);
    old_file(&e.temp.join("gone.tmp"), 20, 30);
    let eng = engine(&e);
    let r = scan(&eng, &Settings::default());
    let one: Vec<String> = r
        .candidates
        .iter()
        .filter(|c| c.display_path.ends_with("gone.tmp"))
        .map(|c| c.id.clone())
        .collect();
    let o = eng
        .clean(
            &r.session_id,
            &one,
            &Settings::default(),
            DeletionMode::Permanent,
        )
        .unwrap();
    assert_eq!(
        (o.mode, o.moved, o.bytes_freed),
        (DeletionMode::Permanent, 1, 20)
    );
    assert!(!e.temp.join("gone.tmp").exists());
    assert!(e.temp.join("keep.tmp").exists());
    // Rien n'est présenté comme restaurable.
    assert!(eng.quarantine().list().unwrap().operations.is_empty());
}

#[test]
fn permanent_mode_refuses_a_file_changed_since_the_scan() {
    let e = env();
    old_file(&e.temp.join("a.tmp"), 10, 30);
    let eng = engine(&e);
    let r = scan(&eng, &Settings::default());
    old_file(&e.temp.join("a.tmp"), 11, 30);
    let o = eng
        .clean(
            &r.session_id,
            &ids(&r),
            &Settings::default(),
            DeletionMode::Permanent,
        )
        .unwrap();
    assert_eq!(o.moved, 0);
    assert!(e.temp.join("a.tmp").exists());
}

#[cfg(unix)]
#[test]
fn recycle_bin_mode_never_falls_back_to_deletion() {
    // Hors Windows la Corbeille n'existe pas : le fichier doit rester en place.
    let e = env();
    old_file(&e.temp.join("a.tmp"), 10, 30);
    let eng = engine(&e);
    let r = scan(&eng, &Settings::default());
    let o = eng
        .clean(
            &r.session_id,
            &ids(&r),
            &Settings::default(),
            DeletionMode::RecycleBin,
        )
        .unwrap();
    assert_eq!(o.moved, 0);
    assert!(o
        .skipped
        .iter()
        .any(|s| s.reason == SkipReason::Unsupported));
    assert!(e.temp.join("a.tmp").exists());
}

#[test]
fn purge_empties_quarantine_and_respects_age() {
    let e = env();
    old_file(&e.temp.join("a.tmp"), 10, 30);
    old_file(&e.temp.join("b.tmp"), 15, 30);
    let eng = engine(&e);
    let r = scan(&eng, &Settings::default());
    eng.clean(
        &r.session_id,
        &ids(&r),
        &Settings::default(),
        DeletionMode::Quarantine,
    )
    .unwrap();
    let created = eng.quarantine().list().unwrap().operations[0].created_at;
    let week = 7 * 86_400;
    let days = std::num::NonZeroU32::new(7).unwrap();
    let since = created - 1; // purge automatique activée juste avant ce nettoyage
    let yes = || true;
    // 6 j 23 h 59 min 59 s : conservé.
    let o = eng
        .purge_expired_at(days, since, created + week - 1, &yes)
        .unwrap();
    assert_eq!(o.purged, 0);
    assert_eq!(
        eng.quarantine().list().unwrap().operations[0].in_quarantine,
        2
    );
    // Une date d'entrée dans le futur bloque la purge automatique.
    let o = eng
        .purge_expired_at(days, since, created - 10, &yes)
        .unwrap();
    assert_eq!(o.purged, 0);
    // Quarantaine antérieure à l'activation de la purge automatique : jamais purgée.
    let o = eng
        .purge_expired_at(days, created + 1, created + 30 * week, &yes)
        .unwrap();
    assert_eq!(o.purged, 0);
    // Réglage changé pendant la purge : rien n'est touché, le lot reste restaurable.
    let at = created + week + 1;
    let o = eng.purge_expired_at(days, since, at, &|| false).unwrap();
    assert_eq!(o.purged, 0);
    assert!(o.warning.is_some());
    assert_eq!(
        eng.quarantine().list().unwrap().operations[0].in_quarantine,
        2
    );
    // Arrêt demandé APRÈS le premier fichier : un seul purgé, l'autre conservé.
    let calls = std::cell::Cell::new(0);
    let once = || {
        calls.set(calls.get() + 1);
        calls.get() <= 2 // 1 appel avant l'opération + 1 avant le premier fichier
    };
    let o = eng.purge_expired_at(days, since, at, &once).unwrap();
    assert_eq!(o.purged, 1);
    // 7 jours : le reste est purgé.
    let o = eng.purge_expired_at(days, since, at, &yes).unwrap();
    assert_eq!(o.purged, 1);
    let op = &eng.quarantine().list().unwrap().operations[0];
    assert_eq!((op.in_quarantine, op.purged), (0, 2));
    assert_eq!(op.items.iter().map(|i| i.size).sum::<u64>(), 25);
    // Plus rien à restaurer.
    let out = eng.restore(&op.operation_id, None).unwrap();
    assert_eq!(out.restored, 0);
}

#[test]
fn manual_purge_never_touches_foreign_files() {
    let e = env();
    old_file(&e.temp.join("a.tmp"), 10, 30);
    let eng = engine(&e);
    let r = scan(&eng, &Settings::default());
    let o = eng
        .clean(
            &r.session_id,
            &ids(&r),
            &Settings::default(),
            DeletionMode::Quarantine,
        )
        .unwrap();
    let files = eng.quarantine().base().join(&o.operation_id).join("files");
    std::fs::write(files.join("intrus.txt"), b"x").unwrap();
    let p = eng.purge_items(&[(o.operation_id.clone(), 0)]).unwrap();
    assert_eq!(p.purged, 1);
    assert!(files.join("intrus.txt").exists());
}

#[test]
fn manual_purge_only_takes_the_confirmed_operations() {
    let e = env();
    old_file(&e.temp.join("a.tmp"), 10, 30);
    let eng = engine(&e);
    let r = scan(&eng, &Settings::default());
    let first = eng
        .clean(
            &r.session_id,
            &ids(&r),
            &Settings::default(),
            DeletionMode::Quarantine,
        )
        .unwrap();
    // Un second lot arrive après l'affichage de la liste : il n'est pas emporté.
    old_file(&e.temp.join("b.tmp"), 15, 30);
    let r = scan(&eng, &Settings::default());
    let second = eng
        .clean(
            &r.session_id,
            &ids(&r),
            &Settings::default(),
            DeletionMode::Quarantine,
        )
        .unwrap();
    let shown: Vec<(String, u32)> = eng
        .quarantine()
        .list()
        .unwrap()
        .operations
        .iter()
        .filter(|o| o.operation_id == first.operation_id)
        .flat_map(|o| o.items.iter().map(|i| (o.operation_id.clone(), i.n)))
        .collect();
    let p = eng.purge_items(&shown).unwrap();
    assert_eq!((p.purged, p.bytes_purged), (1, 10));
    let list = eng.quarantine().list().unwrap();
    let kept = list
        .operations
        .iter()
        .find(|o| o.operation_id == second.operation_id)
        .unwrap();
    assert_eq!(kept.in_quarantine, 1);
}

#[test]
fn engine_cannot_be_frozen_twice() {
    let e = env();
    let eng = engine(&e);
    eng.freeze().unwrap();
    // Une seconde installation ne gèle pas (donc ne dégèlera pas) le moteur.
    assert!(matches!(eng.freeze(), Err(EngineError::Busy)));
    let cancel = std::sync::atomic::AtomicBool::new(false);
    assert!(matches!(
        eng.scan(&Settings::default(), &cancel, &mut |_| {}),
        Err(EngineError::Busy)
    ));
    eng.unfreeze();
    eng.freeze().unwrap();
}

#[test]
fn recycle_info_matches_the_windows_10_format() {
    let b = cleanpeak_core::safefs::recycle_info_v2(1234, 0x01DB_0000_0000_0000, "C:\\a.txt");
    assert_eq!(&b[0..8], &2i64.to_le_bytes());
    assert_eq!(&b[8..16], &1234u64.to_le_bytes());
    assert_eq!(&b[16..24], &0x01DB_0000_0000_0000i64.to_le_bytes());
    assert_eq!(&b[24..28], &9u32.to_le_bytes()); // 8 caractères + zéro final
    assert_eq!(b.len(), 28 + 9 * 2);
    assert_eq!(
        cleanpeak_core::safefs::recycle_suffix(&[0, 1, 35, 36, 10, 11], "photo.JPG"),
        "01Z0AB.JPG"
    );
    assert_eq!(
        cleanpeak_core::safefs::recycle_suffix(&[0; 6], "sans_ext"),
        "000000"
    );
}

#[cfg(windows)]
#[test]
fn recycle_bin_on_real_windows_writes_an_explorer_compatible_entry() {
    use cleanpeak_core::safefs::{probe, recycle_verified, Expected};
    let dir = tempfile::tempdir().unwrap();
    // Chemin canonique, comme ceux de l'analyse : un nom court 8.3 (`RUNNER~1`) est refusé.
    let root = std::fs::canonicalize(dir.path()).unwrap();
    let f = root.join("corbeille-test.tmp");
    std::fs::write(&f, b"cleanpeak").unwrap();
    let facts = probe(&f).unwrap();
    let ft = cleanpeak_core::model::now_secs() * 10_000_000 + 116_444_736_000_000_000;
    match recycle_verified(&f, &Expected::from_facts(&facts), &root, ft) {
        Ok(r_path) => {
            assert!(!f.exists(), "le fichier a quitté son dossier");
            assert!(r_path.exists(), "il est dans la Corbeille : {r_path:?}");
            let name = r_path.file_name().unwrap().to_string_lossy().into_owned();
            assert!(name.starts_with("$R") && name.ends_with(".tmp"));
            let i_path = r_path.with_file_name(name.replacen("$R", "$I", 1));
            let info = std::fs::read(&i_path).unwrap();
            assert_eq!(&info[0..8], &2i64.to_le_bytes());
            assert_eq!(&info[8..16], &9u64.to_le_bytes());
            let chars: Vec<u16> = info[28..]
                .chunks(2)
                .map(|c| u16::from_le_bytes([c[0], c[1]]))
                .take_while(|&u| u != 0)
                .collect();
            let original = String::from_utf16(&chars).unwrap();
            assert!(original.ends_with("corbeille-test.tmp"), "{original}");
            assert!(!original.starts_with(r"\\?\"));
            eprintln!("Corbeille OK : {r_path:?} ← {original}");
            let _ = std::fs::remove_file(&r_path);
            let _ = std::fs::remove_file(&i_path);
        }
        // Corbeille jamais initialisée sur ce volume (machine neuve) : rien n'a bougé.
        Err(SkipReason::Unsupported) => {
            assert!(f.exists());
            // En CI la Corbeille est initialisée avant les tests : ce cas doit y échouer.
            assert!(
                std::env::var_os("CLEANPEAK_REQUIRE_RECYCLE").is_none(),
                "Corbeille absente alors qu'elle a été initialisée"
            );
        }
        Err(e) => panic!("échec inattendu : {e:?}"),
    }
}

#[test]
fn an_interrupted_restore_is_never_purged() {
    let e = env();
    old_file(&e.temp.join("a.tmp"), 10, 30);
    let eng = engine(&e);
    let r = scan(&eng, &Settings::default());
    let o = eng
        .clean(
            &r.session_id,
            &ids(&r),
            &Settings::default(),
            DeletionMode::Quarantine,
        )
        .unwrap();
    // Simule une coupure pendant la restauration : intention « restoring » journalisée.
    let mf = eng
        .quarantine()
        .base()
        .join(&o.operation_id)
        .join("manifest.json");
    let raw = std::fs::read_to_string(&mf).unwrap();
    assert!(raw.contains(r#""kind": "moved""#), "{raw}");
    std::fs::write(
        &mf,
        raw.replace(r#""kind": "moved""#, r#""kind": "restoring""#),
    )
    .unwrap();
    drop(eng);
    let eng = engine(&e); // la reprise au démarrage tranche
    let p = eng.purge_items(&[(o.operation_id.clone(), 0)]).unwrap();
    assert_eq!(p.purged, 0, "une restauration demandée protège le fichier");
    let out = eng.restore(&o.operation_id, None).unwrap();
    assert_eq!(out.restored, 1);
    assert!(e.temp.join("a.tmp").exists());
}

#[cfg(unix)]
#[test]
fn file_reached_through_a_redirected_folder_is_refused_even_inside_the_root() {
    // Revue Codex E12 : le dossier est déplacé puis remplacé par un lien vers son nouvel
    // emplacement (éventuellement exclu), dans la MÊME racine : même fichier, autre chemin réel.
    let e = env();
    old_file(&e.temp.join("cache/a.tmp"), 10, 30);
    let eng = engine(&e);
    let r = scan(&eng, &Settings::default());
    std::fs::rename(e.temp.join("cache"), e.temp.join("garde")).unwrap();
    std::os::unix::fs::symlink(e.temp.join("garde"), e.temp.join("cache")).unwrap();
    let out = eng
        .clean(
            &r.session_id,
            &ids(&r),
            &Settings::default(),
            DeletionMode::Permanent,
        )
        .unwrap();
    assert_eq!(out.moved, 0);
    assert_eq!(out.skipped[0].reason, SkipReason::OutsideRoot);
    assert!(e.temp.join("garde/a.tmp").exists());
}

#[test]
fn permanent_mode_leaves_no_journal_once_recorded_and_refuses_without_one() {
    let e = env();
    old_file(&e.temp.join("a.tmp"), 10, 30);
    let eng = engine(&e);
    let ops = e.data.join("operations");
    // Journal impossible à créer : rien n'est supprimé.
    std::fs::write(&ops, b"").unwrap();
    let r = scan(&eng, &Settings::default());
    let s = Settings::default();
    let err = eng.clean(&r.session_id, &ids(&r), &s, DeletionMode::Permanent);
    assert!(matches!(err, Err(EngineError::Io(_))));
    assert!(e.temp.join("a.tmp").exists());
    std::fs::remove_file(&ops).unwrap();
    let r = scan(&eng, &s);
    let out = eng
        .clean(&r.session_id, &ids(&r), &s, DeletionMode::Permanent)
        .unwrap();
    assert_eq!((out.moved, out.warning), (1, None));
    assert_eq!(std::fs::read_dir(&ops).unwrap().count(), 0);
}

#[cfg(unix)]
#[test]
fn redirected_quarantine_folder_is_never_used() {
    // Revue Codex E20 : le dossier d'une opération remplacé par un lien est refusé partout.
    let e = env();
    old_file(&e.temp.join("a.tmp"), 10, 30);
    let eng = engine(&e);
    let r = scan(&eng, &Settings::default());
    let out = eng
        .clean(
            &r.session_id,
            &ids(&r),
            &Settings::default(),
            DeletionMode::Quarantine,
        )
        .unwrap();
    let op = eng.quarantine().base().join(&out.operation_id);
    let elsewhere = e.lad.join("ailleurs");
    std::fs::rename(&op, &elsewhere).unwrap();
    std::os::unix::fs::symlink(&elsewhere, &op).unwrap();
    assert!(eng.restore(&out.operation_id, None).is_err());
    let p = eng.purge_items(&[(out.operation_id.clone(), 0)]).unwrap();
    assert_eq!(p.purged, 0);
    assert!(p.warning.is_some());
    assert!(elsewhere.join("files/0").exists());
}

#[test]
fn browser_cache_is_cleaned_only_when_closed_and_never_the_profile() {
    let e = env();
    let profile = e.lad.join("Google/Chrome/User Data/Default");
    old_file(&profile.join("Cache/Cache_Data/f_1"), 10, 0);
    old_file(&profile.join("Login Data"), 10, 400);
    old_file(&profile.join("Network/Cookies"), 10, 400);
    let s = Settings::default();
    let eng = engine(&e); // vérification absente = navigateur supposé ouvert
    let r = scan(&eng, &s);
    // Le profil n'est atteint que par la règle « cookies », distincte et jamais cochée d'avance.
    let rules: Vec<&str> = r.candidates.iter().map(|c| c.rule_id.as_str()).collect();
    assert_eq!(rules, ["chrome_cache", "chrome_cookies"]);
    let cache = |r: &cleanpeak_core::model::ScanReport| vec![r.candidates[0].id.clone()];
    let out = eng
        .clean(&r.session_id, &cache(&r), &s, DeletionMode::Permanent)
        .unwrap();
    assert_eq!(out.moved, 0);
    assert_eq!(out.skipped[0].reason, SkipReason::AppRunning);
    drop(eng);
    let eng = engine(&e).with_app_check(|_| false);
    let r = scan(&eng, &s);
    let out = eng
        .clean(&r.session_id, &cache(&r), &s, DeletionMode::Permanent)
        .unwrap();
    assert_eq!(out.moved, 1);
    assert!(profile.join("Login Data").exists());
    assert!(profile.join("Network/Cookies").exists());
}

#[test]
fn progress_is_real_and_stop_leaves_the_rest_untouched() {
    let modes = [DeletionMode::Quarantine, DeletionMode::Permanent];
    for mode in modes {
        let e = env();
        let eng = engine(&e);
        // Plus de deux lots pour vérifier aussi le reste du lot en cours.
        let files: Vec<PathBuf> = (0..200)
            .map(|i| e.temp.join(format!("f{i:03}.tmp")))
            .collect();
        files.iter().for_each(|f| old_file(f, 10, 30));
        let s = Settings::default();
        let r = scan(&eng, &s);
        assert_eq!(r.candidates.len(), 200);
        let mut last = vec![];
        let out = eng
            .clean_watched(&r.session_id, &ids(&r), &s, mode, &mut |steps| {
                last = steps.to_vec();
                steps[0].seen < 5
            })
            .unwrap();
        let left = files.iter().filter(|f| f.exists()).count() as u64;
        assert_eq!(out.moved, 5, "{mode:?}");
        assert_eq!(left, 200 - out.moved);
        assert_eq!(out.skipped.len(), 1);
        assert_eq!(out.skipped[0].reason, SkipReason::Stopped);
        assert_eq!(out.skipped[0].count, left);
        assert_eq!(last.len(), 1);
        assert_eq!((last[0].total, last[0].moved), (200, out.moved));
        assert_eq!(last[0].bytes, out.bytes_moved);
        if mode == DeletionMode::Quarantine {
            // Un arrêt n'est pas un plantage : tout ce qui est parti se restaure.
            let back = eng.restore(&out.operation_id, None).unwrap();
            assert_eq!(back.restored, out.moved);
        }
    }
}
