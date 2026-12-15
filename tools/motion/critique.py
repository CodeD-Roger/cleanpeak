#!/usr/bin/env python3
"""Audit visuel indépendant d'un enregistrement du Lab par Codex (lecture seule).

usage : critique.py <video_lab.mp4> <dossier_analyse_lab> <sortie> --spec docs/...md
        [--reference <storyboard_ref.jpg>] [--version v2] [--modele gpt-6.3-astra]

Prépare une planche dense de l'enregistrement (16 images régulières), y joint le storyboard
et les courbes issus d'analyse.py, le storyboard de la référence et la spécification, puis
appelle `codex exec --sandbox read-only` avec ces images. La réponse est contrainte par un
schéma JSON (notes /10 par critère, défauts classés avec correctif proposé) et enregistrée dans
<sortie>/critique.json + critique.md. Échec bruyant si Codex échoue ou répond hors schéma.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from commun import contact_sheet, read_frames, probe, write_json  # noqa: E402

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument("video", type=Path)
ap.add_argument("analyse", type=Path)
ap.add_argument("sortie", type=Path)
ap.add_argument("--spec", type=Path, required=True)
ap.add_argument("--reference", type=Path, default=None)
ap.add_argument("--version", default="?")
ap.add_argument("--modele", default="gpt-6.3-astra")
ap.add_argument("--effort", default="high")
a = ap.parse_args()
a.sortie.mkdir(parents=True, exist_ok=True)

meta = probe(a.video)
frames = list(read_frames(a.video, 0, meta.duration))
if len(frames) < 16:
    raise SystemExit("enregistrement trop court")
idx = np.linspace(0, len(frames) - 1, 16).astype(int)
sheet = contact_sheet([frames[i][1] for i in idx], [f"{frames[i][0]:.2f}s" for i in idx], cols=4, cell_w=480)
dense = a.sortie / "planche-dense.jpg"
cv2.imwrite(str(dense), sheet, [cv2.IMWRITE_JPEG_QUALITY, 90])
# image finale en pleine résolution : la finition se juge de près
last = a.sortie / "image-finale.png"
cv2.imwrite(str(last), frames[-1][1])
mid = a.sortie / "image-milieu.png"
cv2.imwrite(str(mid), frames[len(frames) // 2][1])

images = [dense, mid, last, a.analyse / "storyboard.jpg", a.analyse / "courbes.png"]
if a.reference:
    images.append(a.reference)
for p in images:
    if not p.is_file():
        raise SystemExit(f"image manquante : {p}")

CRITERES = ["rythme_et_timing", "courbes_et_physique", "lumiere_et_matiere", "profondeur_et_cadrage", "lisibilite_et_hierarchie", "choregraphie_et_sequence", "coherence_avec_les_donnees", "originalite", "finition_premium"]
schema = {
    "type": "object",
    "additionalProperties": False,
    "required": ["verdict", "notes", "defauts", "points_forts", "priorite_unique"],
    "properties": {
        "verdict": {"type": "string", "description": "2–4 phrases : niveau atteint par rapport à un logiciel commercial premium"},
        "notes": {"type": "object", "additionalProperties": False, "required": CRITERES, "properties": {c: {"type": "integer", "minimum": 0, "maximum": 10} for c in CRITERES}},
        "defauts": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["gravite", "ou_quand", "constat", "correctif"],
                "properties": {
                    "gravite": {"type": "string", "enum": ["bloquant", "majeur", "mineur"]},
                    "ou_quand": {"type": "string"},
                    "constat": {"type": "string"},
                    "correctif": {"type": "string", "description": "correctif concret et chiffré (valeurs, durées, courbes, couleurs)"},
                },
            },
        },
        "points_forts": {"type": "array", "items": {"type": "string"}},
        "priorite_unique": {"type": "string", "description": "la seule chose à corriger en premier"},
    },
}
schema_path = a.sortie / "schema.json"
write_json(schema_path, schema)

spec = a.spec.read_text(encoding="utf-8")
analyse_txt = (a.analyse / "rapport.md").read_text(encoding="utf-8")
prompt = f"""Tu es auditeur visuel et technique en motion design pour un logiciel de bureau premium (CleanPeak,
utilitaire de nettoyage Windows/macOS). Tu juges l'animation « {a.version} » enregistrée dans l'Animation Lab
(rendu exact à cadence fixe ; WebGL rendu logiciel, donc les couleurs sont fidèles, pas la vitesse).

Barre : un logiciel commercial premium. « Ça marche » ne suffit pas. Sois exigeant, précis et chiffré.
N'accorde pas de complaisance : un 7 doit être mérité. Ne propose pas de copier la référence : elle
sert d'étalon de qualité (rythme, lumière, finition), l'animation doit rester originale.

Images jointes, dans l'ordre :
1. planche dense : 16 images régulières de l'enregistrement (horodatées) ;
2. image du milieu de l'analyse, pleine résolution ;
3. image finale (état de repos après la fin), pleine résolution ;
4. storyboard automatique (images clés des segments de mouvement détectés) ;
5. courbes mesurées (énergie de mouvement, flux optique, luminance, hautes lumières, saturation) ;
{"6. storyboard de la référence commerciale (étalon de qualité, ne pas copier)." if a.reference else ""}

Spécification de l'animation :
<<<
{spec}
>>>

Mesures automatiques de l'enregistrement :
<<<
{analyse_txt}
>>>

Rends : un verdict, une note /10 par critère, la liste des défauts (bloquant/majeur/mineur, où/quand,
constat, correctif concret avec valeurs), les points forts, et LA priorité unique.
Réponds en français. N'exécute aucune commande : tout est dans ce message et les images."""
(a.sortie / "prompt.md").write_text(prompt, encoding="utf-8")

out = a.sortie / "critique.json"
cmd = ["codex", "exec", "--sandbox", "read-only", "--skip-git-repo-check", "-m", a.modele, "-c", f"model_reasoning_effort={a.effort}", "--output-schema", str(schema_path), "-o", str(out)]
for p in images:
    cmd += ["-i", str(p)]
cmd += ["--", prompt]
r = subprocess.run(cmd, capture_output=True, text=True, cwd=a.sortie, timeout=1800)
(a.sortie / "codex.log").write_text(r.stdout[-20000:] + "\n--- stderr ---\n" + r.stderr[-20000:], encoding="utf-8")
if r.returncode != 0 or not out.is_file():
    raise SystemExit(f"Codex a échoué (code {r.returncode}) : voir {a.sortie / 'codex.log'}")
try:
    c = json.loads(out.read_text(encoding="utf-8"))
except json.JSONDecodeError as e:
    raise SystemExit(f"réponse de Codex hors JSON ({e}) : {out}")

L = [f"# Audit Codex — {a.version}", "", f"Modèle demandé : `{a.modele}` (effort {a.effort}). Images : {', '.join(p.name for p in images)}.", "", c["verdict"], "", "| critère | note |", "|---|---|"]
L += [f"| {k} | {v}/10 |" for k, v in c["notes"].items()]
L += ["", f"Moyenne : **{sum(c['notes'].values()) / len(c['notes']):.1f}/10**", "", f"**Priorité unique** : {c['priorite_unique']}", "", "## Défauts", ""]
for d in c["defauts"]:
    L.append(f"- **{d['gravite']}** — {d['ou_quand']} : {d['constat']}\n  → {d['correctif']}")
L += ["", "## Points forts", ""] + [f"- {x}" for x in c["points_forts"]]
(a.sortie / "critique.md").write_text("\n".join(L) + "\n", encoding="utf-8")
print("\n".join(L))
