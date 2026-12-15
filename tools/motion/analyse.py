#!/usr/bin/env python3
"""Analyse image par image d'une séquence vidéo (référence ou enregistrement du Lab).

usage : analyse.py <video> <dossier_sortie> --debut S --fin S [--roi x,y,w,h] [--nom etiquette]
        [--seuil-mouvement 1.5] [--seuil-coupe 0.45]

Produit dans le dossier de sortie :
  images.csv       une ligne par image décodée (PTS réel) : luminance, hautes lumières, saturation,
                   teinte, énergie de mouvement, flux optique, distance d'histogramme, doublon
  analyse.json     métadonnées, coupes, segments de mouvement, courbe de progression de chaque
                   segment et ajustement (Bézier nommées, Bézier libre, ressort), incertitudes
  courbes.png      chronologie : énergie, luminance, hautes lumières, flux
  segment-NN.png   progression mesurée vs meilleure courbe
  storyboard.jpg   images clés horodatées (début / 25 / 50 / 75 % / fin de chaque segment)
  rapport.md       synthèse lisible, chiffres + limites de mesure
"""

from __future__ import annotations

import argparse
import csv
import math
from pathlib import Path

import sys

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))  # -I retire le dossier du script
from commun import contact_sheet, fit_curve, cubic_bezier, plot, probe, read_frames, spring, write_json

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument("video", type=Path)
ap.add_argument("sortie", type=Path)
ap.add_argument("--debut", type=float, default=0.0)
ap.add_argument("--fin", type=float, default=None)
ap.add_argument("--roi", type=str, default=None, help="x,y,w,h en pixels source")
ap.add_argument("--nom", type=str, default=None)
ap.add_argument("--seuil-mouvement", type=float, default=1.5, help="énergie (niveaux de gris moyens) au-dessus de laquelle une image « bouge »")
ap.add_argument("--fusion-ms", type=float, default=250, help="fusionne deux segments séparés par moins que cet intervalle")
ap.add_argument("--seuil-coupe", type=float, default=0.45, help="distance de Bhattacharyya au-dessus de laquelle on déclare une coupe")
a = ap.parse_args()

meta = probe(a.video)
fin = a.fin if a.fin is not None else meta.duration
roi = tuple(int(v) for v in a.roi.split(",")) if a.roi else None
a.sortie.mkdir(parents=True, exist_ok=True)

ANALYSE_W = 480  # largeur de travail du flux optique (coût CPU borné)

rows: list[dict] = []
thumbs: list[tuple[float, np.ndarray]] = []
gray_prev = None
small_prev = None
hist_prev = None
for t, img in read_frames(a.video, a.debut, fin, roi):
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)
    L = lab[..., 0].astype(np.float32) * (100 / 255)
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    sc = ANALYSE_W / gray.shape[1]
    small = cv2.resize(gray, (ANALYSE_W, max(8, int(gray.shape[0] * sc))), interpolation=cv2.INTER_AREA)
    hist = cv2.calcHist([hsv], [0, 1, 2], None, [16, 8, 8], [0, 180, 0, 256, 0, 256])
    cv2.normalize(hist, hist)
    s = hsv[..., 1].astype(np.float32) / 255
    # teinte moyenne pondérée par la saturation (moyenne circulaire)
    ang = hsv[..., 0].astype(np.float32) * (2 * math.pi / 180)
    hx, hy = float((np.cos(ang) * s).mean()), float((np.sin(ang) * s).mean())
    row = {
        "t": round(t, 4),
        "L_moy": float(L.mean()),
        "L_p99": float(np.percentile(L, 99)),
        "L_ecart": float(L.std()),
        "sat_moy": float(s.mean()),
        "teinte": (math.degrees(math.atan2(hy, hx)) % 360) if (hx or hy) else 0.0,
        "energie": 0.0,
        "flux_moy": 0.0,
        "flux_dir": 0.0,
        "flux_cohesion": 0.0,
        "hist_dist": 0.0,
        "doublon": 0,
    }
    if gray_prev is not None:
        row["energie"] = float(np.abs(gray.astype(np.int16) - gray_prev.astype(np.int16)).mean())
        row["doublon"] = int(row["energie"] < 0.15)
        row["hist_dist"] = float(cv2.compareHist(hist_prev, hist, cv2.HISTCMP_BHATTACHARYYA))
        flow = cv2.calcOpticalFlowFarneback(small_prev, small, None, 0.5, 3, 15, 3, 5, 1.2, 0)
        mag = np.hypot(flow[..., 0], flow[..., 1]) / sc  # en pixels source
        mov = mag > 0.5
        if mov.any():
            fx, fy = float(flow[..., 0][mov].mean()), float(flow[..., 1][mov].mean())
            row["flux_moy"] = float(mag[mov].mean())
            row["flux_dir"] = math.degrees(math.atan2(-fy, fx)) % 360  # 0° = droite, 90° = haut
            # cohésion : 1 = tout bouge dans la même direction (translation), ~0 = zoom/rotation/bruit
            row["flux_cohesion"] = float(math.hypot(fx, fy) / max(1e-6, mag[mov].mean() / sc))
    rows.append(row)
    thumbs.append((t, cv2.resize(img, (ANALYSE_W, int(img.shape[0] * ANALYSE_W / img.shape[1])), interpolation=cv2.INTER_AREA)))
    gray_prev, small_prev, hist_prev = gray, small, hist

if len(rows) < 3:
    raise SystemExit("Trop peu d'images dans l'intervalle.")

with open(a.sortie / "images.csv", "w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
    w.writeheader()
    w.writerows(rows)

T = np.array([r["t"] for r in rows])
E = np.array([r["energie"] for r in rows])
D = np.array([r["hist_dist"] for r in rows])
dt = np.diff(T)
frame_ms = float(np.median(dt) * 1000)
dup_ratio = float(np.mean([r["doublon"] for r in rows[1:]]))

# Coupes : saut d'histogramme ET d'énergie très au-dessus du voisinage.
cuts = []
for i in range(1, len(rows)):
    neigh = np.median(E[max(1, i - 6) : i + 6]) if len(E) > 2 else 0
    if D[i] > a.seuil_coupe and E[i] > max(8.0, 4 * neigh):
        cuts.append(i)

# Segments de mouvement : images consécutives au-dessus du seuil, séparées par les coupes,
# tolérance d'une image calme (doublon d'encodage) à l'intérieur d'un segment.
moving = E > a.seuil_mouvement
for c in cuts:
    moving[c] = False
segs: list[tuple[int, int]] = []
i = 1
while i < len(rows):
    if moving[i]:
        j = i
        while j + 1 < len(rows) and moving[j + 1] and (j + 1) not in cuts:
            j += 1
        segs.append((i - 1, j))  # de l'image de départ (calme) à la dernière en mouvement
        i = j + 1
    else:
        i += 1
# Fusion : deux segments séparés par moins de --fusion-ms sans coupe forment une seule
# transition (doublons d'encodage, fondu lent sous le seuil, chorégraphie en plusieurs temps).
merged: list[tuple[int, int]] = []
for s0, s1 in segs:
    if merged and (T[s0] - T[merged[-1][1]]) * 1000 <= a.fusion_ms and not any(merged[-1][1] < c <= s0 for c in cuts):
        merged[-1] = (merged[-1][0], s1)
    else:
        merged.append((s0, s1))
segs = merged


def progress(i0: int, i1: int) -> np.ndarray:
    """Progression perceptive d'une transition : 1 - d(f_t, f_fin)/d(f_début, f_fin), avec d la
    distance L1 moyenne en niveaux de gris. Monotone si l'animation l'est ; un dépassement
    (rebond) apparaît comme une progression qui redescend avant de finir."""
    g = [cv2.cvtColor(thumbs[k][1], cv2.COLOR_BGR2GRAY).astype(np.float32) for k in range(i0, i1 + 1)]
    end, start = g[-1], g[0]
    tot = float(np.abs(start - end).mean())
    if tot < 0.5:
        return np.zeros(len(g))
    return np.array([1 - float(np.abs(x - end).mean()) / tot for x in g])


segments = []
for n, (i0, i1) in enumerate(segs):
    if i1 - i0 < 2:
        continue
    t = T[i0 : i1 + 1]
    p = progress(i0, i1)
    entry = {
        "n": len(segments),
        "debut": round(float(T[i0]), 4),
        "fin": round(float(T[i1]), 4),
        "duree_ms": round(float((T[i1] - T[i0]) * 1000), 1),
        "incertitude_ms": round(2 * frame_ms, 1),
        "images": int(i1 - i0 + 1),
        "energie_max": round(float(E[i0 : i1 + 1].max()), 2),
        "flux_moy_max_px": round(float(max(r["flux_moy"] for r in rows[i0 : i1 + 1])), 2),
        "flux_cohesion_moy": round(float(np.mean([r["flux_cohesion"] for r in rows[i0 + 1 : i1 + 1]])), 2),
        "luminance_delta": round(rows[i1]["L_moy"] - rows[i0]["L_moy"], 2),
        "luminance_pic": round(max(r["L_moy"] for r in rows[i0 : i1 + 1]) - max(rows[i0]["L_moy"], rows[i1]["L_moy"]), 2),
        "progression": [round(float(v), 4) for v in p],
        "temps": [round(float(v), 4) for v in t],
        "non_monotone": bool(np.any(np.diff(p) < -0.05)),
    }
    if entry["images"] >= 4 and np.ptp(p) > 0.5:
        entry["ajustement"] = fit_curve(t, p, libre=entry["images"] >= 8)
    else:
        entry["ajustement"] = None
        entry["remarque"] = "trop peu d'images ou progression non mesurable : pas d'ajustement"
    segments.append(entry)

summary = {
    "video": a.video.name,
    "nom": a.nom or a.video.stem,
    "intervalle": [a.debut, fin],
    "roi": roi,
    "source": {"largeur": meta.width, "hauteur": meta.height, "fps": round(meta.fps, 3), "codec": meta.codec, "duree": round(meta.duration, 3)},
    "images_analysees": len(rows),
    "intervalle_image_ms": round(frame_ms, 2),
    "proportion_doublons": round(dup_ratio, 3),
    "coupes": [round(float(T[c]), 4) for c in cuts],
    "segments": segments,
    "limites": [
        f"Résolution temporelle : une image = {frame_ms:.1f} ms ; toute durée est à ±{2 * frame_ms:.0f} ms.",
        "Vidéo compressée/montée : les durées ne valent que pour un plan continu sans coupe.",
        "La progression est perceptive (distance de pixels), pas une mesure de position ; une transition d'opacité et un déplacement donnent des courbes différentes pour la même courbe d'interpolation (voir observations : fond linéaire mesuré comme ease-in-out).",
        "Doublons > 0,3 : la cadence d'animation réelle est inférieure à celle du fichier.",
    ],
}
write_json(a.sortie / "analyse.json", summary)

# ---------- Graphiques ----------
marks = [s["debut"] for s in segments] + [s["fin"] for s in segments]
cv2.imwrite(
    str(a.sortie / "courbes.png"),
    np.vstack(
        [
            plot([("energie", T, E, (90, 200, 255)), ("flux px", T, np.array([r["flux_moy"] for r in rows]), (120, 255, 140))], f"{summary['nom']} - mouvement", marks=marks),
            plot([("L moy", T, np.array([r["L_moy"] for r in rows]), (240, 240, 240)), ("L p99 (hautes lumieres)", T, np.array([r["L_p99"] for r in rows]), (80, 200, 255)), ("saturation", T, np.array([r["sat_moy"] for r in rows]), (255, 120, 200))], "lumiere", marks=marks),
        ]
    ),
)
for s in segments:
    t = np.array(s["temps"])
    p = np.array(s["progression"])
    ser = [("mesure", t, p, (240, 240, 240))]
    b = s["ajustement"] and s["ajustement"]["meilleur"]
    if b:
        tt = np.linspace(t[0], t[-1], 120)
        if b["courbe"] == "ressort":
            q = spring(b["stiffness"], b["damping"])(tt - t[0])
        else:
            q = cubic_bezier(*b["bezier"])((tt - t[0]) / (t[-1] - t[0]))
        q = np.clip(q, min(p.min(), 0), max(p.max(), 1.05))
        ser.append((b["courbe"], tt, q, (90, 200, 255)))
    cv2.imwrite(str(a.sortie / f"segment-{s['n']:02d}.png"), plot(ser, f"segment {s['n']} {s['duree_ms']:.0f} ms", w=800, h=320))

# ---------- Storyboard ----------
picks: list[int] = []
labels: list[str] = []
for s in segments:
    i0 = int(np.searchsorted(T, s["debut"] - 1e-6))
    i1 = int(np.searchsorted(T, s["fin"] - 1e-6))
    for frac in (0, 0.25, 0.5, 0.75, 1):
        k = i0 + round(frac * (i1 - i0))
        picks.append(k)
        labels.append(f"S{s['n']} {int(frac * 100):3d}%  {T[k]:.3f}s")
if not picks:  # aucun mouvement : 12 images réparties
    for k in np.linspace(0, len(rows) - 1, 12).astype(int):
        picks.append(int(k))
        labels.append(f"{T[k]:.3f}s")
sheet = contact_sheet([thumbs[k][1] for k in picks], labels, cols=5, cell_w=300)
cv2.imwrite(str(a.sortie / "storyboard.jpg"), sheet, [cv2.IMWRITE_JPEG_QUALITY, 88])

# ---------- Rapport ----------
L = [f"# Analyse — {summary['nom']}", ""]
L.append(f"Source `{a.video.name}` : {meta.width}×{meta.height}, {meta.fps:.3f} i/s, {meta.codec}. Intervalle {a.debut:.2f}–{fin:.2f} s" + (f", zone {roi}" if roi else "") + ".")
L.append(f"{len(rows)} images décodées (PTS réels), une image = {frame_ms:.1f} ms, doublons {dup_ratio:.0%}.")
L.append(f"Coupes détectées : {', '.join(f'{c:.3f} s' for c in summary['coupes']) or 'aucune'}.")
L += ["", "| # | début (s) | durée (ms) | images | courbe la plus proche | RMSE | 2ᵉ | flux max (px/img) | cohésion | ΔL | pic L |", "|---|---|---|---|---|---|---|---|---|---|---|"]
for s in segments:
    aj = s["ajustement"]
    if aj:
        b, c2 = aj["candidats"][0], aj["candidats"][1]
        desc = lambda c: c["courbe"] + (f" {tuple(c['bezier'])}" if c["courbe"] == "bezier-ajustee" else f" k={c['stiffness']} c={c['damping']}" if c["courbe"] == "ressort" else "")
        cell, rm, sec = desc(b), f"{b['rmse']:.3f}", f"{desc(c2)} ({c2['rmse']:.3f})"
    else:
        cell, rm, sec = "—", "—", "—"
    L.append(f"| {s['n']} | {s['debut']:.3f} | {s['duree_ms']:.0f} ±{s['incertitude_ms']:.0f} | {s['images']} | {cell} | {rm} | {sec} | {s['flux_moy_max_px']} | {s['flux_cohesion_moy']} | {s['luminance_delta']:+} | {s['luminance_pic']:+} |")
L += ["", "Lecture : cohésion ≈ 1 → translation d'ensemble ; ≈ 0 → zoom, rotation ou changements locaux. Pic L > 0 → la lumière dépasse ses deux états de repos (surcroît/bloom). Progression non monotone → rebond ou changement en plusieurs temps.", "", "## Limites", ""]
L += [f"- {x}" for x in summary["limites"]]
L += ["", "Fichiers : `courbes.png`, `segment-NN.png`, `storyboard.jpg`, `images.csv`, `analyse.json`."]
(a.sortie / "rapport.md").write_text("\n".join(L) + "\n", encoding="utf-8")
print("\n".join(L[:4]))
print(f"{len(segments)} segments -> {a.sortie}")
