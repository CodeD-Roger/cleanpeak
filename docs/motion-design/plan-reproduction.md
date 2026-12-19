# Plan de reproduction — CleanMyMac → CleanPeak

> Objectif exercice 1 : reproduire CleanMyMac au pixel près, interaction par interaction,
> animation par animation, pour avoir une référence de qualité « logiciel commercial premium ».
> Exercice 2 : repartir de cette base pour créer l'identité propre CleanPeak.
>
> Chaque tâche = un agent Opus 5.5 dédié. Résultats dans `docs/motion-design/` ou
> `~/atelier/projet-nettoyeur/`. Aucune tâche ne touche `main` sans validation de CodeD-Roger.

---

## Exercice 1 — Reproduction fidèle

### Tâche 1 — Extraction du bundle (EN COURS, agent Opus 5.5)
**But :** collecter toute la matière brute depuis le binaire et le bundle.
**Livrables :** `exports/frameworks.txt`, `exports/plists.txt`, `exports/strings-categorized.txt`,
`exports/symbols.txt`, `exports/architecture-summary.md`
**Localisation :** `~/atelier/projet-nettoyeur/cmm-analysis/exports/`

---

### Tâche 2 — Extraction des assets visuels (Assets.car)
**But :** extraire toutes les images, couleurs, icônes exactes depuis `Resources/Assets.car`.
**Périmètre :**
- Outil : `asset-catalog-tinkerer` ou script Python avec `acextract` / `assetutil`
- Extraire toutes les images PNG/PDF par résolution (1x, 2x, 3x)
- Extraire le color set complet (toutes les couleurs nommées en light + dark)
- Extraire les symboles SF custom s'il y en a
- Produire un catalogue HTML visuel : `exports/assets-catalog.html`
**Livrables :** `exports/assets/` (toutes les images), `exports/colors.json` (toutes les couleurs hex),
`exports/assets-catalog.html`

---

### Tâche 3 — Mesures UI complètes (toutes les vues)
**But :** compléter `docs/motion-design/ui-specs.md` avec toutes les vues, pas seulement SmartScan.
**Périmètre :**
- Lire tous les NIBs/XIBs du bundle (compiler avec `ibtool --flatten` si besoin)
- Pour chaque vue : dimensions exactes, marges, padding, tailles de texte, couleurs de fond
- Vues prioritaires : SmartScan (3 états), chaque module (intro + résultat), Settings, About
- Vérifier `docs/motion-design/ui-specs.md` existant et le compléter
**Livrables :** `docs/motion-design/ui-specs-complet.md`

---

### Tâche 4 — Audit animations existantes vs specs réelles
**But :** comparer ce qu'on a dans `src/legacy/` et `src/smart-scan/` contre les timings réels du binaire.
**Périmètre :**
- Relire `docs/motion-design/timing-analysis.md` (preuves ARM64 déjà extraites)
- Relire `src/legacy/SmartScan.tsx`, `src/smart-scan/`
- Lister chaque animation implémentée : timing actuel vs timing réel
- Lister les animations manquantes
**Livrables :** `docs/motion-design/audit-animations.md` (tableau : animation | impl. actuelle | spec CMM | écart | priorité)

---

### Tâche 5 — Corrections pixel-perfect SmartScan
**But :** corriger `src/legacy/SmartScan.tsx` et `src/smart-scan/` pour coller exactement aux specs.
**Périmètre :**
- Appliquer les corrections listées en tâche 4
- État Intro : dimensions exactes du bouton, typographie, espacements
- État Progress : cercle 280×280 px, strokeEnd 0.389 s EaseInEaseOut, spinner 20 s
- État Results : entrées spring CASpringAnimation 0.5 s damping=16
- Captures comparatives avant/après
**Livrables :** commits sur branche `reproduction-fidelite`, captures dans `~/atelier/`

---

### Tâche 6 — Corrections pixel-perfect Sidebar + Navigation
**But :** sidebar 185 px exactement, transitions entre modules 490 ms, groupes Protection/Speed/Files.
**Périmètre :**
- `src/app/Sidebar.tsx` et `src/app/shell.css`
- Vérifier chaque entrée de menu : icône, label, couleur active, état disabled
- Transition de sélection : fondu + highlight en 490 ms (mesuré phase 2)
- Responsive : vérifier à 1024/1280/1536/2560 px
**Livrables :** commits sur branche `reproduction-fidelite`

---

### Tâche 7 — Corrections pixel-perfect 15 modules secondaires
**But :** chacun des 15 modules doit correspondre exactement à l'original.
**Périmètre :**
- Modules réels (Cleanup, Storage, Monitor, Apps, Startup, Security, Recovery, Settings)
- Modules 3D aperçu (Pièces jointes, Corbeilles, Menaces, Confidentialité, Maintenance, Optimisation)
- Pour chacun : layout, couleur d'accent, icône, textes, chorégraphie bouton
**Livrables :** commits sur branche `reproduction-fidelite`

---

### Tâche 8 — Validation comparative automatisée
**But :** captures côte à côte CleanPeak vs vidéos de référence pour mesurer l'écart.
**Périmètre :**
- Script `compare.sh` dans `~/git/ardoise-motion-references/mesure/` déjà existant
- Générer captures à timestamps clés pour chaque état de chaque vue
- Calculer diff pixel (SSIM ou delta moyen) sur les zones importantes
- Score global / 10 par vue
**Livrables :** `docs/motion-design/rapport-fidelite.md` (scores, screenshots diff)

---

## Exercice 2 — Réinvention CleanPeak (après exercice 1 validé)

> Ne pas commencer avant que CodeD-Roger ait validé l'exercice 1.

| Sous-tâche | Description |
|---|---|
| 2.1 Identité visuelle | Nouveau système de couleurs, typographie, icônes originales (SVG custom) |
| 2.2 Remplacement assets | Retirer les 15 icônes extraites de CMM (`src/legacy/icons/`), créer les nôtres |
| 2.3 SmartScan 3D | Remplacer la vue 2D par la scène `cleanpeak-slate-scan` (ardoise, à valider concept) |
| 2.4 Modules 3D | Intégrer définitivement `src/modules-3d/` comme expérience principale |
| 2.5 Animation Lab | Polir les 6 scènes 3D jusqu'au score Codex ≥ 8/10 |
| 2.6 Nouvelles animations | Chorégraphie propre CleanPeak (pas un clone CMM) |
| 2.7 Branding | Logo, nom, page web, App Store assets |
| 2.8 Validation finale | Tests perf Windows, audit accessibilité, smoke test CI |

---

## Ordre de priorité immédiat

1. ✅ **Tâche 1** — En cours (agent Opus 5.5)
2. ⬜ **Tâche 2** — Lancer après réception des résultats tâche 1
3. ⬜ **Tâche 4** — Lancer en parallèle de tâche 2 (lit ce qu'on a déjà)
4. ⬜ **Tâches 3, 5, 6, 7** — En séquence selon les résultats
5. ⬜ **Tâche 8** — Validation finale exercice 1
