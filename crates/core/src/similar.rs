//! Images qui se ressemblent : rafales, retouches, copies réduites. Lecture seule. Deux images sont
//! rapprochées si leurs formes (dégradés horizontaux) ET leurs couleurs concordent ; dans le doute,
//! elles ne le sont pas. Même garantie que les doublons : une image reste toujours dans le groupe.

use crate::model::{FileFacts, FileKind};
use crate::personal::{assemble, walk, DuplicateReport, Duplicates, MIN_SIZE};
use crate::safefs::{self, canonical_root, RootError};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::Mutex;

/// Au-delà, les plus récentes seulement ; le rapport le dit (`truncated`).
pub const MAX_IMAGES: usize = 6_000;
/// Image décodée en mémoire, au plus : une photo de 50 mégapixels passe, une « bombe » non.
const MAX_PIXELS: u64 = 60_000_000;
const MAX_FILE: u64 = 100 * 1024 * 1024;
const SIDE: usize = 16;
/// Bits de forme différents tolérés, sur 256.
const SHAPE: u32 = 26;
/// Écart de couleur moyen toléré par case, sur 255.
const COLOR: u32 = 14;

fn is_photo(name: &str) -> bool {
    Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| {
            ["jpg", "jpeg", "png", "webp", "bmp"]
                .iter()
                .any(|x| x.eq_ignore_ascii_case(e))
        })
}

#[derive(Clone, PartialEq)]
struct Sign {
    shape: [u64; 4],
    /// Moyennes RVB sur une grille de 4 × 4.
    color: [u8; 48],
    /// Largeur / hauteur, en pour mille.
    ratio: u32,
}

impl Sign {
    fn like(&self, o: &Sign) -> bool {
        let bits: u32 = (0..4)
            .map(|i| (self.shape[i] ^ o.shape[i]).count_ones())
            .sum();
        let color: u32 = (0..48)
            .map(|i| u32::from(self.color[i].abs_diff(o.color[i])))
            .sum();
        bits <= SHAPE && color <= COLOR * 48 && self.ratio.abs_diff(o.ratio) * 20 <= self.ratio
    }
}

/// `None` : illisible, trop grande, ou trop unie pour être comparée (page blanche, fond noir).
fn sign(file: std::fs::File) -> Option<Sign> {
    let mut reader = image::ImageReader::new(std::io::BufReader::new(file))
        .with_guessed_format()
        .ok()?;
    let mut limits = image::Limits::default();
    limits.max_alloc = Some(MAX_PIXELS * 4);
    reader.limits(limits);
    let img = reader.decode().ok()?;
    let (w, h) = (img.width(), img.height());
    if w < 64 || h < 64 {
        return None;
    }
    let small = img.thumbnail_exact(SIDE as u32 + 1, SIDE as u32).to_rgb8();
    let luma = |x: usize, y: usize| {
        let p = small.get_pixel(x as u32, y as u32).0;
        (u32::from(p[0]) * 299 + u32::from(p[1]) * 587 + u32::from(p[2]) * 114) / 1000
    };
    let (mut shape, mut marked) = ([0u64; 4], 0);
    for y in 0..SIDE {
        for x in 0..SIDE {
            let (a, b) = (luma(x, y), luma(x + 1, y));
            marked += usize::from(a.abs_diff(b) >= 4);
            if a > b {
                let i = y * SIDE + x;
                shape[i / 64] |= 1 << (i % 64);
            }
        }
    }
    // Sans relief, la « forme » ne serait que du bruit.
    if marked < SIDE * SIDE / 8 {
        return None;
    }
    let mut color = [0u8; 48];
    for (i, p) in img.thumbnail_exact(4, 4).to_rgb8().pixels().enumerate() {
        color[i * 3..i * 3 + 3].copy_from_slice(&p.0);
    }
    Some(Sign {
        shape,
        color,
        ratio: w * 1000 / h,
    })
}

/// Comme `find_duplicates` ; `progress` : (images lues, octets lus).
pub fn find_similar(
    root: &Path,
    scan_id: String,
    skip: &dyn Fn(&Path) -> bool,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(u64, u64),
) -> Result<Duplicates, RootError> {
    let root = canonical_root(root)?;
    let mut r = DuplicateReport::empty(scan_id, &root);
    let keep = |name: &str, size: u64| (MIN_SIZE..=MAX_FILE).contains(&size) && is_photo(name);
    let (paths, _) = walk(&root, &mut r, skip, &keep, cancel, &mut |_, _| {});
    let mut photos: Vec<(PathBuf, FileFacts)> = paths
        .into_iter()
        .filter_map(|(_, p)| match safefs::probe(&p) {
            Ok(f) if f.kind == FileKind::Regular && f.links == 1 => Some((p, f)),
            Ok(_) => None,
            Err(_) => {
                r.unreadable += 1;
                None
            }
        })
        .collect();
    photos.sort_by_key(|(_, f)| std::cmp::Reverse(f.modified));
    if photos.len() > MAX_IMAGES {
        photos.truncate(MAX_IMAGES);
        r.truncated = true;
    }

    // Décoder coûte cher : quatre lectures à la fois au plus, une seule sur un petit PC.
    let workers = std::thread::available_parallelism().map_or(1, |n| (n.get() / 2).clamp(1, 4));
    let (next, done, bytes) = (AtomicUsize::new(0), AtomicU64::new(0), AtomicU64::new(0));
    let signs: Mutex<Vec<Option<Sign>>> = Mutex::new(vec![None; photos.len()]);
    std::thread::scope(|s| {
        let work = || {
            while !cancel.load(Ordering::Relaxed) {
                let i = next.fetch_add(1, Ordering::Relaxed);
                let Some((path, facts)) = photos.get(i) else {
                    break;
                };
                // Un fichier abîmé ne doit pas arrêter la recherche, même s'il piège le décodeur.
                let found =
                    std::panic::catch_unwind(|| std::fs::File::open(path).ok().and_then(sign))
                        .unwrap_or(None);
                signs.lock().unwrap_or_else(|e| e.into_inner())[i] = found;
                bytes.fetch_add(facts.size, Ordering::Relaxed);
                done.fetch_add(1, Ordering::Relaxed);
            }
        };
        let running: Vec<_> = (0..workers).map(|_| s.spawn(work)).collect();
        while running.iter().any(|t| !t.is_finished()) {
            std::thread::sleep(std::time::Duration::from_millis(20));
            progress(done.load(Ordering::Relaxed), bytes.load(Ordering::Relaxed));
        }
    });
    if cancel.load(Ordering::Relaxed) {
        r.cancelled = true;
    }

    // Chaque image est comparée à la première de chaque groupe, jamais de proche en proche : une suite
    // de petites différences ne réunit pas deux images sans rapport.
    let mut groups: Vec<(Sign, Vec<(PathBuf, FileFacts)>)> = vec![];
    let signs = signs.into_inner().unwrap_or_else(|e| e.into_inner());
    for ((path, facts), sign) in photos.into_iter().zip(signs) {
        let Some(sign) = sign else { continue };
        // Modifiée pendant la lecture : ce qui a été comparé n'existe plus.
        if !safefs::probe(&path).is_ok_and(|x| x == facts) {
            continue;
        }
        match groups.iter_mut().find(|(lead, _)| lead.like(&sign)) {
            // Copie exacte selon toute vraisemblance : c'est l'affaire des doublons.
            Some((lead, l)) if *lead == sign && l.iter().any(|(_, f)| f.size == facts.size) => {}
            Some((_, l)) => l.push((path, facts)),
            None => groups.push((sign, vec![(path, facts)])),
        }
    }
    let found = groups
        .into_iter()
        .filter(|(_, l)| l.len() > 1)
        .map(|(_, mut l)| {
            // La plus lourde d'abord, en général la meilleure : c'est elle que l'on garde par défaut.
            l.sort_by(|a, b| b.1.size.cmp(&a.1.size).then_with(|| a.0.cmp(&b.0)));
            l
        })
        .collect();
    progress(done.into_inner(), bytes.into_inner());
    Ok(assemble(&root, r, found))
}
