"""Régénère src/smart-scan/gl/geometry.json (maillages de la dalle : parts 2 et 3) depuis pack.py.

Développement seulement : numpy, Pillow et DejaVuSans.ttf requis par pack.py.
Usage : python tools/smart-scan/generate.py   (les shaders vivent dans src/smart-scan/gl/)
"""
from pathlib import Path
import base64, json, sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pack import objs  # noqa: E402

out = Path(__file__).resolve().parents[2] / "src/smart-scan/gl/geometry.json"
geometry = [[u, *[base64.b64encode(a.tobytes()).decode() for a in b]] for u, *b in objs if u["part"] in (2, 3)]
out.write_text(json.dumps(geometry, separators=(",", ":")), encoding="utf-8")
print(f"{len(geometry)} objets -> {out}")
