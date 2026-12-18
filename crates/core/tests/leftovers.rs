//! Restes d'applications désinstallées, en dossiers temporaires.

use cleanpeak_core::leftovers::{find_keys, AppIdentity, Leftover, LeftoverRoot, Shortcut};
use cleanpeak_core::model::{DeletionMode, SkipReason};
use cleanpeak_core::scan::Roots;
use cleanpeak_core::{Engine, Settings};
use std::path::{Path, PathBuf};

struct Env {
    _dir: tempfile::TempDir,
    local: PathBuf,
    programs: PathBuf,
    eng: Engine,
}

fn env() -> Env {
    let dir = tempfile::tempdir().unwrap();
    let base = std::fs::canonicalize(dir.path()).unwrap();
    let (local, programs) = (base.join("Local"), base.join("Programs"));
    std::fs::create_dir_all(&local).unwrap();
    std::fs::create_dir_all(&programs).unwrap();
    let root = |id, path: &Path, programs| LeftoverRoot {
        id,
        path: path.to_path_buf(),
        programs,
    };
    let eng = Engine::new(Roots::default(), &local.join("CleanPeakData"), true)
        .unwrap()
        .with_leftover_roots(vec![
            root("leftover_local", &local, false),
            root("leftover_programs", &programs, true),
        ]);
    Env {
        local,
        programs,
        eng,
        _dir: dir,
    }
}

fn put(p: PathBuf) -> PathBuf {
    std::fs::create_dir_all(p.parent().unwrap()).unwrap();
    std::fs::write(&p, b"12345").unwrap();
    p
}

fn app(name: &str, publisher: &str, at: Option<PathBuf>) -> AppIdentity {
    AppIdentity {
        name: name.into(),
        publisher: Some(publisher.into()),
        install_location: at,
    }
}

fn found(e: &Env, a: &AppIdentity, others: &[AppIdentity]) -> Vec<Leftover> {
    e.eng.find_leftovers(a, others, &[], &Settings::default())
}

fn names(l: &[Leftover], base: &Path) -> Vec<String> {
    l.iter()
        .map(|x| {
            x.dir
                .strip_prefix(base.parent().unwrap())
                .unwrap()
                .to_string_lossy()
                .replace('\\', "/")
        })
        .collect()
}

#[test]
fn only_exact_names_are_offered() {
    let e = env();
    for p in [
        "Super Editeur/a",
        "Acme/Super Editeur/b",
        "Acme/Autre/c",
        "Super Editeur Pro/d",
        "Microsoft/e",
        "Divers/Super Editeur/f",
    ] {
        put(e.local.join(p));
    }
    put(e.programs.join("SE/bin/g"));
    put(e.programs.join("Super Editeur/h"));
    let a = app(
        "Super Editeur 2.1 (x64)",
        "Acme Inc.",
        Some(e.programs.join("SE")),
    );
    let l = found(&e, &a, &[]);
    assert_eq!(
        names(&l, &e.local),
        [
            "Local/Acme/Super Editeur",
            "Local/Super Editeur",
            "Programs/SE"
        ]
    );
    // Encore installée sous une autre version : seul le dossier d'installation reste proposé.
    let l = found(&e, &a, &[app("Super Editeur 3.0", "Acme", None)]);
    assert_eq!(names(&l, &e.local), ["Programs/SE"]);
    // Une autre application vit dans ce dossier.
    let l = found(
        &e,
        &a,
        &[app("Plugin", "Z", Some(e.programs.join("SE/bin")))],
    );
    assert!(!names(&l, &e.local).contains(&"Programs/SE".to_string()));
}

#[test]
fn shared_or_dangerous_places_are_never_offered() {
    let e = env();
    put(e.local.join("Microsoft/x"));
    put(e.local.join("AB/x"));
    put(e.local.join("2048/x"));
    put(e.programs.join("Common Files/x"));
    for a in [
        app("Microsoft", "Microsoft", None),
        app("AB", "Z", None),
        app("2048", "Z", None),
        app("", "", None),
        app("CleanPeakData", "Z", None),
        app("Q", "Z", Some(e.programs.clone())),
        app("Q", "Z", Some(e.programs.join("Common Files"))),
        app("Q", "Z", Some(e.local.parent().unwrap().to_path_buf())),
        app("Q", "Z", Some("relatif".into())),
    ] {
        assert!(found(&e, &a, &[]).is_empty(), "{a:?}");
    }
}

#[test]
fn quarantined_leftovers_come_back_with_their_folders() {
    let e = env();
    let f = put(e.local.join("Truc/sous/dossier/reglages.ini"));
    std::fs::create_dir_all(e.local.join("Truc/vide")).unwrap();
    let l = found(&e, &app("Truc", "Z", None), &[]);
    assert_eq!((l.len(), l[0].view.files, l[0].view.bytes), (1, 1, 5));
    let (o, gone) = e
        .eng
        .clean_leftovers(&[&l[0]], &Settings::default(), DeletionMode::Quarantine)
        .unwrap();
    assert_eq!((o.moved, gone.as_slice()), (1, &[0][..]));
    assert!(!e.local.join("Truc").exists());
    let r = e.eng.restore(&o.operation_id, None).unwrap();
    assert_eq!(r.restored, 1, "{r:?}");
    assert_eq!(std::fs::read(f).unwrap(), b"12345");
}

#[test]
fn a_file_changed_or_added_since_stays_with_its_folder() {
    let e = env();
    let a = put(e.local.join("Truc/a"));
    let b = put(e.local.join("Truc/b"));
    let l = found(&e, &app("Truc", "Z", None), &[]);
    std::fs::write(&a, b"modifie depuis").unwrap();
    let new = put(e.local.join("Truc/nouveau"));
    let (o, gone) = e
        .eng
        .clean_leftovers(&[&l[0]], &Settings::default(), DeletionMode::Permanent)
        .unwrap();
    assert_eq!((o.requested, o.moved), (2, 1));
    assert_eq!(o.skipped[0].reason, SkipReason::Changed);
    assert!(gone.is_empty() && a.exists() && new.exists() && !b.exists());
}

#[test]
fn excluded_folders_are_not_offered() {
    let e = env();
    put(e.local.join("Truc/garde/x"));
    let s = Settings {
        excluded_paths: vec![e.local.join("Truc/garde")],
        ..Default::default()
    };
    assert!(e
        .eng
        .find_leftovers(&app("Truc", "Z", None), &[], &[], &s)
        .is_empty());
}

#[test]
fn only_dead_shortcuts_of_the_app_are_offered_and_come_back() {
    let e = env();
    let se = e.programs.join("SE");
    let alive = put(e.programs.join("Autre/autre.exe"));
    let lnk = |name: &str, target: PathBuf| Shortcut {
        path: put(e.programs.join("Menu").join(name)),
        target,
    };
    let all = [
        lnk("Super/Super Editeur.lnk", se.join("se.exe")),
        lnk("Autre.lnk", alive),
        lnk("Etranger.lnk", e.programs.join("Z/z.exe")),
        lnk("Super Editeur.lnk", e.programs.join("Z/absent.exe")),
        lnk("Debranche.lnk", "relatif/se.exe".into()),
    ];
    let offered = |a: &AppIdentity, others: &[AppIdentity]| {
        let l = e.eng.find_leftovers(a, others, &all, &Settings::default());
        (names(&l, &e.local), l)
    };
    // Dossier d'installation déclaré : seule la cible compte, pas le nom du raccourci.
    let a = app("Super Editeur", "Acme", Some(se.clone()));
    let (n, l) = offered(&a, &[]);
    assert_eq!(n, ["Programs/Menu/Super/Super Editeur.lnk"]);
    // Occupé par une autre application encore installée.
    assert!(offered(&a, &[app("X", "Z", Some(se))]).0.is_empty());
    // Sans dossier déclaré : nom exact et cible disparue ; rien si une autre version est installée.
    let b = app("Super Editeur", "Acme", None);
    assert_eq!(
        offered(&b, &[]).0,
        [
            "Programs/Menu/Super/Super Editeur.lnk",
            "Programs/Menu/Super Editeur.lnk"
        ]
    );
    assert!(offered(&b, &[app("Super Editeur 3.0", "Acme", None)])
        .0
        .is_empty());

    let (o, gone) = e
        .eng
        .clean_leftovers(&[&l[0]], &Settings::default(), DeletionMode::Quarantine)
        .unwrap();
    assert_eq!((o.moved, gone.len()), (1, 1));
    // Son dossier, vide, part ; le menu, qui sert à d'autres, reste.
    assert!(!e.programs.join("Menu/Super").exists() && e.programs.join("Menu").exists());
    assert_eq!(e.eng.restore(&o.operation_id, None).unwrap().restored, 1);
    assert!(all[0].path.exists());
}

#[test]
fn registry_keys_follow_the_same_exact_rules() {
    let tree = |k: Option<&str>| -> Vec<String> {
        match k {
            None => vec![
                "Super Editeur",
                "Super Editeur Pro",
                "Acme",
                "Microsoft",
                "Classes",
                "Divers",
            ],
            Some("Acme") => vec!["Super Editeur", "Autre"],
            Some("Microsoft") => vec!["Super Editeur", "Windows", "Edge"],
            Some(_) => vec!["Super Editeur"],
        }
        .into_iter()
        .map(String::from)
        .collect()
    };
    let a = app("Super Editeur 2.1", "Acme Inc.", None);
    assert_eq!(
        find_keys(&a, &[], &tree),
        ["Super Editeur", r"Acme\Super Editeur"]
    );
    assert!(find_keys(&a, &[app("Super Editeur 3.0", "Acme", None)], &tree).is_empty());
    for system in [
        "Microsoft Edge",
        "Classes",
        "Microsoft",
        "Microsoft Windows",
        "",
    ] {
        assert!(
            find_keys(&app(system, "Microsoft", None), &[], &tree).is_empty(),
            "{system}"
        );
    }
}
