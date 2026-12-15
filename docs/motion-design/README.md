# Motion design de CleanPeak

Phase 2 (lancée le 2026-12-15) : un moteur d'animation et un **Animation Lab** pour atteindre une
qualité de mouvement de premier plan avec des animations **originales**, pilotées par le travail
réel du moteur Rust.

## Architecture

```text
Rust (crates/core) ── ScanProgress ~30/s (règle, fichiers vus, candidats, dossier courant)
        │  Tauri : au plus ~10/s vers l'interface      │  examples/trace_scan : trace réelle → JSON
        ▼                                               ▼
ScanFeed (src/motion-engine/feed.ts) — état discret (phase, règle) + valeurs continues
        │  ProgressFollower : ressort critique, jamais en avance ni en arrière, 100 % au seul « fini »
        │  RateMeter : débit réel (fichiers/s) pour doser l'intensité
        ▼
Ticker unique (requestAnimationFrame), suspendu fenêtre cachée/réduite, ralenti possible (Lab)
        ▼
Scènes : SVG / Canvas / WAAPI (FLIP, ressorts exportés en CSS linear())
        ▲
QualityGovernor : full → balanced → low selon le p95 des images ; « reduced » si l'OS le demande
```

| Module | Rôle |
|---|---|
| `easing.ts` | cubic-bezier, ressort analytique (sous/sur/critique), `springFromFeel(durée, rebond)`, export `linear()` |
| `clock.ts` | horloge unique, statistiques d'images (i/s, p95, images longues) |
| `quality.ts` | niveaux de qualité, détection initiale, rétrogradation automatique |
| `progress.ts` | suivi de progression honnête, débit |
| `scan-events.ts` | fraction d'analyse à partir des événements réels, rejeu de trace |
| `feed.ts` | flux partagé entre vues |
| `flip.ts`, `animate.ts` | réorganisations de mise en page, interpolations |
| `react.ts` | `useFrame`, `useTier`, `useFeed`, `useReducedMotion` |

## Animation Lab

`npm run dev`, puis `http://127.0.0.1:5173/lab.html` (tunnel SSH). Page de développement seulement :
elle n'est pas dans le build de l'application (`vite build` n'a que `index.html` en entrée).

- Source **trace réelle** (enregistrée par `cargo run -p cleanpeak-core --example trace_scan -- src/lab/traces/<nom>.json 30000`)
  rejouée avec ses horodatages, ralentie ×N (affiché) ; ou **réglage manuel**, étiqueté simulé.
- Réglages générés depuis le schéma de chaque scène, A/B côte à côte, copie JSON, mémorisation locale.
- Vitesse globale, pause, image par image, niveau de qualité forcé, mesures i/s / p95 / images longues.
- `?scene=<id>&autoplay=1` pour les captures automatisées.

## Règles

- Pilotage par des événements **réels** ; aucune progression inventée.
- Aucun code, asset, shader ni animation d'un tiers. Les références mesurées (vidéos publiques) vivent
  dans un dépôt **privé séparé** et ne sont jamais intégrées ici.
- Mouvement réduit respecté ; aucune animation en boucle une fois le résultat affiché.

Voir aussi : [audit des outils](outils-audit.md), [recommandations et directions artistiques](recommandations.md).
