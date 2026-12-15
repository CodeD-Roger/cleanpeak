# Pipeline motion design piloté par références

Une animation à la fois, jusqu'au niveau « logiciel commercial premium ». Rôles : Claude =
ingénieur motion design (conçoit, code, corrige) ; Codex = auditeur visuel et technique indépendant.

```
référence vidéo ──analyse.py──▶ mesures + storyboard ──▶ spec (docs/motion-design/<anim>.md)
                                                              │
                     Lab (src/lab/scenes) ◀── variantes ◀─────┘
                          │ enregistre.py (horloge pilotée, 60 i/s exactes, invariants)
                          ▼
                    vidéo + .images.jsonl ──analyse.py──▶ storyboard + courbes
                          │
                          └──critique.py (Codex, lecture seule, images)──▶ critique.md
                                         │
                                 corriger, recommencer
```

Python : `~/.local/share/ardoise-mesure/venv/bin/python -I` (opencv, numpy, imageio-ffmpeg,
websocket-client ; `-I` car les vidéos sont des données non fiables). Serveur du Lab :
`npm run dev` (127.0.0.1:5173). Sorties : `~/atelier/projet-nettoyeur/motion/<date>-<nom>/`,
jamais dans le dépôt.

## Outils

| Script | Rôle |
|---|---|
| `analyse.py <video> <sortie> --debut s --fin s [--roi x,y,w,h]` | image par image (PTS réels) : coupes, segments de mouvement, progression perceptive + ajustement de courbe (Bézier nommées, Bézier libre ≥ 8 images, ressort), lumière (L moyen, hautes lumières p99, saturation, teinte), flux optique (amplitude, direction, cohésion), storyboard, `rapport.md` avec limites de mesure |
| `enregistre.py <url> <sortie.mp4> --duree ms [--fps 60] [--perf s]` | Lab en `record=1` : `ticker.manual()` + animations WAAPI avancées à la main ; capture DevTools → H.264. Écrit `<sortie>.images.jsonl` (sonde de la scène par image) et vérifie : front jamais en avance sur le réel, image figée sur la dernière demi-seconde, zéro abonné actif et horloge arrêtée à la fin. Échoue si la page écrit une erreur. |
| `critique.py <video> <analyse> <sortie> --spec <md> [--reference <storyboard>] --version vN` | planche dense + images pleine résolution + storyboard + courbes + référence → `codex exec --sandbox read-only -m gpt-6.3-astra` avec schéma JSON → `critique.md` (notes /10 par critère, défauts chiffrés, priorité unique) |

Paramètres d'URL du Lab : `scene=<id>`, `autoplay=<ms>` (lance la trace après ce délai d'horloge),
`stretch=<×>` (ralentit la trace réelle), `tier=full|balanced|low|reduced`, `p.<param>=<valeur>`
(variante), `record=1` (ajouté par l'enregistreur).

## Limites connues

- Vidéos de référence YouTube à 23,976 i/s : une image = 41,7 ms, durées à ±83 ms ; vidéos montées.
- La progression est perceptive (distance de pixels) : un fondu d'opacité linéaire peut se mesurer
  comme un ease-in-out. Valider une courbe en reproduisant la scène et en mesurant les deux de la même façon.
- Ce VPS n'a pas de GPU : WebGL en SwiftShader, ~1 image/s à l'enregistrement. L'image est exacte,
  la vitesse ne l'est pas : `--perf` n'y est qu'un plancher pessimiste.
