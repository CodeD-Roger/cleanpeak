//! Quarantaine restaurable, avec manifeste transactionnel.
//!
//! Protocole de nettoyage : le manifeste est écrit (état `in_progress`, éléments `pending`)
//! **avant** le premier déplacement, puis sauvegardé périodiquement et à la fin. Protocole de
//! restauration : les éléments visés passent en `restoring` (sauvegardé) **avant** le premier
//! renommage. Au démarrage, [`Quarantine::recover`] réconcilie par identité physique ; ce qu'il
//! ne peut pas trancher (erreur d'accès) reste `unresolved` et sera réessayé, jamais oublié.
//!
//! Un manifeste n'est jamais cru sur parole : son identifiant doit correspondre à son dossier,
//! et la racine de chaque élément doit être celle que la règle intégrée résout aujourd'hui.
//!
//! Purge (2026-12-18) : manuelle (« Vider la quarantaine ») ou automatique après N jours passés
//! en quarantaine. Chaque élément passe en `purging` (sauvegardé) AVANT sa suppression, qui se
//! fait par le handle vérifié (`safefs::delete_verified`) ; jamais de suppression récursive.

use crate::engine::random_id;
use crate::model::{now_secs, FileIdentity, PurgeOutcome, RestoreOutcome, SkipReason};
use crate::safefs::{self, canonical_root, is_within, move_verified, Expected};
use serde::{Deserialize, Serialize};
use std::io::Write;
use std::path::{Component, Path, PathBuf};

pub const MANIFEST_VERSION: u32 = 1;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum OpState {
    InProgress,
    Complete,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "snake_case", tag = "kind")]
pub enum ItemStatus {
    Pending,
    Moved,
    Skipped {
        reason: SkipReason,
    },
    Restoring,
    Restored {
        to: PathBuf,
    },
    RestoreFailed {
        reason: SkipReason,
    },
    /// La reprise n'a pas pu trancher (erreur d'accès) : réessayée au prochain démarrage.
    Unresolved,
    /// Suppression définitive demandée (journalisée avant l'acte).
    Purging,
    /// Supprimé définitivement de la quarantaine à la date `at` (secondes Unix).
    Purged {
        at: i64,
    },
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Item {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inventory: Option<[u8; 32]>,
    pub n: u32,
    pub rule_id: String,
    pub root: PathBuf,
    pub original: PathBuf,
    pub size: u64,
    pub modified: Option<i64>,
    pub identity: FileIdentity,
    #[serde(default)]
    pub precise_mtime: Option<i64>,
    #[serde(default)]
    pub birth: Option<i64>,
    pub status: ItemStatus,
}

impl Item {
    pub(crate) fn backup(&self) -> bool {
        matches!(self.rule_id.as_str(), "apple_store" | "apple_classic")
    }
    pub(crate) fn expected(&self) -> Expected {
        Expected {
            identity: self.identity,
            size: self.size,
            modified: self.modified,
            precise_mtime: self.precise_mtime,
            birth: self.birth,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Manifest {
    pub version: u32,
    pub operation_id: String,
    pub created_at: i64,
    pub state: OpState,
    pub items: Vec<Item>,
}

/// Vue d'une opération pour l'interface.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct OperationView {
    pub operation_id: String,
    pub created_at: i64,
    pub in_quarantine: u64,
    pub bytes_in_quarantine: u64,
    pub restored: u64,
    pub unresolved: u64,
    /// Éléments supprimés définitivement par une purge.
    #[serde(default)]
    pub purged: u64,
    pub items: Vec<ItemView>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct ItemView {
    pub n: u32,
    pub rule_id: String,
    /// Chemin d'origine, pour affichage seulement.
    pub original: String,
    pub size: u64,
    pub status: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct QuarantineList {
    pub operations: Vec<OperationView>,
    /// Manifestes illisibles ou incohérents : signalés, jamais ignorés en silence.
    pub invalid_manifests: u64,
}

pub struct Quarantine {
    base: PathBuf,
}

/// Donne la racine canonique qu'une règle résout aujourd'hui (`None` si inconnue).
pub type RootOf<'a> = &'a dyn Fn(&str) -> Option<PathBuf>;

impl Quarantine {
    /// Ouvre (et crée si besoin) la quarantaine. Refuse une base qui serait un lien.
    pub fn open(base: &Path) -> std::io::Result<Self> {
        std::fs::create_dir_all(base)?;
        let canon = canonical_root(base)
            .map_err(|e| std::io::Error::other(format!("quarantaine invalide : {e:?}")))?;
        Ok(Self { base: canon })
    }

    pub fn base(&self) -> &Path {
        &self.base
    }

    fn op_dir(&self, op: &str) -> PathBuf {
        self.base.join(op)
    }

    fn files_dir(&self, op: &str) -> PathBuf {
        self.op_dir(op).join("files")
    }

    /// Verrouille le dossier des fichiers d'une opération (et, sous Windows, tous ses parents)
    /// contre le remplacement pendant qu'on y travaille.
    fn guard(&self, op: &str) -> std::io::Result<safefs::DirGuard> {
        valid_op_id(op)?;
        safefs::DirGuard::open(&self.files_dir(op))
    }

    pub fn begin(&self, manifest: &Manifest) -> std::io::Result<()> {
        valid_op_id(&manifest.operation_id)?;
        let dir = self.op_dir(&manifest.operation_id);
        // L'identifiant est neuf : un dossier existant est une incohérence.
        std::fs::create_dir(&dir)?;
        std::fs::create_dir(dir.join("files"))?;
        self.save(manifest)
    }

    /// Écriture atomique : fichier temporaire **neuf** (jamais un fichier existant, donc jamais
    /// un lien physique préparé à l'avance), synchronisé, puis renommage par-dessus.
    pub fn save(&self, m: &Manifest) -> std::io::Result<()> {
        valid_op_id(&m.operation_id)?;
        let dir = self.op_dir(&m.operation_id);
        let _guard = safefs::DirGuard::open(&dir)?;
        atomic_write(&dir, "manifest.json", &serde_json::to_vec_pretty(m)?)
    }

    /// Charge et valide un manifeste : version connue, identifiant égal au dossier, numéros
    /// d'éléments égaux à leur position, chemins sans composant relatif.
    pub fn load(&self, op: &str) -> std::io::Result<Manifest> {
        valid_op_id(op)?;
        let _guard = safefs::DirGuard::open(&self.op_dir(op))?;
        let raw = std::fs::read(self.op_dir(op).join("manifest.json"))?;
        let m: Manifest = serde_json::from_slice(&raw).map_err(std::io::Error::other)?;
        let bad = |why: &str| std::io::Error::new(std::io::ErrorKind::InvalidData, why.to_string());
        if m.version != MANIFEST_VERSION {
            return Err(bad("version de manifeste inconnue"));
        }
        if m.operation_id != op {
            return Err(bad("identifiant de manifeste incohérent"));
        }
        for (i, it) in m.items.iter().enumerate() {
            if it.backup() != it.inventory.is_some()
                || (it.backup()
                    && (it.original.parent() != Some(&it.root)
                        || !it
                            .original
                            .file_name()
                            .and_then(|n| n.to_str())
                            .is_some_and(crate::backup::valid_name)))
            {
                return Err(bad("sauvegarde invalide"));
            }
            if it.n as usize != i {
                return Err(bad("numérotation incohérente"));
            }
            for p in [&it.root, &it.original] {
                if !p.is_absolute()
                    || p.components()
                        .any(|c| matches!(c, Component::ParentDir | Component::CurDir))
                {
                    return Err(bad("chemin invalide"));
                }
            }
            if !is_within(&it.root, &it.original) || it.original == it.root {
                return Err(bad("élément hors de sa racine"));
            }
        }
        Ok(m)
    }

    /// Déplace un élément en quarantaine (sans sauvegarder : l'appelant sauvegarde par lots).
    pub(crate) fn move_in(
        &self,
        m: &mut Manifest,
        idx: usize,
        running: crate::engine::AppRunning,
    ) -> Result<(), SkipReason> {
        let item = &m.items[idx];
        let res = self
            .guard(&m.operation_id)
            .map_err(|_| SkipReason::OutsideRoot)
            .and_then(|_guard| {
                let move_one = if item.backup() {
                    crate::backup::verify(&item.original, item)?;
                    if running(crate::backup::SYNC) {
                        return Err(SkipReason::AppRunning);
                    }
                    safefs::move_folder
                } else {
                    move_verified
                };
                move_one(
                    &item.original,
                    &item.expected(),
                    &item.root,
                    &self.files_dir(&m.operation_id),
                    &item.n.to_string(),
                    &self.base,
                )
            });
        m.items[idx].status = match res {
            Ok(_) => ItemStatus::Moved,
            // Peut-être déplacé : reste suivi et visible, réconcilié au démarrage suivant.
            Err(SkipReason::Uncertain) => ItemStatus::Unresolved,
            Err(reason) => ItemStatus::Skipped { reason },
        };
        res.map(|_| ())
    }

    /// Opérations présentes. Une quarantaine inexistante est vide ; une quarantaine ILLISIBLE est
    /// une erreur (audit Codex E7 : elle passait pour vide). Une entrée illisible est comptée.
    fn op_ids(&self) -> std::io::Result<(Vec<String>, u64)> {
        let mut ids = vec![];
        let mut invalid = 0;
        let entries = match std::fs::read_dir(&self.base) {
            Ok(entries) => entries,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok((ids, 0)),
            Err(e) => return Err(e),
        };
        for e in entries {
            match e
                .as_ref()
                .ok()
                .and_then(|e| e.file_name().to_str().map(str::to_owned))
            {
                Some(n) if valid_op_id(&n).is_ok() => ids.push(n),
                // Fichiers temporaires, intrus à la racine ou entrées illisibles : signalés.
                _ => invalid += 1,
            }
        }
        Ok((ids, invalid))
    }

    pub fn list(&self) -> std::io::Result<QuarantineList> {
        let (ids, mut invalid) = self.op_ids()?;
        let mut operations = vec![];
        for id in ids {
            let m = match self.load(&id) {
                Ok(m) => m,
                Err(_) => {
                    invalid += 1;
                    continue;
                }
            };
            let mut v = OperationView {
                operation_id: m.operation_id.clone(),
                created_at: m.created_at,
                in_quarantine: 0,
                bytes_in_quarantine: 0,
                restored: 0,
                unresolved: 0,
                purged: 0,
                items: vec![],
            };
            for it in &m.items {
                let status = match &it.status {
                    ItemStatus::Moved | ItemStatus::RestoreFailed { .. } => {
                        v.in_quarantine += 1;
                        v.bytes_in_quarantine += it.size;
                        if matches!(it.status, ItemStatus::Moved) {
                            "moved"
                        } else {
                            "restore_failed"
                        }
                    }
                    ItemStatus::Restored { .. } => {
                        v.restored += 1;
                        "restored"
                    }
                    ItemStatus::Pending
                    | ItemStatus::Restoring
                    | ItemStatus::Unresolved
                    | ItemStatus::Purging => {
                        v.unresolved += 1;
                        "unresolved"
                    }
                    ItemStatus::Purged { .. } => {
                        v.purged += 1;
                        "purged"
                    }
                    ItemStatus::Skipped { .. } => continue,
                };
                v.items.push(ItemView {
                    n: it.n,
                    rule_id: it.rule_id.clone(),
                    original: if it.backup() {
                        "Apple MobileSync • iPhone / iPad".into()
                    } else {
                        it.original.to_string_lossy().into_owned()
                    },
                    size: it.size,
                    status: status.into(),
                });
            }
            if !v.items.is_empty() {
                operations.push(v);
            }
        }
        operations.sort_by_key(|o| std::cmp::Reverse(o.created_at));
        Ok(QuarantineList {
            operations,
            invalid_manifests: invalid,
        })
    }

    /// Réconcilie les opérations interrompues. Renvoie le nombre d'opérations réparées.
    pub fn recover(&self) -> std::io::Result<usize> {
        let mut repaired = 0;
        let (ids, _) = self.op_ids()?;
        for id in ids {
            let Ok(mut m) = self.load(&id) else { continue };
            let open = m.state == OpState::InProgress
                || m.items.iter().any(|i| {
                    matches!(
                        i.status,
                        ItemStatus::Pending
                            | ItemStatus::Restoring
                            | ItemStatus::Unresolved
                            | ItemStatus::Purging
                    )
                });
            if !open {
                continue;
            }
            let mut unresolved = false;
            for i in 0..m.items.len() {
                let it = m.items[i].clone();
                let q = self.files_dir(&m.operation_id).join(it.n.to_string());
                // Ok(true) : présent et identique ; Ok(false) : absence confirmée ;
                // Err : erreur d'accès OU fichier présent mais différent → non tranché.
                let here = match safefs::probe(&q) {
                    Ok(f)
                        if f.identity == it.identity
                            && (if it.backup() {
                                crate::backup::verify(&q, &it).is_ok()
                            } else {
                                f.size == it.size
                            }) =>
                    {
                        Ok(true)
                    }
                    Ok(_) => Err(()),
                    Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(false),
                    Err(_) => Err(()),
                };
                let next = match (&it.status, here) {
                    // Purge interrompue : encore là → toujours en quarantaine ; absent → purgé.
                    (ItemStatus::Purging, Ok(true)) => ItemStatus::Moved,
                    (ItemStatus::Purging, Ok(false)) => ItemStatus::Purged { at: now_secs() },
                    (ItemStatus::Purging, Err(_)) => ItemStatus::Unresolved,
                    (ItemStatus::Pending | ItemStatus::Unresolved, Ok(true)) => ItemStatus::Moved,
                    // Restauration DEMANDÉE puis interrompue : le fichier reste restaurable mais
                    // n'est plus « simplement en quarantaine » : `RestoreFailed` l'exclut de toute
                    // purge (revue Codex C4).
                    (ItemStatus::Restoring, Ok(true)) => ItemStatus::RestoreFailed {
                        reason: SkipReason::Uncertain,
                    },
                    // Jamais parti : toujours à sa place (ou disparu indépendamment de nous).
                    (ItemStatus::Pending, Ok(false)) => ItemStatus::Skipped {
                        reason: SkipReason::Vanished,
                    },
                    // Sorti de la quarantaine pendant une restauration : on le retrouve.
                    // Restauration demandée mais non tranchable (accès impossible) : l'intention est
                    // conservée et retentée au prochain démarrage ; jamais « moved », donc jamais
                    // purgée (revue Codex 3, C4).
                    (ItemStatus::Restoring, Err(_)) => ItemStatus::Restoring,
                    (ItemStatus::Restoring | ItemStatus::Unresolved, Ok(false)) => {
                        match find_restored(&it) {
                            Some(to) => ItemStatus::Restored { to },
                            None => ItemStatus::Unresolved,
                        }
                    }
                    (ItemStatus::Pending | ItemStatus::Unresolved, Err(_)) => {
                        ItemStatus::Unresolved
                    }
                    (other, _) => other.clone(),
                };
                if matches!(next, ItemStatus::Unresolved | ItemStatus::Restoring) {
                    unresolved = true;
                }
                m.items[i].status = next;
            }
            if !unresolved {
                m.state = OpState::Complete;
            }
            if self.save(&m).is_ok() {
                repaired += 1;
            }
        }
        Ok(repaired)
    }

    /// Supprime définitivement les éléments `moved` des opérations retenues par `eligible`.
    /// Chaque fichier est revérifié (identité, taille, dates) et supprimé par son handle ; les
    /// fichiers étrangers au manifeste ne sont jamais touchés ; `keep_going` est consulté avant
    /// chaque opération. Restauration en cours ou échouée, non résolu : jamais purgés.
    pub fn purge(
        &self,
        eligible: &dyn Fn(&Manifest, &Item) -> bool,
        keep_going: &dyn Fn() -> bool,
        now: i64,
    ) -> std::io::Result<PurgeOutcome> {
        let (ids, invalid) = self.op_ids()?;
        let mut out = PurgeOutcome::default();
        let mut failures = vec![];
        let mut unreadable = invalid;
        for id in ids {
            if !keep_going() {
                out.warning =
                    Some("purge interrompue : réglage modifié pendant l'opération".into());
                break;
            }
            let Ok(mut m) = self.load(&id) else {
                unreadable += 1;
                continue;
            };
            // Un nettoyage encore en cours (ou interrompu, non réconcilié) n'est jamais purgé.
            if m.state != OpState::Complete {
                continue;
            }
            let targets: Vec<usize> = (0..m.items.len())
                .filter(|&i| matches!(m.items[i].status, ItemStatus::Moved))
                .filter(|&i| eligible(&m, &m.items[i]))
                .collect();
            if targets.is_empty() {
                continue;
            }
            let Ok(_guard) = self.guard(&m.operation_id) else {
                unreadable += 1;
                continue;
            };
            // Intention journalisée avant toute suppression.
            for &i in &targets {
                m.items[i].status = ItemStatus::Purging;
            }
            if let Err(e) = self.save(&m) {
                out.warning = Some(format!("journal non écrit ({e}) : purge non effectuée"));
                continue;
            }
            let dir = self.files_dir(&m.operation_id);
            let mut stopped = false;
            for &i in &targets {
                // Arrêt demandé (réglage changé) : vérifié avant CHAQUE fichier ; le reste du lot
                // redevient simplement « en quarantaine » (revue Codex 3, E18).
                if stopped || !keep_going() {
                    stopped = true;
                    m.items[i].status = ItemStatus::Moved;
                    continue;
                }
                let it = m.items[i].clone();
                let q = dir.join(it.n.to_string());
                let result = if it.backup() {
                    crate::backup::purge(&q, &it, &dir)
                } else {
                    safefs::delete_verified(&q, &it.expected(), &dir)
                };
                m.items[i].status = match result {
                    Err(SkipReason::Uncertain) if it.backup() => {
                        failures.push(SkipReason::Uncertain);
                        out.warning =
                            Some("Purge interrompue, la sauvegarde peut être incomplète.".into());
                        ItemStatus::Unresolved
                    }
                    Ok(()) => {
                        out.purged += 1;
                        out.bytes_purged += it.size;
                        ItemStatus::Purged { at: now }
                    }
                    // Disparu de la quarantaine sans nous : signalé, jamais compté comme purgé.
                    Err(SkipReason::Vanished) => {
                        failures.push(SkipReason::Vanished);
                        ItemStatus::Unresolved
                    }
                    Err(reason) => {
                        failures.push(reason);
                        ItemStatus::Moved
                    }
                };
            }
            if let Err(e) = self.save(&m) {
                out.warning = Some(format!(
                    "journal non écrit ({e}) : l'état sera réconcilié au prochain démarrage"
                ));
            }
            if stopped {
                out.warning =
                    Some("purge interrompue : réglage modifié pendant l'opération".into());
                break;
            }
        }
        out.failed = crate::model::count_skips(failures);
        if unreadable > 0 && out.warning.is_none() {
            out.warning = Some(format!(
                "{unreadable} entrée(s) de quarantaine illisible(s) ignorée(s) : leurs fichiers restent en place"
            ));
        }
        Ok(out)
    }

    /// Restaure tout ou partie d'une opération. Jamais d'écrasement : en cas de collision,
    /// le fichier revient sous un nom « (restored N) ». La racine de chaque élément doit être
    /// celle que sa règle résout aujourd'hui (`root_of`), pas celle écrite dans le manifeste.
    pub fn restore(
        &self,
        op: &str,
        only: Option<&[u32]>,
        root_of: RootOf,
    ) -> std::io::Result<RestoreOutcome> {
        let mut m = self.load(op)?;
        let mut out = RestoreOutcome {
            operation_id: op.into(),
            restored: 0,
            renamed_on_collision: 0,
            failed: vec![],
            warning: None,
        };
        let targets: Vec<usize> = (0..m.items.len())
            .filter(|&i| only.is_none_or(|sel| sel.contains(&m.items[i].n)))
            .filter(|&i| {
                matches!(
                    m.items[i].status,
                    ItemStatus::Moved | ItemStatus::RestoreFailed { .. }
                )
            })
            .collect();
        if targets.is_empty() {
            return Ok(out);
        }
        let _guard = self.guard(op)?;
        // Intention journalisée avant tout renommage.
        for &i in &targets {
            m.items[i].status = ItemStatus::Restoring;
        }
        self.save(&m)?;
        let mut failures = vec![];
        for (k, &i) in targets.iter().enumerate() {
            let it = m.items[i].clone();
            m.items[i].status = match self.restore_one(&m.operation_id, &it, root_of) {
                Ok((to, renamed)) => {
                    out.restored += 1;
                    if renamed {
                        out.renamed_on_collision += 1;
                    }
                    ItemStatus::Restored { to }
                }
                // Restauration incertaine : l'intention reste « restoring » ; la reprise au
                // démarrage la tranche (retrouvé dehors → restauré ; encore dedans → échec
                // restaurable). Jamais « unresolved », qui pourrait redevenir « moved ».
                Err(SkipReason::Uncertain) => {
                    failures.push(SkipReason::Uncertain);
                    ItemStatus::Restoring
                }
                Err(reason) => {
                    failures.push(reason);
                    ItemStatus::RestoreFailed { reason }
                }
            };
            if (k + 1) % 200 == 0 {
                if let Err(e) = self.save(&m) {
                    out.warning = Some(format!("journal non écrit ({e}) : restauration arrêtée, l'état sera réconcilié au prochain démarrage"));
                    break;
                }
            }
        }
        if let Err(e) = self.save(&m) {
            out.warning = Some(format!(
                "journal non écrit ({e}) : l'état sera réconcilié au prochain démarrage"
            ));
        }
        out.failed = crate::model::count_skips(failures);
        Ok(out)
    }

    fn restore_one(
        &self,
        op: &str,
        it: &Item,
        root_of: RootOf,
    ) -> Result<(PathBuf, bool), SkipReason> {
        let src = self.files_dir(op).join(it.n.to_string());
        let current = root_of(&it.rule_id).ok_or(SkipReason::Unsupported)?;
        let root = canonical_root(&current).map_err(|_| SkipReason::Vanished)?;
        if root != it.root || !is_within(&root, &it.original) {
            return Err(SkipReason::OutsideRoot);
        }
        let parent = it.original.parent().ok_or(SkipReason::OutsideRoot)?;
        let name = it
            .original
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or(SkipReason::Special)?
            .to_owned();
        if it.backup() {
            crate::backup::verify(&src, it)?;
            // Une sauvegarde renommée ne serait plus reconnue par Apple.
            safefs::move_folder(&src, &it.expected(), &self.base, parent, &name, &root)?;
            return Ok((parent.join(name), false));
        }
        ensure_dirs_under(&root, parent)?;
        let mut target = name.clone();
        let mut renamed = false;
        for attempt in 1..=50u32 {
            if std::fs::symlink_metadata(parent.join(&target)).is_err() {
                // `move_verified` ouvre `parent` sans suivre de lien et vérifie qu'il est sous
                // la racine au moment même du renommage.
                match move_verified(&src, &it.expected(), &self.base, parent, &target, &root) {
                    Ok(_) => return Ok((parent.join(&target), renamed)),
                    Err(SkipReason::IoError)
                        if std::fs::symlink_metadata(parent.join(&target)).is_ok() => {}
                    Err(e) => return Err(e),
                }
            }
            renamed = true;
            target = collision_name(&name, attempt);
        }
        Err(SkipReason::IoError)
    }
}

/// Recrée les dossiers manquants entre `root` et `dir`, un composant à la fois, en refusant
/// tout composant existant qui ne serait pas un dossier ordinaire.
fn ensure_dirs_under(root: &Path, dir: &Path) -> Result<(), SkipReason> {
    let rel = dir
        .strip_prefix(root)
        .map_err(|_| SkipReason::OutsideRoot)?;
    let mut p = root.to_path_buf();
    for c in rel.components() {
        let Component::Normal(part) = c else {
            return Err(SkipReason::OutsideRoot);
        };
        p.push(part);
        match std::fs::symlink_metadata(&p) {
            Ok(m) if safefs::kind_of(&m) == crate::model::FileKind::Directory => {}
            Ok(_) => return Err(SkipReason::Special),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                std::fs::create_dir(&p).map_err(|_| SkipReason::AccessDenied)?
            }
            Err(_) => return Err(SkipReason::AccessDenied),
        }
    }
    Ok(())
}

/// Après une restauration interrompue, retrouve le fichier par identité à son emplacement
/// d'origine ou sous un nom de collision.
fn find_restored(it: &Item) -> Option<PathBuf> {
    let parent = it.original.parent()?;
    let name = it.original.file_name()?.to_str()?;
    let candidates =
        std::iter::once(name.to_owned()).chain((1..=50).map(|k| collision_name(name, k)));
    for c in candidates {
        let p = parent.join(&c);
        if let Ok(f) = safefs::probe(&p) {
            if f.identity == it.identity
                && (if it.backup() {
                    crate::backup::verify(&p, it).is_ok()
                } else {
                    f.size == it.size
                })
                && (it.precise_mtime.is_none() || f.precise_mtime == it.precise_mtime)
            {
                return Some(p);
            }
        }
    }
    None
}

/// Écrit `name` dans `dir` via un temporaire neuf puis un renommage atomique.
pub fn atomic_write(dir: &Path, name: &str, bytes: &[u8]) -> std::io::Result<()> {
    let tmp = dir.join(format!(".{name}.{}.tmp", random_id()));
    let mut f = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&tmp)?;
    let res = f.write_all(bytes).and_then(|_| f.sync_all());
    drop(f);
    if let Err(e) = res.and_then(|_| std::fs::rename(&tmp, dir.join(name))) {
        let _ = std::fs::remove_file(&tmp);
        return Err(e);
    }
    Ok(())
}

fn valid_op_id(op: &str) -> std::io::Result<()> {
    if !op.is_empty()
        && op.len() <= 64
        && op.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
    {
        Ok(())
    } else {
        Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "identifiant d'opération invalide",
        ))
    }
}

pub fn collision_name(name: &str, n: u32) -> String {
    let suffix = if n == 1 {
        " (restored)".to_string()
    } else {
        format!(" (restored {n})")
    };
    match name.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => format!("{stem}{suffix}.{ext}"),
        _ => format!("{name}{suffix}"),
    }
}

pub fn new_manifest(operation_id: String, items: Vec<Item>) -> Manifest {
    Manifest {
        version: MANIFEST_VERSION,
        operation_id,
        created_at: now_secs(),
        state: OpState::InProgress,
        items,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn collision_names() {
        assert_eq!(collision_name("a.tmp", 1), "a (restored).tmp");
        assert_eq!(collision_name("a.tmp", 3), "a (restored 3).tmp");
        assert_eq!(collision_name(".hidden", 1), ".hidden (restored)");
        assert_eq!(collision_name("noext", 2), "noext (restored 2)");
    }

    #[test]
    fn op_ids_cannot_traverse() {
        assert!(valid_op_id("20261215-abc").is_ok());
        assert!(valid_op_id("../x").is_err());
        assert!(valid_op_id("a\\b").is_err());
        assert!(valid_op_id("").is_err());
    }

    #[test]
    fn atomic_write_never_reuses_an_existing_temp_file() {
        let d = tempfile::tempdir().unwrap();
        atomic_write(d.path(), "m.json", b"one").unwrap();
        atomic_write(d.path(), "m.json", b"two").unwrap();
        assert_eq!(std::fs::read(d.path().join("m.json")).unwrap(), b"two");
        // Aucun temporaire ne traîne.
        assert_eq!(std::fs::read_dir(d.path()).unwrap().count(), 1);
    }
}
