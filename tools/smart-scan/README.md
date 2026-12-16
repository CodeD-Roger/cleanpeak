# Smart Scan : génération des maillages

Source des maillages de la dalle du portable (Smart Scan, maquette CleanPeak-UI-01 / scène V4).
`pack.py` construit les objets, `generate.py` écrit `src/smart-scan/gl/geometry.json`
(parts 2 = fond de la dalle, 3 = quinze applications en volume). Les shaders sont dans
`src/smart-scan/gl/relief.vert` et `matiere.frag`. Ne pas régénérer sans raison : le JSON commité
est la référence validée.
