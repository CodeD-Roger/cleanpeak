use cleanpeak_core::{
    engine::tools::{Report, Tool},
    model::{now_secs, DeletionMode, SkipReason},
    scan::Roots,
    Engine, Settings,
};
use std::{
    fs,
    path::{Path, PathBuf},
};
use tempfile::TempDir;

fn fixture() -> (TempDir, Engine, PathBuf) {
    let tmp = tempfile::tempdir().unwrap();
    let home = fs::canonicalize(tmp.path()).unwrap();
    let protected = home.join("system");
    fs::create_dir(&protected).unwrap();
    let root = Roots {
        local_app_data: Some(home.clone()),
        roaming_app_data: Some(home.clone()),
        temp: None,
    };
    let e = Engine::new(root, &home.join("data"), true)
        .unwrap()
        .with_antivirus_root(Some(home.clone()))
        .with_app_check(|_| false)
        .with_personal_protected(Ok(vec![protected]));
    (tmp, e, home)
}
fn backup(home: &Path) -> PathBuf {
    let path = home.join("Apple/MobileSync/Backup/12345678-abcdefab01234567");
    fs::create_dir_all(path.join("ab")).unwrap();
    let mut info = plist::Dictionary::new();
    for (k, v) in [
        ("Device Name", "Tablette"),
        ("Product Type", "iPad12,1"),
        ("Product Version", "17"),
        ("Target Identifier", "private"),
        ("Serial Number", "never-show"),
        ("IMEI", "never-show"),
        ("Phone Number", "never-show"),
    ] {
        info.insert(k.into(), v.into());
    }
    plist::Value::Dictionary(info)
        .to_file_xml(path.join("Info.plist"))
        .unwrap();
    let mut manifest = plist::Dictionary::new();
    manifest.insert("IsEncrypted".into(), true.into());
    manifest.insert(
        "Date".into(),
        plist::Date::from_xml_format("2025-03-10T12:30:00Z")
            .unwrap()
            .into(),
    );
    plist::Value::Dictionary(manifest)
        .to_file_binary(path.join("Manifest.plist"))
        .unwrap();
    fs::write(path.join("ab/123"), b"data").unwrap();
    path
}
fn free(p: &[PathBuf]) -> Result<Vec<bool>, String> {
    Ok(vec![true; p.len()])
}
fn scan(e: &Engine, t: Tool, p: Vec<PathBuf>) -> Report {
    e.tool_scan(t, p, &Settings::default(), free).unwrap()
}
fn json(r: &Report) -> serde_json::Value {
    serde_json::to_value(r).unwrap()
}
fn ids(r: &Report) -> Vec<String> {
    json(r)["rows"]
        .as_array()
        .unwrap()
        .iter()
        .map(|x| x["id"].as_str().unwrap().into())
        .collect()
}
fn apply(e: &Engine, r: &Report) -> cleanpeak_core::model::CleanupOutcome {
    e.tool_apply(&r.session, ids(r), true, true, &Settings::default(), free)
        .unwrap()
}
#[test]
fn whole_backup_roundtrip_auto_and_manual_purge() {
    let (_tmp, e, home) = fixture();
    let path = backup(&home);
    let r = scan(&e, Tool::Apple, vec![]);
    assert!(!e.personal_allowed(&path.join("ab/123")));
    let v = json(&r);
    let d = &v["rows"][0]["device"];
    assert_eq!(d["name"], "Tablette");
    assert_eq!(d["model"], "iPad12,1");
    assert_eq!(d["date"], "2025-03-10T12:30:00Z");
    assert_eq!(d["encrypted"], true);
    assert_eq!(d["last"], true);
    assert!(!v.to_string().contains("never-show") && !v.to_string().contains("private"));
    let o = apply(&e, &r);
    assert_eq!(
        (o.mode, o.moved, o.bytes_freed),
        (DeletionMode::Quarantine, 1, 0)
    );
    assert!(!path.exists());
    assert!(e
        .tool_apply(&r.session, ids(&r), true, true, &Settings::default(), free)
        .is_err());
    assert_eq!(
        e.purge_expired_at(1.try_into().unwrap(), 1, now_secs() + 86401, &|| true)
            .unwrap()
            .purged,
        0
    );
    assert_eq!(e.restore(&o.operation_id, None).unwrap().restored, 1);
    assert_eq!(fs::read(path.join("ab/123")).unwrap(), b"data");
    let moved = apply(&e, &scan(&e, Tool::Apple, vec![]));
    let purge = e.purge_items(&[(moved.operation_id, 0)]).unwrap();
    assert_eq!(purge.purged, 1, "{purge:?}");
}
#[test]
fn backup_changed_busy_or_unreadable_is_never_split() {
    let (_tmp, e, home) = fixture();
    let path = backup(&home);
    let r = scan(&e, Tool::Apple, vec![]);
    fs::write(path.join("ab/123"), b"changed").unwrap();
    let o = apply(&e, &r);
    assert_eq!(o.skipped[0].reason, SkipReason::Changed);
    let e = e.with_app_check(|_| true);
    let r = scan(&e, Tool::Apple, vec![]);
    assert!(e
        .tool_apply(&r.session, ids(&r), true, true, &Settings::default(), free)
        .is_err());
    fs::write(path.join("Manifest.plist"), "broken").unwrap();
    let v = json(&scan(&e, Tool::Apple, vec![]));
    assert_eq!(v["rows"][0]["device"]["unreadable"], true);
    assert!(v["rows"][0]["device"]["encrypted"].is_null());
    assert!(path.exists());
}
#[test]
fn outlook_excludes_stores_and_restores() {
    let (_tmp, e, home) = fixture();
    let dir = home.join("Microsoft/Windows/INetCache/Content.Outlook/abc");
    fs::create_dir_all(&dir).unwrap();
    for name in ["test.OsT", "test.pst", "attachment.pdf"] {
        fs::write(dir.join(name), "a").unwrap()
    }
    let r = scan(&e, Tool::Mail, vec![]);
    assert_eq!(ids(&r).len(), 1);
    let o = apply(&e, &r);
    assert!(
        dir.join("test.OsT").exists()
            && dir.join("test.pst").exists()
            && !dir.join("attachment.pdf").exists()
    );
    assert_eq!(e.restore(&o.operation_id, None).unwrap().restored, 1);
}
#[test]
fn images_rechecked_and_shred_protected() {
    let (_tmp, e, home) = fixture();
    let dir = home.join("docs");
    fs::create_dir(&dir).unwrap();
    for n in ["test.Iso", "a.vhd", "b.vhdx", "c.img", "ordinary.txt"] {
        fs::write(dir.join(n), "a").unwrap()
    }
    let r = scan(&e, Tool::Images, vec![dir.clone()]);
    assert_eq!(ids(&r).len(), 4);
    assert!(e
        .tool_apply(&r.session, ids(&r), true, true, &Settings::default(), |p| {
            Ok(vec![false; p.len()])
        })
        .is_err());
    let p = home.join("system/test");
    fs::write(&p, "data").unwrap();
    let r = scan(&e, Tool::Shred, vec![p.clone()]);
    assert!(e
        .tool_apply(&r.session, ids(&r), true, true, &Settings::default(), free)
        .is_err());
    assert!(p.exists());
    let r = scan(&e, Tool::Shred, vec![dir.join("ordinary.txt")]);
    assert!(e
        .tool_apply(
            &r.session,
            ids(&r),
            false,
            false,
            &Settings::default(),
            free
        )
        .is_err());
    assert!(dir.join("ordinary.txt").exists());
}
#[cfg(unix)]
#[test]
fn redirected_roots_and_links_are_blocked() {
    let (_tmp, e, home) = fixture();
    let p = home.join("Apple");
    std::os::unix::fs::symlink(&home, &p).unwrap();
    let r = scan(&e, Tool::Apple, vec![]);
    assert!(!json(&r)["issues"].as_array().unwrap().is_empty());
    let secret = home.join("target");
    fs::write(&secret, "data").unwrap();
    let r = scan(&e, Tool::Shred, vec![p.join("target")]);
    assert!(!json(&r)["rows"][0]["blocked"].is_null());
}

#[test]
fn latest_across_both_roots_requires_ack_and_conflict_is_retryable() {
    let (_tmp, e, home) = fixture();
    let newer = backup(&home);
    let older =
        home.join("Apple Computer/MobileSync/Backup/12345678-abcdefab01234567-20240101-123456");
    fs::create_dir_all(&older).unwrap();
    fs::copy(newer.join("Info.plist"), older.join("Info.plist")).unwrap();
    let mut m = plist::Dictionary::new();
    m.insert(
        "Date".into(),
        plist::Date::from_xml_format("2024-01-01T12:34:56Z")
            .unwrap()
            .into(),
    );
    plist::Value::Dictionary(m)
        .to_file_binary(older.join("Manifest.plist"))
        .unwrap();
    let r = scan(&e, Tool::Apple, vec![]);
    let v = json(&r);
    assert_eq!(v["rows"][0]["device"]["last"], true);
    assert_eq!(v["rows"][1]["device"]["last"], false);
    assert!(e
        .tool_apply(&r.session, ids(&r), true, false, &Settings::default(), free)
        .is_err());
    assert!(newer.exists() && older.exists());
    let o = apply(&e, &scan(&e, Tool::Apple, vec![]));
    assert_eq!(o.moved, 2);
    fs::create_dir(&newer).unwrap();
    assert_eq!(e.restore(&o.operation_id, None).unwrap().restored, 1);
    fs::remove_dir(&newer).unwrap();
    assert_eq!(e.restore(&o.operation_id, None).unwrap().restored, 1);
}
#[test]
fn injected_backup_file_blocks_manual_purge() {
    let (_tmp, e, home) = fixture();
    backup(&home);
    let o = apply(&e, &scan(&e, Tool::Apple, vec![]));
    let path = home
        .join("data/quarantine")
        .join(&o.operation_id)
        .join("files/0");
    fs::write(path.join("new"), "unrelated").unwrap();
    let purge = e.purge_items(&[(o.operation_id, 0)]).unwrap();
    assert_eq!(purge.purged, 0);
    assert!(!purge.failed.is_empty());
    assert!(path.join("new").exists() && path.join("ab/123").exists());
}
#[cfg(windows)]
#[test]
fn shred_by_handle_and_refuse_busy_backup() {
    use std::os::windows::fs::OpenOptionsExt;
    let (_tmp, e, home) = fixture();
    let path = backup(&home);
    let r = scan(&e, Tool::Apple, vec![]);
    let _busy = fs::OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(path.join("ab/123"))
        .unwrap();
    let o = apply(&e, &r);
    assert_eq!(o.moved, 0);
    assert!(path.exists());
    let file = home.join("test.bin");
    fs::write(&file, b"temporary").unwrap();
    let r = scan(&e, Tool::Shred, vec![file.clone()]);
    let o = apply(&e, &r);
    assert_eq!(o.mode, DeletionMode::Permanent);
    assert_eq!(o.moved, 1);
    assert!(!file.exists());
}
