# Outils communs du pipeline motion : lecture vidéo image par image (horodatages réels),
# FFmpeg, courbes d'interpolation candidates et ajustement.
# Lancer les scripts avec `python -I` (les vidéos sont des données non fiables) depuis le venv
# ~/.local/share/ardoise-mesure/venv (opencv, numpy, imageio-ffmpeg, websocket-client).

from __future__ import annotations

import json
import math
import re
import subprocess
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np


def ffmpeg_exe() -> str:
    import imageio_ffmpeg

    return imageio_ffmpeg.get_ffmpeg_exe()


@dataclass
class Meta:
    path: str
    width: int
    height: int
    fps: float
    frames: int
    duration: float
    codec: str


def probe(path: Path) -> Meta:
    """Métadonnées par FFmpeg (pas de ffprobe sur la machine) recoupées avec OpenCV."""
    r = subprocess.run([ffmpeg_exe(), "-hide_banner", "-i", str(path)], capture_output=True, text=True)
    txt = r.stderr
    m = re.search(r"Video: (\w+).*?, (\d{2,5})x(\d{2,5}).*?, ([\d.]+) (?:fps|tbr)", txt)
    if not m:
        raise SystemExit(f"Flux vidéo illisible dans {path} :\n{txt[-800:]}")
    d = re.search(r"Duration: (\d+):(\d+):([\d.]+)", txt)
    cap = cv2.VideoCapture(str(path))
    if not cap.isOpened():
        raise SystemExit(f"OpenCV ne peut pas ouvrir {path}")
    n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    fps_cv = cap.get(cv2.CAP_PROP_FPS)
    cap.release()
    dur = int(d[1]) * 3600 + int(d[2]) * 60 + float(d[3]) if d else n / fps_cv
    return Meta(str(path), int(m[2]), int(m[3]), fps_cv or float(m[4]), n, dur, m[1])


def read_frames(path: Path, start: float, end: float, roi: tuple[int, int, int, int] | None = None):
    """Rend (t_secondes, image BGR) pour chaque image décodée entre start et end, avec le PTS
    réel fourni par le décodeur (et non une grille supposée)."""
    cap = cv2.VideoCapture(str(path))
    cap.set(cv2.CAP_PROP_POS_MSEC, max(0.0, start - 0.5) * 1000)
    while True:
        ok, img = cap.read()
        if not ok:
            break
        t = cap.get(cv2.CAP_PROP_POS_MSEC) / 1000
        if t < start - 1e-6:
            continue
        if t > end + 1e-6:
            break
        if roi:
            x, y, w, h = roi
            img = img[y : y + h, x : x + w]
        yield t, img
    cap.release()


# ---------- Courbes candidates ----------


def cubic_bezier(x1: float, y1: float, x2: float, y2: float):
    """Fonction t∈[0,1] → progression, identique à la cubic-bezier CSS."""

    def bx(s):
        return 3 * (1 - s) ** 2 * s * x1 + 3 * (1 - s) * s * s * x2 + s**3

    def by(s):
        return 3 * (1 - s) ** 2 * s * y1 + 3 * (1 - s) * s * s * y2 + s**3

    def f(x):
        x = np.clip(np.asarray(x, dtype=float), 0, 1)
        lo, hi = np.zeros_like(x), np.ones_like(x)
        for _ in range(40):
            mid = (lo + hi) / 2
            m = bx(mid) < x
            lo, hi = np.where(m, mid, lo), np.where(m, hi, mid)
        return by((lo + hi) / 2)

    return f


def spring(stiffness: float, damping: float, mass: float = 1.0):
    """Ressort (x0=0 → 1, v0=0), t en secondes. Mêmes paramètres que CASpringAnimation / le
    moteur CleanPeak (springToCss)."""
    w0 = math.sqrt(stiffness / mass)
    z = damping / (2 * math.sqrt(stiffness * mass))

    def f(t):
        t = np.asarray(t, dtype=float)
        if z < 1:
            wd = w0 * math.sqrt(1 - z * z)
            return 1 - np.exp(-z * w0 * t) * (np.cos(wd * t) + (z * w0 / wd) * np.sin(wd * t))
        if z == 1:
            return 1 - np.exp(-w0 * t) * (1 + w0 * t)
        r1 = -w0 * (z - math.sqrt(z * z - 1))
        r2 = -w0 * (z + math.sqrt(z * z - 1))
        return 1 - (r2 * np.exp(r1 * t) - r1 * np.exp(r2 * t)) / (r2 - r1)

    return f


NAMED = {
    "linear": (0, 0, 1, 1),
    "ease": (0.25, 0.1, 0.25, 1),
    "ease-in": (0.42, 0, 1, 1),
    "ease-out": (0, 0, 0.58, 1),
    "ease-in-out": (0.42, 0, 0.58, 1),
    "ca-default": (0.25, 0.1, 0.25, 1),
    "out-quart": (0.25, 1, 0.5, 1),
    "out-expo": (0.16, 1, 0.3, 1),
    "in-out-cubic": (0.65, 0, 0.35, 1),
}


def fit_curve(t: np.ndarray, p: np.ndarray, libre: bool = True) -> dict:
    """Ajuste les courbes nommées, une Bézier libre (grille grossière puis fine) et un ressort.
    t normalisé [0,1] pour les Bézier ; le ressort est ajusté sur la durée réelle (t en s)."""
    out: dict = {"candidats": []}
    tn = (t - t[0]) / max(1e-9, t[-1] - t[0])

    def rmse(q):
        return float(np.sqrt(np.mean((q - p) ** 2)))

    for name, b in NAMED.items():
        out["candidats"].append({"courbe": name, "bezier": b, "rmse": rmse(cubic_bezier(*b)(tn))})
    if not libre:
        out["remarque"] = "moins de 8 images : Bézier libre et ressort non ajustés (4 paramètres sur-ajusteraient)"
        out["candidats"].sort(key=lambda c: c["rmse"])
        out["meilleur"] = out["candidats"][0]
        return out
    best = (9.0, None)
    grid = np.linspace(0, 1, 6)
    for x1 in grid:
        for y1 in np.linspace(-0.2, 1.4, 9):
            for x2 in grid:
                for y2 in np.linspace(-0.2, 1.4, 9):
                    e = rmse(cubic_bezier(x1, y1, x2, y2)(tn))
                    if e < best[0]:
                        best = (e, (x1, y1, x2, y2))
    # affinage local
    e0, b0 = best
    step = 0.1
    for _ in range(4):
        improved = True
        while improved:
            improved = False
            for i in range(4):
                for d in (-step, step):
                    b = list(b0)
                    b[i] += d
                    if i in (0, 2) and not 0 <= b[i] <= 1:
                        continue
                    e = rmse(cubic_bezier(*b)(tn))
                    if e < e0:
                        e0, b0, improved = e, tuple(b), True
        step /= 2
    out["candidats"].append({"courbe": "bezier-ajustee", "bezier": [round(float(v), 3) for v in b0], "rmse": e0})
    ts = t - t[0]
    bs = (9.0, None)
    for k in (60, 100, 150, 200, 256, 300, 400, 600, 900):
        for c in np.linspace(4, 60, 29):
            e = rmse(spring(k, c)(ts))
            if e < bs[0]:
                bs = (e, (k, round(float(c), 1)))
    out["candidats"].append({"courbe": "ressort", "stiffness": bs[1][0], "damping": bs[1][1], "rmse": bs[0]})
    out["candidats"].sort(key=lambda c: c["rmse"])
    out["meilleur"] = out["candidats"][0]
    return out


def write_json(path: Path, obj) -> None:
    path.write_text(json.dumps(obj, indent=2, ensure_ascii=False), encoding="utf-8")


def contact_sheet(images: list[np.ndarray], labels: list[str], cols: int, cell_w: int = 360) -> np.ndarray:
    """Planche horodatée : vignettes de même largeur, légende sous chaque image."""
    if not images:
        raise ValueError("planche vide")
    h0, w0 = images[0].shape[:2]
    ch = int(cell_w * h0 / w0)
    rows = math.ceil(len(images) / cols)
    pad = 26
    sheet = np.full((rows * (ch + pad), cols * cell_w, 3), 18, np.uint8)
    for i, (img, lab) in enumerate(zip(images, labels)):
        r, c = divmod(i, cols)
        y, x = r * (ch + pad), c * cell_w
        sheet[y : y + ch, x : x + cell_w] = cv2.resize(img, (cell_w, ch), interpolation=cv2.INTER_AREA)
        cv2.putText(sheet, lab, (x + 6, y + ch + 18), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (230, 230, 230), 1, cv2.LINE_AA)
    return sheet


def plot(series: list[tuple[str, np.ndarray, np.ndarray, tuple[int, int, int]]], title: str, w=1200, h=360, marks: list[float] | None = None) -> np.ndarray:
    """Graphique minimal sans matplotlib : plusieurs séries normalisées chacune à leur propre
    échelle (la légende donne min–max)."""
    img = np.full((h, w, 3), 20, np.uint8)
    L, R, T, B = 60, 20, 30, 40
    xs = np.concatenate([s[1] for s in series])
    x0, x1 = float(xs.min()), float(xs.max())
    if x1 <= x0:
        x1 = x0 + 1
    X = lambda v: int(L + (v - x0) / (x1 - x0) * (w - L - R))
    cv2.putText(img, title, (L, 20), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (235, 235, 235), 1, cv2.LINE_AA)
    for k in range(6):
        v = x0 + (x1 - x0) * k / 5
        cv2.line(img, (X(v), T), (X(v), h - B), (45, 45, 45), 1)
        cv2.putText(img, f"{v:.2f}s", (X(v) - 20, h - B + 18), cv2.FONT_HERSHEY_SIMPLEX, 0.4, (160, 160, 160), 1, cv2.LINE_AA)
    for m in marks or []:
        cv2.line(img, (X(m), T), (X(m), h - B), (60, 60, 160), 1)
    for i, (name, x, y, col) in enumerate(series):
        lo, hi = float(np.min(y)), float(np.max(y))
        Y = lambda v: int(h - B - (v - lo) / max(1e-9, hi - lo) * (h - T - B))
        pts = np.array([[X(a), Y(b)] for a, b in zip(x, y)], np.int32)
        cv2.polylines(img, [pts], False, col, 2, cv2.LINE_AA)
        cv2.putText(img, f"{name} [{lo:.3g}..{hi:.3g}]", (L + 10 + i * 280, h - 8), cv2.FONT_HERSHEY_SIMPLEX, 0.42, col, 1, cv2.LINE_AA)
    return img
