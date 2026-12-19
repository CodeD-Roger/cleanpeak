//! Plans volontaires, indépendants du rapport partagé avec Entretien intelligent.
use super::*;
use crate::{
    backup,
    model::FileKind,
    safefs::{self, DirGuard, Expected},
};
use std::fs;

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Tool {
    Apple,
    Mail,
    Images,
    Shred,
}

#[derive(Serialize)]
pub struct Row {
    id: String,
    name: Option<String>,
    size: Option<u64>,
    modified: Option<i64>,
    device: Option<backup::Device>,
    blocked: Option<SkipReason>,
}
#[derive(Serialize)]
pub struct Report {
    pub session: String,
    rows: Vec<Row>,
    issues: Vec<SkipReason>,
}
pub(super) struct Plan {
    session: String,
    created: Instant,
    tool: Tool,
    items: HashMap<String, Item>,
    last: HashSet<String>,
}
pub type DiskCheck = fn(&[PathBuf]) -> Result<Vec<bool>, String>;
const MAIL: &[&str] = &["outlook.exe", "olk.exe"];
fn image(p: &Path) -> bool {
    p.extension().and_then(|s| s.to_str()).is_some_and(|s| {
        matches!(
            s.to_ascii_lowercase().as_str(),
            "iso" | "img" | "vhd" | "vhdx"
        )
    })
}
fn mail(p: &Path) -> bool {
    !p.extension().and_then(|s| s.to_str()).is_some_and(|s| {
        matches!(
            s.trim_end_matches([' ', '.']).to_ascii_lowercase().as_str(),
            "ost" | "pst" | "nst"
        )
    })
}
fn candidate(root: &Path, path: &Path, rule: &str) -> Result<Item, SkipReason> {
    let f = safefs::probe(path).map_err(|_| SkipReason::AccessDenied)?;
    if f.kind != FileKind::Regular
        || f.links != 1
        || !is_within(root, path)
        || path
            .file_name()
            .and_then(|s| s.to_str())
            .is_none_or(safefs::suspicious_name)
    {
        return Err(SkipReason::Special);
    }
    let expected = Expected::from_facts(&f);
    safefs::exclusive(path, &expected, root)?;
    Ok(item_of(
        0,
        rule,
        &PersonalFile {
            path: path.into(),
            root: root.into(),
            expected,
        },
    ))
}
fn excluded(p: &Path, s: &Settings) -> bool {
    s.excluded_paths.iter().any(|x| is_within(x, p))
}
impl Engine {
    pub(super) fn tool_root(&self, id: &str) -> Option<PathBuf> {
        use crate::rules::RootKind::*;
        match id {
            "apple_store" => Roots {
                local_app_data: self.antivirus_root.clone(),
                ..Roots::default()
            }
            .resolve(LocalAppData(r"Apple\MobileSync\Backup")),
            "apple_classic" => self
                .roots
                .resolve(RoamingAppData(r"Apple Computer\MobileSync\Backup")),
            "outlook_cache" => {
                let windows = self.roots.resolve(LocalAppData(r"Microsoft\Windows"))?;
                let cache = windows.join("INetCache");
                // Windows peut marquer ce parent SYSTEM. Il ne fait jamais
                // partie du parcours, seul Content.Outlook est une racine.
                match fs::symlink_metadata(&cache) {
                    Ok(m) if safefs::cache_parent(&m) => (),
                    Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
                    _ => return None,
                }
                Some(cache.join("Content.Outlook"))
            }
            _ => None,
        }
    }
    pub fn tool_scan(
        &self,
        tool: Tool,
        paths: Vec<PathBuf>,
        settings: &Settings,
        check: DiskCheck,
    ) -> Result<Report, EngineError> {
        if !self.mutation_enabled {
            return Err(EngineError::Unsupported);
        }
        let mut report = Report {
            session: random_id(),
            rows: vec![],
            issues: vec![],
        };
        let mut plan = Plan {
            session: report.session.clone(),
            tool,
            created: Instant::now(),
            items: HashMap::new(),
            last: HashSet::new(),
        };
        let mut count = 0;
        let mut add = |p: &Path, item: Result<Item, SkipReason>, device: Option<backup::Device>| {
            let id = random_id();
            let mut row = Row {
                id: id.clone(),
                name: device
                    .is_none()
                    .then(|| p.to_string_lossy().trim_start_matches(r"\\?\").to_owned()),
                size: None,
                modified: None,
                device,
                blocked: None,
            };
            match item {
                Ok(it) => {
                    row.size = Some(it.size);
                    row.modified = it.modified;
                    if row.device.as_ref().is_some_and(|d| d.unreadable) {
                        row.blocked = Some(SkipReason::Special);
                    } else {
                        plan.items.insert(id, it);
                    }
                }
                Err(r) => row.blocked = Some(r),
            }
            report.rows.push(row);
        };
        let mut roots = vec![];
        match tool {
            Tool::Apple | Tool::Mail => {
                for id in if tool == Tool::Apple {
                    &["apple_store", "apple_classic"][..]
                } else {
                    &["outlook_cache"][..]
                } {
                    match self.tool_root(id) {
                        Some(p) => roots.push((*id, p)),
                        None => report.issues.push(SkipReason::OutsideRoot),
                    }
                }
            }
            Tool::Images => {
                if paths.is_empty() {
                    return Err(EngineError::Unsupported);
                }
                for p in paths {
                    match safefs::canonical_root(&p) {
                        Ok(root)
                            if safefs::same_path(&p, &root) && self.personal_allowed(&root) =>
                        {
                            roots.push(("image", root))
                        }
                        Err(safefs::RootError::Missing) => (),
                        _ => report.issues.push(SkipReason::OutsideRoot),
                    }
                }
            }
            Tool::Shred => {
                let root = self
                    .antivirus_root
                    .as_ref()
                    .ok_or(EngineError::Unsupported)?;
                for p in paths.into_iter().collect::<HashSet<_>>() {
                    let entry = (|| {
                        if !p.is_absolute()
                            || p.to_str().is_none()
                            || p.extension().is_some_and(|x| {
                                ["lnk", "url", "pif", "website"]
                                    .iter()
                                    .any(|e| x.eq_ignore_ascii_case(e))
                            })
                        {
                            return Err(SkipReason::Special);
                        }
                        // Ne jamais résoudre le chemin du sélecteur au travers d'une jonction.
                        let base = p
                            .ancestors()
                            .find(|a| safefs::same_path(a, root))
                            .ok_or(SkipReason::Protected)?;
                        let relative = p.strip_prefix(base).map_err(|_| SkipReason::OutsideRoot)?;
                        let real = root.join(relative);
                        if !self.personal_allowed(&real)
                            || excluded(&real, settings)
                            || !is_within(root, &real)
                        {
                            return Err(SkipReason::Protected);
                        }
                        let mut dir = root.clone();
                        for c in relative.parent().ok_or(SkipReason::Special)?.components() {
                            dir.push(c);
                            DirGuard::open(&dir).map_err(|_| SkipReason::OutsideRoot)?;
                        }
                        candidate(root, &real, "shred")
                    })();
                    add(&p, entry, None)
                }
            }
        }
        let mut seen = HashSet::new();
        'roots: for (id, root) in roots {
            let mut stack = vec![root.clone()];
            while let Some(dir) = stack.pop() {
                if !seen.insert(dir.clone()) || excluded(&dir, settings) {
                    continue;
                }
                let _guard = match DirGuard::open(&dir) {
                    Ok(g) => g,
                    Err(e) if e.kind() == std::io::ErrorKind::NotFound && dir == root => continue,
                    Err(_) => {
                        report.issues.push(SkipReason::AccessDenied);
                        continue;
                    }
                };
                let Ok(entries) = fs::read_dir(&dir) else {
                    report.issues.push(SkipReason::AccessDenied);
                    continue;
                };
                for entry in entries {
                    let Ok(e) = entry else {
                        report.issues.push(SkipReason::IoError);
                        continue;
                    };
                    let p = e.path();
                    count += 1;
                    if tool == Tool::Images
                        && p.extension().is_some_and(|x| {
                            ["vmx", "vbox", "vmcx", "vbox-prev"]
                                .iter()
                                .any(|e| x.eq_ignore_ascii_case(e))
                        })
                    {
                        return Err(EngineError::Io(
                            "Configuration de machine virtuelle détectée, images conservées."
                                .into(),
                        ));
                    }
                    if excluded(&p, settings)
                        || (tool == Tool::Images && self.personal_skipped(&p, settings))
                    {
                        continue;
                    }
                    let Ok(m) = fs::symlink_metadata(&p) else {
                        report.issues.push(SkipReason::AccessDenied);
                        continue;
                    };
                    if seen.len() > 200_000 || stack.len() > 200_000 || count > 500000 {
                        report.issues.push(SkipReason::LimitReached);
                        break 'roots;
                    }
                    match safefs::kind_of(&m) {
                        FileKind::Directory if tool == Tool::Apple => {
                            if settings.excluded_paths.iter().any(|x| is_within(&p, x)) {
                                report.issues.push(SkipReason::Excluded);
                                continue;
                            }
                            let Ok(guard) = DirGuard::open(&p) else {
                                report.issues.push(SkipReason::OutsideRoot);
                                continue;
                            };
                            let d = backup::device(&p);
                            let item = (|| {
                                if !p
                                    .file_name()
                                    .and_then(|n| n.to_str())
                                    .is_some_and(backup::valid_name)
                                {
                                    return Err(SkipReason::Special);
                                }
                                let f = safefs::probe(&p).map_err(|_| SkipReason::IoError)?;
                                let t = backup::tree(&p, false)?;
                                let mut it = item_of(
                                    0,
                                    id,
                                    &PersonalFile {
                                        path: p.clone(),
                                        root: root.clone(),
                                        expected: Expected::from_facts(&f),
                                    },
                                );
                                it.inventory = Some(t.digest);
                                it.size = t.bytes;
                                Ok(it)
                            })();
                            drop(guard);
                            add(&p, item, Some(d))
                        }
                        FileKind::Directory => stack.push(p),
                        FileKind::Regular
                            if (tool == Tool::Mail && mail(&p))
                                || (tool == Tool::Images && image(&p)) =>
                        {
                            add(&p, candidate(&root, &p, id), None)
                        }
                        FileKind::Special if tool != Tool::Images || image(&p) || m.is_dir() => {
                            report.issues.push(SkipReason::Special)
                        }
                        _ => (),
                    }
                }
            }
        }
        if tool == Tool::Apple {
            // La plus récente est aussi signalée. Identité ou date inconnue : prudence.
            let mut newest = HashMap::<String, String>::new();
            for d in report
                .rows
                .iter()
                .filter(|r| r.blocked.is_none())
                .filter_map(|r| r.device.as_ref())
            {
                if let (Some(k), Some(date)) = (&d.key, &d.date) {
                    let best = newest.entry(k.clone()).or_default();
                    if date > best {
                        best.clone_from(date)
                    }
                }
            }
            for d in report.rows.iter_mut().filter_map(|r| r.device.as_mut()) {
                d.last = d
                    .key
                    .as_ref()
                    .and_then(|k| newest.get(k))
                    .zip(d.date.as_ref())
                    .is_none_or(|(a, b)| a == b)
            }
        }
        plan.last = report
            .rows
            .iter()
            .filter(|r| r.device.as_ref().is_some_and(|d| d.last))
            .map(|r| r.id.clone())
            .collect();
        if tool == Tool::Images && !plan.items.is_empty() {
            let paths: Vec<_> = report
                .rows
                .iter()
                .filter_map(|r| plan.items.get(&r.id).map(|i| i.original.clone()))
                .collect();
            let states = check(&paths).map_err(EngineError::Io)?;
            if states.len() != paths.len() {
                return Err(EngineError::PlanInvalid);
            }
            for (row, ok) in report
                .rows
                .iter_mut()
                .filter(|r| r.blocked.is_none())
                .zip(states)
            {
                if !ok {
                    row.blocked = Some(SkipReason::Protected);
                    plan.items.remove(&row.id);
                }
            }
        }
        report.issues.sort();
        report.issues.dedup();
        *self.tool_plan.lock().map_err(|_| EngineError::Busy)? = Some(plan);
        Ok(report)
    }

    pub fn tool_apply(
        &self,
        session: &str,
        ids: Vec<String>,
        confirmed: bool,
        last_ack: bool,
        settings: &Settings,
        check: DiskCheck,
    ) -> Result<CleanupOutcome, EngineError> {
        if !self.mutation_enabled || !confirmed || ids.is_empty() {
            return Err(EngineError::PlanInvalid);
        }
        let _guard = self.begin_op()?;
        let mut plan = self
            .tool_plan
            .lock()
            .map_err(|_| EngineError::Busy)?
            .take_if(|p| p.session == session)
            .ok_or(EngineError::PlanInvalid)?;
        if plan.created.elapsed() > self.ttl {
            return Err(EngineError::PlanExpired);
        }
        let mut items = vec![];
        for id in ids {
            if !last_ack && plan.last.contains(&id) {
                return Err(EngineError::PlanInvalid);
            }
            let mut it = plan.items.remove(&id).ok_or(EngineError::PlanInvalid)?;
            let p = &it.original;
            if excluded(p, settings) || !is_within(&it.root, p) {
                return Err(EngineError::PlanInvalid);
            }
            match plan.tool {
                Tool::Apple | Tool::Mail => {
                    if self.tool_root(&it.rule_id).as_ref() != Some(&it.root)
                        || (it.backup() && settings.excluded_paths.iter().any(|x| is_within(p, x)))
                        || (!it.backup() && !mail(p))
                    {
                        return Err(EngineError::PlanInvalid);
                    }
                }
                _ if !self.personal_allowed(p) => return Err(EngineError::PlanInvalid),
                _ => (),
            }
            it.n = items.len() as u32;
            items.push(it);
        }
        // Une sauvegarde qui n'était pas la dernière a pu le devenir entre-temps.
        // Sans acquittement, toutes les plus récentes doivent encore être intactes.
        if plan.tool == Tool::Apple && !last_ack {
            for id in &plan.last {
                if let Some(other) = plan.items.get(id) {
                    backup::verify(&other.original, other).map_err(|_| EngineError::PlanInvalid)?;
                }
            }
        }
        let mode = match plan.tool {
            Tool::Apple | Tool::Mail => {
                if (self.app_running)(if plan.tool == Tool::Apple {
                    backup::SYNC
                } else {
                    MAIL
                }) {
                    return Err(EngineError::Busy);
                }
                DeletionMode::Quarantine
            }
            Tool::Images => {
                let paths: Vec<_> = items.iter().map(|it| it.original.clone()).collect();
                if check(&paths).map_err(EngineError::Io)? != vec![true; paths.len()] {
                    return Err(EngineError::PlanInvalid);
                }
                DeletionMode::RecycleBin
            }
            Tool::Shred => DeletionMode::Permanent,
        };
        let bytes = items.iter().map(|i| i.size).sum();
        self.execute(items, vec![], bytes, mode, &mut Watch::silent())
    }
}

impl Engine {
    /// Même exclusion mutuelle que les autres opérations. Le système ne rend pas de métriques.
    pub fn system_cleanup(
        &self,
        run: impl FnOnce() -> std::io::Result<()>,
    ) -> Result<(), EngineError> {
        if !self.mutation_enabled {
            return Err(EngineError::Unsupported);
        }
        let _guard = self.begin_op()?;
        let result = run();
        let message = match &result {
            Ok(()) => "Nettoyage de disque terminé, résultat par catégorie inconnu.".into(),
            Err(e) => format!("Nettoyage de disque non confirmé ({e})"),
        };
        self.history
            .append(&HistoryEntry {
                id: operation_id(),
                at: now_secs(),
                kind: OpKind::SystemCleanup,
                status: if result.is_err() {
                    OpStatus::Failed
                } else {
                    OpStatus::Partial
                },
                files: 0,
                bytes_selected: 0,
                bytes_moved: 0,
                bytes_freed: 0,
                skipped: vec![],
                error: Some(message.clone()),
                mode: None,
            })
            .map_err(|e| EngineError::Io(format!("{message} Historique non écrit ({e})")))?;
        result.map_err(|_| EngineError::Io(message))
    }
}
