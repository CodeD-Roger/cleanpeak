//! Doublons et mise à la Corbeille de fichiers personnels, en dossiers temporaires.

use cleanpeak_core::history::OpStatus;
use cleanpeak_core::model::SkipReason;
use cleanpeak_core::personal::{find_duplicates, Duplicates};
use cleanpeak_core::scan::Roots;
use cleanpeak_core::{Engine, EngineError, Settings};
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

const SIZE: usize = 200 * 1024;

struct Env {
    _dir: tempfile::TempDir,
    home: PathBuf,
    system: PathBuf,
    data: PathBuf,
}

fn env() -> Env {
    let dir = tempfile::tempdir().unwrap();
    let base = std::fs::canonicalize(dir.path()).unwrap();
    let home = base.join("home");
    let system = home.join("AppData");
    std::fs::create_dir_all(&system).unwrap();
    Env {
        home,
        system,
        data: base.join("data"),
        _dir: dir,
    }
}

fn put(p: &Path, byte: u8, size: usize) -> PathBuf {
    std::fs::create_dir_all(p.parent().unwrap()).unwrap();
    std::fs::write(p, vec![byte; size]).unwrap();
    p.to_path_buf()
}

fn find(e: &Env) -> Duplicates {
    find_duplicates(
        &e.home,
        "s1".into(),
        &|p| p.starts_with(&e.system),
        &AtomicBool::new(false),
        &mut |_, _| {},
    )
    .unwrap()
}

fn engine(e: &Env) -> Engine {
    Engine::new(Roots::default(), &e.data, true)
        .unwrap()
        .with_personal_protected(Ok(vec![e.system.clone()]))
}

#[test]
fn only_identical_contents_are_grouped() {
    let e = env();
    put(&e.home.join("a.jpg"), 1, SIZE);
    put(&e.home.join("sub/a (1).jpg"), 1, SIZE);
    put(&e.home.join("other.jpg"), 2, SIZE);
    // Même taille, mêmes extrémités, un octet différent au milieu.
    let near = put(&e.home.join("near.jpg"), 1, SIZE);
    let mut raw = std::fs::read(&near).unwrap();
    raw[SIZE / 2] = 9;
    std::fs::write(&near, raw).unwrap();
    // Ignorés : trop petit, composant, dossier caché, dépôt de code, dossier protégé.
    for d in ["x", "y"] {
        put(&e.home.join(d).join("small.txt"), 3, 100);
        put(&e.home.join(d).join("lib.dll"), 4, SIZE);
    }
    put(&e.home.join(".cache/a.jpg"), 1, SIZE);
    put(&e.home.join("repo/.git/HEAD"), 0, 10);
    put(&e.home.join("repo/img/a.jpg"), 1, SIZE);
    put(&e.system.join("a.jpg"), 1, SIZE);
    std::fs::hard_link(e.home.join("other.jpg"), e.home.join("link.jpg")).unwrap();

    let r = find(&e).report;
    assert_eq!(r.total_groups, 1, "{:?}", r.groups);
    let mut names: Vec<_> = r.groups[0].files.iter().map(|f| f.name.clone()).collect();
    names.sort();
    assert_eq!(names, ["a (1).jpg", "a.jpg"]);
    assert_eq!(r.wasted_bytes, SIZE as u64);
    assert!(!r.cancelled && !r.truncated);
}

#[test]
fn a_cancelled_search_says_so() {
    let e = env();
    put(&e.home.join("a"), 1, SIZE);
    let d = find_duplicates(
        &e.home,
        "s".into(),
        &|_| false,
        &AtomicBool::new(true),
        &mut |_, _| {},
    );
    assert!(d.unwrap().report.cancelled);
}

#[test]
fn the_last_intact_copy_is_never_selected() {
    let e = env();
    let a = put(&e.home.join("a"), 1, SIZE);
    put(&e.home.join("b"), 1, SIZE);
    let d = find(&e);
    let id = |n: &str| {
        d.report.groups[0]
            .files
            .iter()
            .find(|f| f.name == n)
            .unwrap()
            .id
    };
    let (ok, refused) = d.select(&[id("b")]).unwrap();
    assert_eq!((ok.len(), refused.len()), (1, 0));
    // Tous les exemplaires, même demandés deux fois : refus du groupe.
    let (ok, refused) = d.select(&[id("a"), id("b"), id("b")]).unwrap();
    assert!(ok.is_empty());
    assert_eq!(refused, [SkipReason::LastCopy, SkipReason::LastCopy]);
    // L'exemplaire gardé a changé entre-temps : l'autre est peut-être le seul bon.
    std::fs::write(&a, vec![5; SIZE]).unwrap();
    assert!(d.select(&[id("b")]).unwrap().0.is_empty());
    // … ou a disparu.
    std::fs::remove_file(&a).unwrap();
    assert!(d.select(&[id("b")]).unwrap().0.is_empty());
    assert!(d.select(&[99]).is_none(), "identifiant inconnu");
}

#[test]
fn protected_and_excluded_files_are_refused() {
    let e = env();
    put(&e.system.join("big.bin"), 1, SIZE);
    let ex = put(&e.home.join("garde/x.bin"), 2, SIZE);
    let tree =
        cleanpeak_core::storage::analyze(&e.home, &AtomicBool::new(false), &mut |_, _| {}).unwrap();
    let files: Vec<_> = (0..2).map(|i| tree.personal(i).unwrap()).collect();
    let eng = engine(&e);
    let s = Settings {
        excluded_paths: vec![ex.parent().unwrap().to_path_buf()],
        ..Default::default()
    };
    let o = eng.recycle_personal(&files, vec![], &s).unwrap();
    assert_eq!((o.requested, o.moved, o.bytes_freed), (2, 0, 0));
    let mut reasons: Vec<_> = o.skipped.iter().map(|k| k.reason).collect();
    reasons.sort();
    assert_eq!(reasons, [SkipReason::Excluded, SkipReason::Protected]);
    assert!(files.iter().all(|f| f.path.exists()));
    assert_eq!(
        eng.history().recent(1).unwrap().0[0].status,
        OpStatus::Failed
    );
}

#[test]
fn nothing_is_touched_without_the_protected_list() {
    let e = env();
    put(&e.home.join("a"), 1, SIZE);
    let tree =
        cleanpeak_core::storage::analyze(&e.home, &AtomicBool::new(false), &mut |_, _| {}).unwrap();
    let f = [tree.personal(0).unwrap()];
    for dirs in [Ok(vec![]), Err(std::io::Error::other("illisible"))] {
        let eng = Engine::new(Roots::default(), &e.data, true)
            .unwrap()
            .with_personal_protected(dirs);
        assert!(!eng.personal_allowed(&f[0].path));
        assert_eq!(
            eng.recycle_personal(&f, vec![], &Settings::default())
                .unwrap_err(),
            EngineError::Unsupported
        );
    }
}

/// Windows : vraie Corbeille. Ailleurs : refus, fichier intact.
#[test]
fn a_duplicate_goes_to_the_recycle_bin_and_the_other_stays() {
    let e = env();
    let a = put(&e.home.join("a.bin"), 1, SIZE);
    let b = put(&e.home.join("b.bin"), 1, SIZE);
    let d = find(&e);
    let id = d.report.groups[0]
        .files
        .iter()
        .find(|f| f.name == "b.bin")
        .unwrap()
        .id;
    let (ok, refused) = d.select(&[id]).unwrap();
    let o = engine(&e)
        .recycle_personal(&ok, refused, &Settings::default())
        .unwrap();
    assert!(a.exists(), "l'exemplaire gardé reste");
    if std::env::var_os("CLEANPEAK_REQUIRE_RECYCLE").is_some() {
        assert_eq!((o.moved, o.bytes_freed), (1, 0), "{o:?}");
        assert!(!b.exists());
    } else if o.moved == 0 {
        assert!(b.exists());
        assert_eq!(o.skipped[0].reason, SkipReason::Unsupported);
    }
}

#[test]
fn antivirus_guards_and_restore() {
    use cleanpeak_core::{
        personal::PersonalFile,
        safefs::{probe, Expected},
    };
    let e = env();
    let engine = engine(&e).with_antivirus_root(Some(e.home.clone()));
    let file = |path: PathBuf| PersonalFile {
        root: e.home.clone(),
        expected: Expected::from_facts(&probe(&path).unwrap()),
        path,
    };
    let system = file(put(&e.system.join("system"), 1, 128));
    let settings = Settings::default();
    assert!(engine.quarantine_detections(&[system], &settings).is_err());
    let path = put(&e.home.join("test"), 1, 128);
    let stale = file(path.clone());
    put(&path, 2, 256);
    assert_eq!(
        engine
            .quarantine_detections(&[stale], &settings)
            .unwrap()
            .moved,
        0
    );
    let out = engine
        .quarantine_detections(&[file(path.clone())], &settings)
        .unwrap();
    assert_eq!(out.moved, 1);
    assert!(!path.exists());
    assert_eq!(engine.restore(&out.operation_id, None).unwrap().restored, 1);
    assert_eq!(std::fs::read(path).unwrap(), vec![2; 256]);
}

#[test]
fn apercu_refuse_un_doublon_remplace() {
    use cleanpeak_core::safefs::read_verified;
    let e = env();
    put(&e.home.join("a"), 1, SIZE);
    put(&e.home.join("b"), 1, SIZE);
    let d = find(&e);
    let f = d.preview_file(d.report.groups[0].files[0].id).unwrap();
    let open = || read_verified(&f.path, &f.expected, &f.root);
    assert!(open().is_ok());
    std::fs::rename(&f.path, e.home.join("ancien")).unwrap();
    put(&f.path, 2, SIZE);
    assert_eq!(open().unwrap_err(), SkipReason::Changed);
}

#[test]
fn folder_files_are_listed_fresh_and_ids_never_reused() {
    let t = tempfile::tempdir().unwrap();
    let root = t.path().join("r");
    std::fs::create_dir_all(root.join("d/sous")).unwrap();
    for (f, n) in [("a", 3), ("d/b", 10), ("d/c", 20), ("d/sous/e", 30)] {
        std::fs::write(root.join(f), vec![1u8; n]).unwrap();
    }
    let mut tree = cleanpeak_core::storage::analyze(
        &root,
        &std::sync::atomic::AtomicBool::new(false),
        &mut |_, _| {},
    )
    .unwrap();
    let d = tree.node_at(&root.join("d")).unwrap();
    assert_eq!(tree.node_at(t.path()), None);
    let (one, partial) = tree.folder_files(d, false).unwrap();
    let names = |l: &[cleanpeak_core::storage::FileView]| {
        l.iter().map(|f| f.name.clone()).collect::<Vec<_>>()
    };
    assert_eq!(
        (names(&one), partial),
        (vec!["c".into(), "b".into()], false)
    );
    assert_eq!(tree.file_path(one[0].id).unwrap().file_name().unwrap(), "c");
    std::fs::remove_file(root.join("d/c")).unwrap();
    let (two, _) = tree.folder_files(d, true).unwrap();
    assert_eq!(names(&two), ["e", "b"]);
    assert!(two.iter().all(|f| one.iter().all(|o| o.id != f.id)));
    assert!(tree.personal(two[0].id).is_some());
    assert!(tree.folder_files(9999, false).is_none());
}

#[cfg(unix)]
#[test]
fn a_folder_replaced_by_a_link_is_not_followed() {
    let t = tempfile::tempdir().unwrap();
    let (root, other) = (t.path().join("r"), t.path().join("ailleurs"));
    std::fs::create_dir_all(root.join("d")).unwrap();
    std::fs::create_dir(&other).unwrap();
    std::fs::write(other.join("secret"), "x").unwrap();
    let mut tree = cleanpeak_core::storage::analyze(
        &root,
        &std::sync::atomic::AtomicBool::new(false),
        &mut |_, _| {},
    )
    .unwrap();
    std::fs::remove_dir(root.join("d")).unwrap();
    std::os::unix::fs::symlink(&other, root.join("d")).unwrap();
    let (files, partial) = tree.folder_files(1, false).unwrap();
    assert!(files.is_empty() && partial);
}

/// Photo de synthèse : un dégradé et un disque. `shift` décale le sujet, `light` éclaircit.
fn photo(p: &Path, seed: u32, shift: u32, light: u8, side: u32) {
    let img = image::RgbImage::from_fn(side, side * 3 / 4, |x, y| {
        let (u, v) = (x * 400 / side, y * 400 / side);
        let (cx, cy) = (100 + seed * 90 + shift, 80 + seed * 50);
        let inside = u.abs_diff(cx).pow(2) + v.abs_diff(cy).pow(2) < 3600;
        // Grain : sans lui, le fichier pèserait moins que la taille minimale.
        let grain = ((x * 7919 + y * 104_729) % 23) as u8;
        let base = if inside { 200 } else { (u / 3) as u8 };
        let c = base.saturating_add(light).saturating_add(grain);
        image::Rgb([c, c / (1 + seed as u8), 255 - c])
    });
    std::fs::create_dir_all(p.parent().unwrap()).unwrap();
    img.save(p).unwrap();
}

#[test]
fn similar_images_are_grouped_and_one_is_always_kept() {
    let e = env();
    let h = &e.home;
    photo(&h.join("a1.png"), 0, 0, 0, 900);
    photo(&h.join("rafale/a2.png"), 0, 4, 3, 900);
    photo(&h.join("a3-petite.png"), 0, 0, 0, 600);
    photo(&h.join("autre.png"), 2, 0, 0, 900);
    std::fs::copy(h.join("a1.png"), h.join("a1 - copie.png")).unwrap();
    photo(&e.system.join("a4.png"), 0, 2, 0, 900);
    // Illisible ou unie : jamais rapprochée.
    put(&h.join("x.jpg"), 1, SIZE);
    put(&h.join("y.jpg"), 2, SIZE);
    let find = |cancel| {
        cleanpeak_core::similar::find_similar(
            h,
            "s1".into(),
            &|p| p.starts_with(&e.system),
            &AtomicBool::new(cancel),
            &mut |_, _| {},
        )
        .unwrap()
    };
    let d = find(false);
    assert_eq!(d.report.total_groups, 1, "{:?}", d.report);
    let files = &d.report.groups[0].files;
    // Trois images : la copie exacte relève des doublons.
    assert_eq!(files.len(), 3, "{files:?}");
    assert!(files.windows(2).all(|w| w[0].size >= w[1].size));
    assert!(!files
        .iter()
        .any(|f| f.name == "autre.png" || f.name == "a4.png"));
    assert_eq!(d.report.wasted_bytes, files[1].size + files[2].size);
    let all: Vec<u32> = files.iter().map(|f| f.id).collect();
    let (ok, refused) = d.select(&all).unwrap();
    assert!(ok.is_empty() && refused.len() == 3);
    assert_eq!(d.select(&all[1..]).unwrap().0.len(), 2);
    assert!(find(true).report.cancelled);
}
