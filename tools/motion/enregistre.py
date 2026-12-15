#!/usr/bin/env python3
"""Enregistre une scène de l'Animation Lab, image par image, en vidéo à cadence exacte.

usage : enregistre.py <url_lab> <sortie.mp4> --duree 4000 [--fps 60] [--taille 1400x900]
        [--zone .lab-stage] [--perf 6]

L'URL doit contenir `record=1` (ajouté sinon) : le Lab passe alors sur une horloge pilotée.
Pour chaque image : `__labRecord.step(1000/fps)` puis capture de la zone (sélecteur CSS) par
le protocole DevTools, envoyée à FFmpeg (H.264, CRF 12). Résultat indépendant de la vitesse de
la machine : c'est le rendu tel qu'il serait à 60 i/s parfaites.

`--perf N` : mesure en plus N secondes en temps RÉEL (sans `record=1`) : i/s, p95, images
longues, temps CPU du rendu (Performance.getMetrics). Sur ce VPS le WebGL est rendu par le CPU
(SwiftShader) : ces chiffres sont un plancher pessimiste, PAS une mesure GPU.

Échec bruyant si la page lève une exception ou écrit une erreur dans la console.
"""

from __future__ import annotations

import argparse
import base64
import glob
import hashlib
import json
import os
import subprocess
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

import websocket

sys.path.insert(0, str(Path(__file__).resolve().parent))
from commun import ffmpeg_exe, write_json  # noqa: E402

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument("url")
ap.add_argument("sortie", type=Path)
ap.add_argument("--duree", type=float, required=True, help="durée filmée en ms (temps de l'animation)")
ap.add_argument("--fps", type=float, default=60)
ap.add_argument("--taille", default="1400x900")
ap.add_argument("--zone", default=".lab-stage", help="sélecteur CSS de la zone filmée ; vide = page entière")
ap.add_argument("--attente", type=float, default=1.5, help="secondes réelles laissées au chargement")
ap.add_argument("--perf", type=float, default=0, help="secondes de mesure en temps réel (0 = aucune)")
ap.add_argument("--port", type=int, default=9334)
a = ap.parse_args()
W, H = (int(v) for v in a.taille.split("x"))


def with_param(url: str, **kv) -> str:
    u = urllib.parse.urlsplit(url)
    q = dict(urllib.parse.parse_qsl(u.query))
    q.update({k: str(v) for k, v in kv.items()})
    return urllib.parse.urlunsplit(u._replace(query=urllib.parse.urlencode(q)))


def drop_param(url: str, key: str) -> str:
    u = urllib.parse.urlsplit(url)
    q = [(k, v) for k, v in urllib.parse.parse_qsl(u.query) if k != key]
    return urllib.parse.urlunsplit(u._replace(query=urllib.parse.urlencode(q)))


class Browser:
    def __init__(self, port: int):
        shells = glob.glob(os.path.expanduser("~/.cache/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell"))
        if not shells:
            raise SystemExit("chrome-headless-shell introuvable (~/.cache/ms-playwright)")
        self.proc = subprocess.Popen(
            [shells[0], "--no-sandbox", f"--remote-debugging-port={port}", f"--window-size={W},{H}", "--hide-scrollbars",
             "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "about:blank"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        tabs = None
        for _ in range(100):
            try:
                tabs = json.load(urllib.request.urlopen(f"http://127.0.0.1:{port}/json"))
                break
            except OSError:
                time.sleep(0.1)
        if tabs is None:
            self.close()
            raise SystemExit("le navigateur sans interface ne répond pas")
        self.ws = websocket.create_connection([t for t in tabs if t["type"] == "page"][0]["webSocketDebuggerUrl"], timeout=120)
        self.n = 0
        self.errors: list[str] = []

    def _event(self, m: dict):
        meth = m.get("method")
        if meth == "Runtime.exceptionThrown":
            d = m["params"]["exceptionDetails"]
            self.errors.append("exception : " + (d.get("exception", {}).get("description") or d.get("text", "?")))
        elif meth == "Runtime.consoleAPICalled" and m["params"]["type"] in ("error", "assert"):
            self.errors.append("console : " + " ".join(str(x.get("value", x.get("description", ""))) for x in m["params"]["args"]))

    def call(self, method: str, **params):
        self.n += 1
        self.ws.send(json.dumps({"id": self.n, "method": method, "params": params}))
        while True:
            m = json.loads(self.ws.recv())
            if m.get("id") == self.n:
                if "error" in m:
                    raise RuntimeError(f"{method} : {m['error']}")
                return m.get("result", {})
            self._event(m)

    def eval(self, expr: str):
        r = self.call("Runtime.evaluate", expression=expr, returnByValue=True, awaitPromise=True)
        if "exceptionDetails" in r:
            raise RuntimeError(f"évaluation « {expr[:60]} » : {r['exceptionDetails'].get('exception', {}).get('description', r['exceptionDetails'])}")
        return r.get("result", {}).get("value")

    def open(self, url: str):
        self.call("Runtime.enable")
        self.call("Performance.enable")
        self.call("Emulation.setDeviceMetricsOverride", width=W, height=H, deviceScaleFactor=1, mobile=False)
        self.call("Page.navigate", url=url)
        time.sleep(a.attente)

    def close(self):
        self.proc.terminate()
        try:
            self.proc.wait(5)
        except subprocess.TimeoutExpired:
            self.proc.kill()


def clip_of(b: Browser) -> dict | None:
    if not a.zone:
        return None
    r = b.eval(f"(() => {{ const e = document.querySelector({json.dumps(a.zone)}); if (!e) return null; const r = e.getBoundingClientRect(); return {{x: r.x, y: r.y, w: r.width, h: r.height}}; }})()")
    if not r:
        raise SystemExit(f"zone « {a.zone} » absente de la page")
    # dimensions paires (H.264 4:2:0)
    return {"x": round(r["x"]), "y": round(r["y"]), "width": int(r["w"]) // 2 * 2, "height": int(r["h"]) // 2 * 2, "scale": 1}


a.sortie.parent.mkdir(parents=True, exist_ok=True)
info: dict = {"url": a.url, "fps": a.fps, "duree_ms": a.duree, "taille": [W, H], "zone": a.zone}

# ---------- Enregistrement image par image ----------
b = Browser(a.port)
try:
    b.open(with_param(a.url, record=1))
    if not b.eval("typeof window.__labRecord === 'object'"):
        raise SystemExit("__labRecord absent : la page n'est pas le Lab en mode record=1")
    clip = clip_of(b)
    n = int(round(a.duree * a.fps / 1000))
    ff = subprocess.Popen(
        [ffmpeg_exe(), "-hide_banner", "-loglevel", "error", "-y", "-f", "image2pipe", "-framerate", str(a.fps), "-i", "-",
         "-c:v", "libx264", "-preset", "slow", "-crf", "12", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(a.sortie)],
        stdin=subprocess.PIPE,
    )
    t0 = time.time()
    dt = 1000 / a.fps
    per_frame = []
    for i in range(n):
        st = b.eval(f"window.__labRecord.step({dt})")
        shot = b.call("Page.captureScreenshot", format="png", **({"clip": clip} if clip else {}))
        png = base64.b64decode(shot["data"])
        ff.stdin.write(png)
        st = st if isinstance(st, dict) else {"frame": st}
        st["t_ms"] = round((i + 1) * dt, 2)
        st["md5"] = hashlib.md5(png).hexdigest()[:12]
        per_frame.append(st)
        if i % 60 == 0:
            print(f"\rimage {i}/{n}", end="", flush=True)
    ff.stdin.close()
    if ff.wait() != 0:
        raise SystemExit("FFmpeg a échoué")
    print(f"\r{n} images en {time.time() - t0:.0f} s réelles -> {a.sortie}")
    info["images"] = n
    info["zone_px"] = clip
    with open(a.sortie.with_suffix(".images.jsonl"), "w", encoding="utf-8") as f:
        for st in per_frame:
            f.write(json.dumps(st, ensure_ascii=False) + "\n")
    # Invariants vérifiables sur l'instrumentation (si la scène expose __sceneProbe)
    checks = {}
    probes = [st["probe"] for st in per_frame if st.get("probe")]
    if probes and "shown" in probes[0]:
        ahead = max(p["shown"] - p["real"] for p in probes)
        checks["front_avance_max"] = round(ahead, 6)
        checks["front_jamais_en_avance"] = ahead <= 1e-6
    tail = per_frame[-int(a.fps * 0.5):]
    checks["immobile_derniere_demi_seconde"] = len({st["md5"] for st in tail}) == 1
    checks["abonnes_actifs_fin"] = per_frame[-1].get("active")
    checks["horloge_arretee_fin"] = per_frame[-1].get("running") is False
    info["verifications"] = checks
    print("vérifications :", json.dumps(checks, ensure_ascii=False))
    if b.errors:
        info["erreurs"] = b.errors
finally:
    b.close()

# ---------- Mesure en temps réel (facultative) ----------
if a.perf > 0:
    b = Browser(a.port)
    try:
        b.open(drop_param(a.url, "record"))
        m0 = {x["name"]: x["value"] for x in b.call("Performance.getMetrics")["metrics"]}
        samples = []
        t_end = time.time() + a.perf
        while time.time() < t_end:
            time.sleep(0.5)
            s = b.eval("(window.__labStats && window.__labStats()) || null")
            if s:
                samples.append(s)
        m1 = {x["name"]: x["value"] for x in b.call("Performance.getMetrics")["metrics"]}
        cpu = lambda k: round(m1.get(k, 0) - m0.get(k, 0), 3)
        info["perf_temps_reel"] = {
            "avertissement": "rendu logiciel (SwiftShader, 4 vCPU, aucun GPU) : plancher pessimiste, pas une mesure GPU",
            "secondes": a.perf,
            "echantillons": samples,
            "cpu_s": {"tache": cpu("TaskDuration"), "script": cpu("ScriptDuration"), "mise_en_page": cpu("LayoutDuration"), "styles": cpu("RecalcStyleDuration")},
            "tas_js_mo": round(m1.get("JSHeapUsedSize", 0) / 1048576, 1),
        }
        if b.errors:
            info.setdefault("erreurs", []).extend(b.errors)
    finally:
        b.close()

write_json(a.sortie.with_suffix(".json"), info)
if info.get("erreurs"):
    print("\n".join(info["erreurs"]), file=sys.stderr)
    raise SystemExit("la page a produit des erreurs (voir le .json)")
