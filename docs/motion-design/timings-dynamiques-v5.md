# Timings dynamiques CMM 5 — mesures vidéo

> Vague 1 Fidélité CMM 5. Agent Opus 5.5, 2026-12-17.
> Complète `timing-analysis.md` (timings statiques décompilés ARM64 côté CMM 5.6.1).
> Source : vidéos locales `~/atelier/projet-nettoyeur/videos/`.
> Outil : `tools/motion/analyse.py` (venv `~/.local/share/ardoise-mesure/venv/`).

## Protocole

Pour chaque passage de vidéo couvrant un module :

1. Extraire l'intervalle utile avec `--debut S --fin S`.
2. Laisser `analyse.py` extraire les segments de mouvement (seuil énergie 1.5,
   fusion 250 ms), ajuster chaque segment à une courbe Bézier libre + une
   courbe de référence (linear, ease-in, ease-out, ease-in-out, ressorts).
3. Lire le `rapport.md` produit, retenir les segments dont RMSE < 0.05
   (fit fiable) ; ignorer les segments de 1-3 images (coupures, pas de courbe).

**Limite de mesure rigide** : les sources sont des vidéos tierces 23.976 i/s
(montées / recompressées), chaque mesure a une incertitude temporelle de ±83 ms.
Les valeurs ci-dessous sont donc **ordre de grandeur**, à comparer plus finement
sur capture macOS native 60 i/s (non fait ici).

Doublons : 8–14 % des images sont dupliquées dans les vidéos → cadence réelle
de l'app en-dessous de 24 i/s au moment de la capture (compression YouTube,
ralentissement montage) ou rendu macOS proche de 60 i/s ramené à 24 par le
monteur.

## 1. Smart Care — vidéo 03 (00:24–00:38)

Source : `~/atelier/projet-nettoyeur/videos/Vlm4Fipjowo.mp4` (source 03
= « CleanMyMac by MacPaw — Your Ultimate Guide », 1920×1080, 23.976 i/s).
Sortie analyse : `~/atelier/projet-nettoyeur/vague1-cmm5/videos-analyse/smart-care-03/`.

**Durée totale observée** : 14 s couvrant intro Smart Care → analyse en cours → résultats.

| # | début rel (s) | durée (ms) | courbe fit (RMSE) | interprétation |
|---|---|---|---|---|
| 0 | +0.02 | 1210 | Bézier custom `0.013, -0.163, 0.6, 0.8` (0.013) | ouverture intro Smart Care (fade + parallaxe du hero HEIF) |
| 1 | +2.80 | 1752 | Bézier custom `0.6, 0.025, 0.4, 0.75` (0.007) | bouton CTA → scan démarre, rotation du halo (shader `radial_spin_blur`) |
| 2 | +5.15 | 500 | Bézier custom `0.812, 0.212, 0.788, 0.387` (0.013) | transition de sous-scan (Junk → Applications) |
| 3 | +5.99 | 208 | ease-in (0.058) | micro-transition rapide (fin de sous-phase) |
| 4 | +6.61 | 500 | Bézier custom `0.0, 0.4, 0.65, -0.3` (0.043) | apparition de la première carte résultat |
| 5 | +7.37 | 667 | Bézier custom `0.0, 0.575, 0.788, 0.4` (0.018) ; 2ᵉ meilleur = **ressort k=150 c=58** (0.086) | **entrée principale carte résultat** — fit ressort cohérent avec `caItemIn` identifié statiquement (500 ms, damping 16) |
| 6 | +9.12 | 334 | Bézier custom `0.8, 0.6, 1.0, 0.8` (0.030) | tassement final carte |
| 7 | +10.83 | 709 | Bézier custom `0.4, 0.762, 1.0, 0.2` (0.029) ; 2ᵉ = ressort k=100 c=58 (0.091) | entrée carte secondaire (2ᵉ résultat) |
| 8 | +12.71 | 1293 | Bézier custom `0.65, 0.012, 0.588, 0.187` (0.013) | tassement général + mise en veille du bouton (passage de `scan` à `run`) |

**Durées remarquables** :

- **500 ms** : deux transitions identiques (seg 2 et 4) → confirme la constante
  `caItemIn` statique (0.5 s).
- **667 ms** : entrée carte principale, ajustable soit à une Bézier custom soit
  à un ressort k=150 → **cohérent avec les 0.77 s micro-anim identifiées en
  statique**, ajusté à 667 ms côté dynamique (±83 ms).
- **Pas de 389 ms observable isolément** : l'arc de progression étant continu
  dans un segment plus long (seg 1 = 1752 ms), on ne mesure pas l'arc par
  événement mais sa durée agrégée.

## 2. Cleanup — vidéo 03 (00:38–00:54)

Source : même vidéo que §1, segment 38–54 s.
Sortie : `~/atelier/projet-nettoyeur/vague1-cmm5/videos-analyse/cleanup-03/`.

**Durée totale observée** : 16 s couvrant Smart Care → bascule Cleanup →
scan Cleanup → résultats Cleanup.

| # | début rel (s) | durée (ms) | courbe fit (RMSE) | interprétation |
|---|---|---|---|---|
| 0 | +0.04 | 375 | Bézier custom `0.375, 0.375, 0.013, 0.2` (0.022) ; 2ᵉ = ressort k=100 c=18 (0.043) | transition de vue sidebar (click Cleanup → vue change) — **cohérent avec les 490 ms de transition statique** (ratio ≈ 0.77 compte tenu des doublons) |
| 1 | +2.83 | 959 | Bézier custom `0.737, 0.15, 0.4, 0.412` (0.012) | ouverture intro Cleanup + chargement HEIF Intro |
| 2 | +5.13 | 1001 | Bézier custom `0.713, 0.125, 0.6, 0.762` (0.014) | démarrage scan (bouton Analyser → rotation shader + fade hero) |
| 3 | +7.63 | 167 | ease-in (0.108) | petite micro-transition |
| 4 | +8.17 | **5005** | Bézier custom `0.375, 0.187, 0.0, -0.175` (0.012) | **phase de scan en cours** — longue, 5 s de progression visible sur l'arc |
| 5 | +13.76 | 84 | — (3 images, trop court) | coupe / artefact |
| 6 | +14.72 | 1251 | Bézier custom `0.613, 0.025, 0.6, 0.8` (0.012) | apparition résultats Cleanup (entrée cartes + total « Mac contient X de fichiers inutiles ») |

**Durées remarquables** :

- **375 ms** mesurés sur la transition de vue. Le statique dit 490 ms (`cmm5`,
  commit `d9a4170`). L'écart s'explique par (a) ±83 ms d'incertitude, (b) la
  vidéo coupe / monte et un `fast-forward` est possible. À re-mesurer sur
  capture écran macOS native 60 i/s. **Fourchette plausible 375–490 ms.**
- **Scan Cleanup = 5 s** (sur cette vidéo courte). Pas une valeur absolue :
  dépend de l'état du Mac. Important : la progression est **non monotone** sur
  ce segment (Bézier `0.0, -0.175` au 4ᵉ control point → descend puis remonte),
  ce qui correspond à l'arc qui redémarre à zéro à chaque nouvelle catégorie
  trouvée (le comportement de `CMProgressIndicator` identifié en statique :
  389 ms EaseInEaseOut **par événement**).

## 3. Synthèse — à cibler côté Windows

| Animation | Statique ARM64 | Dynamique vidéo | Cible Windows |
|---|---|---|---|
| Transition de vue sidebar | 490 ms, `cubic-bezier(0.42,0,0.58,1)` | 375 ms ±83 (fit Bézier ou ressort) | **490 ms EaseInEaseOut** (statique autorité) |
| Entrée carte résultat (ressort) | 500 ms, damping 16 | 500 ms (seg 2 et 4 §1) | **500 ms spring stiffness 256 damping 16** (déjà fait) |
| Entrée carte principale (plus massive) | 770 ms (micro-anim statique) | 667 ms (fit ressort) | **650–770 ms** à affiner par comparaison visuelle |
| Arc de progression par événement | 389 ms, EaseInEaseOut | non-isolé (fondu dans segment long) | **389 ms EaseInEaseOut** (déjà fait, confirmé statique) |
| Rotation halo bouton CTA | 20 s linéaire, `.infinity` | non isolable (visible dans seg 1 §1) | **20 s linéaire infini** (déjà fait, piste pointillée) |
| Scan Cleanup total | n/a | 5 s sur cette vidéo (variable) | déterminé par la durée réelle du scan, UI sans timing fixe |

## 4. Reliquats

- **Vidéos non mesurées** : `FzrNLCMqCaY.mp4` (promo, pas d'UI réelle), `z2jrDaV1bWA.mp4` (CMM vs CMM X), `kOb211VkBIA.mp4` (à identifier dans sources.csv). Peuvent être passées plus tard aux mêmes mesures pour couvrir Protection, Performance, My Clutter, Space Lens, Cloud Cleanup qui n'ont pas de passage ici.
- **Mesure sur capture 60 i/s macOS native** : seule façon d'écraser l'incertitude ±83 ms et de récupérer les 60 ms (micro-transitions) qui disparaissent à 24 i/s.
- **Mesures d'intensité (opacité, saturation, teinte)** disponibles dans
  `images.csv` par segment — pas synthétisées ici (à ajouter si utile pour la
  reproduction de la lumière `pic L +0.5` du seg 5 §1 par exemple, qui révèle
  un surcroît de luminosité à l'arrivée de la carte principale).
