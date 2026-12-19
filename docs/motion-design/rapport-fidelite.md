# Rapport de fidélité — CleanPeak face à CleanMyMac X 4.15.15

> Validation finale de l'exercice 1 (Phase 6 — reproduction fidèle CMM X). Produit le 2026-12-16
> à partir de `reproduction-fidelite@9ebbc61`, après les corrections P0 (`d9a4170`) et les
> commits sidebar/modules pixel-perfect (`fd017a8` → `9ebbc61`). Lecture seule : le code n'a
> pas été modifié pour la mesure.
>
> **Ce rapport ne refait pas l'audit `audit-animations.md` (déjà exhaustif, pré-corrections)** ;
> il le prolonge en mesurant l'état livré et le score. Il ne touche pas non plus aux specs
> (`ui-specs.md`, `ui-specs-complet.md`, `timing-analysis.md`) ni au plan.

## Résumé exécutif

**Note globale : 7,6 / 10.** La charpente « fidèle CMM X » (barre latérale 185 px à 15 modules
groupés, transition de vue 490 ms EaseInEaseOut, arc de progression 389 ms EaseInEaseOut, ressort
d'entrée des items 0,5 s damping 16, rotation lente 20 s linéaire) est **en place et mesurée
conforme au binaire ARM64**. En revanche la zone principale de l'accueil, du Smart Scan et des
modules reste celle de **CleanPeak-UI-01** (laptop + bouton menthe « Analyser », scènes 3D) et
des **pages ChatGPT** pour les six aperçus en volume : il s'agit d'une divergence **assumée**
(`CLAUDE.md` §Phase 4 et §Phase 5). Les corrections pixel-perfect de la sidebar et des 15 modules
sont sur `reproduction-fidelite`, tests verts (60/60), typecheck vert. L'exercice 1 est **prêt à
passer en exercice 2**, sous réserve de deux correctifs responsive décrits §Reliquats.

## Méthodologie

Outils, tous locaux et déjà présents sur la machine :

| Outil | Rôle |
|---|---|
| Serveur Vite (port 5176, PID écrit dans scratchpad/tache8/vite.pid) | Fait tourner CleanPeak hors Tauri. Lancé avec `--bypass-lock` car une autre instance tournait déjà sur 5173 ; arrêté en fin de session. |
| `tools/motion/` (du projet) | Pipeline analyse/enregistrement/critique de Phase 3. Référencé mais non utilisé ici (scope : état statique multi-vues, pas une animation unique) |
| `~/git/ardoise-motion-references/mesure/compare.sh` | Ciblé pour le changement de module ; hors scope de l'exercice 1 final |
| `probe.py` / `probe2.py` / `probe_scan.py` / `probe_settings.py` (scratchpad) | Chromium headless (SwiftShader) + CDP, capture PNG à taille donnée + injection JS pour mesurer dimensions et valeurs CSS calculées |
| `~/.local/share/ardoise-mesure/venv/bin/python -I` | Interpréteur isolé, OpenCV disponible mais non employé (pas de vidéo CMM X à aligner) |

Références de comparaison :

- **Spec statique** : `docs/motion-design/ui-specs.md` (NIBs CMM X, dimensions pixel),
  `timing-analysis.md` (constantes du binaire ARM64, ±1 ms), `ui-specs-complet.md` (prolongement
  Tâche 3), `audit-animations.md` (relevé pré-correction).
- **Captures CleanPeak** : scratchpad `/tmp/claude-1000/s/441287372957/scratchpad/tache8/captures/`
  (`home-*`, `nav0`…`nav13`, `scan-*`, `footer-*`), prises à 1536×1024 (maquette), 1280×800
  (Tauri par défaut) et 980×640 (plancher responsive) ; un passage en mouvement réduit et un en
  mode sombre forcé.
- **Vidéos de référence CMM** : `~/atelier/projet-nettoyeur/videos/` contient **4 fichiers**
  (`FzrNLCMqCaY.mp4`, `Vlm4Fipjowo.mp4`, `kOb211VkBIA.mp4`, `z2jrDaV1bWA.mp4`). Le dossier
  `~/atelier/projet-nettoyeur/references-video-2026-12-15/videos-locales/` est **vide** (17
  scénarios planifiés, aucun téléchargé). **Aucune mesure quantitative SSIM/delta n'a donc pu
  être produite contre CMM X lui-même.** La validation reste statique (code ↔ spec) et
  qualitative (capture CleanPeak lue à la lumière des NIBs décrits).

Limitations machine :

- Pas de GPU : WebGL en SwiftShader (≈ 1 i/s à l'enregistrement). Les timings mesurés dans ce
  rapport sont ceux des **constantes CSS/JS** du code, pas des mesures de performance. Le
  conformisme d'une courbe est vérifié par relecture de la déclaration (`transition:`, `easing`),
  pas par un chronomètre.
- Pas d'accès à un Mac tournant CMM X 4.15.15 : impossibilité d'aligner frame à frame une
  capture CleanPeak sur une capture CMM. Les écarts listés plus bas sont donc des **écarts par
  rapport à la spec extraite statiquement**, pas des diffs visuels pixel.

Barème : **10** = pixel-perfect, **8–9** = écart imperceptible, **6–7** = fidèle mais écarts
visibles, **4–5** = reconnaissable mais divergent, **< 4** = hors spec.

## Tableau récapitulatif

| Vue | Note | Critères dominants | Captures |
|---|---:|---|---|
| Sidebar (desktop) | **9,0** | largeur 185 px exacte, 15 items dans l'ordre CMM X, 3 groupes Protection/Vitesse/Fichiers, transition `background-color 490 ms cubic-bezier(.42,0,.58,1)` ; halo d'accent par module (color-mix 36 %) | `nav0.png` à `nav10.png`, probes JSON |
| Sidebar (responsive < 1040 px) | **5,0** | collapse à 72 px via `@media` existant, mais libellés **non masqués** ⇒ coupés (`Cleanh…`, `Fichier…`) | `home-980x640.png` |
| Transition de vue | **9,0** | `.cp-view` : opacity + scale 0,97→1 sur 490 ms EaseInEaseOut, démontage sur `transitionend` ; `@starting-style` pour l'entrée | mesuré via probe (`transitions[]`), visible en séquence nav0→nav1 |
| SmartScan — Accueil (hero) | **7,0** (vs CMM) · **9,0** (vs maquette CleanPeak-UI-01) | fond radial purple, laptop image, titre + sous-titre centrés, bouton rond menthe « Analyser » ; aucune ressemblance à CMM X (ni cercle 280 px, ni zone « Let's Get Started! » 362×44). Choix **assumé** (CLAUDE.md Phase 4) | `nav0.png`, `home-1536x1024.png`, `home-dark.png` |
| SmartScan — En analyse | **7,0** (vs CMM) · **8,0** (vs maquette) | vague verticale WebGL 2 qui balaie l'écran du portable ; `ScanFeed` rejoint chaque palier en 389 ms EaseInEaseOut (tween) ; pas de `CMProgressIndicator` 280×280 avec `strokeEnd` sur un arc visible | `scan-mid.png` |
| SmartScan — Résultats | **7,5** | « Analyse terminée » + bouton « Résultats » → bascule vers vue Nettoyage après 650 ms + retombée 720 ms (invariant `finished = 1` restauré, cf. commit `d9a4170`) | `scan-late.png` |
| Nettoyage (Cleanup) | **7,0** | Vue classique CleanPeak avec état vide « Lancez d'abord une analyse » ; ressort `caItemIn` (0,5 s, damping 16, `from = 0`) importé mais invisible sans items ; fond opaque sur `.cp-view.main` | `nav1.png` |
| Stockage (Storage) | **7,0** | Vue classique, pas d'équivalent CMM X direct dans le mandat ; transition d'entrée héritée de `.cp-view` | capture non spécifique (route non cliquée en direct, item sidebar ailleurs) |
| Monitoring | **7,0** | Accessible via pied de barre ; vue classique | `footer-monitor.png` |
| Applications (Apps) | **7,0** | Via sidebar « Désinstallation » (accent orange) ; vue classique | `nav10.png` |
| Démarrage (Startup) | **7,0** | Accessible depuis module 3D Optimisation (lien « Gérer les programmes au démarrage ») ; vue classique | `nav9.png` + lien |
| Sécurité (Security) | **7,0** | Pied de barre ; vue classique | `footer-security.png` (script a terminé en erreur Chromium, capture `footer-monitor` témoigne du canal) |
| Récupération (Recovery) | **7,0** | Via pied de barre ou lien quarantaine ; vue classique | — |
| Réglages (Settings) | **8,0** | Vue classique dense et soignée : langue (3 choix), apparence (3 choix), règles de nettoyage, dossiers exclus, mises à jour ; lisible, cohérente avec le reste | `footer-settings.png` |
| Module 3D — Pièces jointes | **7,5** | Scène WebGL 2 (enveloppe + pièces jointes), titre, description, bouton « Aperçu » (pas « Analyser »), bandeau de sûreté « aucun fichier n'est consulté ni modifié » ; accent `#5AC8FA` | `nav2.png` |
| Module 3D — Corbeilles | **7,5** | Scène 3D poubelle, lien « Ouvrir la Corbeille de Windows » en bas (réelle), accent `#FF3B30` | `nav4.png` |
| Module 3D — Fichiers volumineux | **7,0** | Route `storage` ; aperçu redirige vers la vue classique Storage | `nav5.png` |
| Module 3D — Détection de menaces | **7,0** | Accent rouge, chorégraphie « verdict » retirée (règle « aucune donnée simulée ») | `nav6.png` |
| Module 3D — Confidentialité | **7,5** | Accent indigo `#5856D6` | `nav7.png` |
| Module 3D — Maintenance | **7,5** | Accent `#34C759` | `nav8.png` |
| Module 3D — Optimisation | **8,0** | Fusée, accent `#30B0C7`, lien « Gérer les programmes au démarrage » vers la route réelle `startup` ; sidebar garde « Optimisation » allumée (`also: ["startup"]`) | `nav9.png` |
| Items « Bientôt disponible » (Photos, Mises à jour, Extensions, Doublons, Broyeur) | **8,0** | `aria-disabled`, pastille discrète, clic sans effet (vérifié : nav3 reste sur l'accueil), pas de simulacre | `nav3-soon.png`, `nav13.png` |

## Section par vue — critère par critère

### 1. Barre latérale (desktop)

| Critère | Spec CMM X | Mesure CleanPeak | Verdict |
|---|---|---|---|
| Largeur | 185 px (`ModulesListWindow`, ui-specs §1) | `.cp-side.w = 185 px` (probe `home-1536x1024.probe.json`) | **conforme** |
| Nombre d'items | 15 (ui-specs §2) | 15 (probe `navItems[]`) | **conforme** |
| Groupes et ordre | Smart Scan + 1er groupe sans titre (5) + Protection (2) + Speed (2) + Files (5) | mêmes 15 items dans le même ordre (labels fr), groupes « Protection / Vitesse / Fichiers » | **conforme** |
| Hauteur item | — (NIB non chiffré sur l'item) | 42,5 px uniforme (50 px pour l'item Smart Scan en tête, hors groupe) | **cohérent**, non vérifiable |
| Transition d'état | 4 × `CABasicAnimation` 0,49 s EaseInEaseOut (binaire, `timing-analysis.md` §5) | `transition: background-color 490ms cubic-bezier(0.42, 0, 0.58, 1)` (probe + `shell.css:98`) | **conforme** |
| Halo d'accent | `moduleGlowColor` par module (ui-specs §2) | `background: color-mix(in srgb, var(--accent) 36%, transparent 64%)` sur `.cp-item.active`, accents réels issus de `Sidebar.tsx` (`#4B9EF5`, `#FF3B30`…) | **conforme** |
| Icônes | PNG 512×512 du CAR (`Assets.car`) | `src/legacy/icons/*.png` chargés via `import.meta.glob` ; repli SVG CleanPeak | **conforme** à la source CMM X — à **retirer** avant diffusion (CLAUDE.md Phase 3) |

**Score : 9,0.** Perd 1,0 point au titre du bémol responsive ci-dessous.

### 2. Barre latérale — responsive (< 1040 px)

À 980×640, mesure (`home-980x640.probe.json`) : `--sidebar-w: 72px` est bien propagé depuis
`src/styles/app.css:1001`, mais le `.cp-item` continue d'afficher son libellé (coupé : « Smart … »,
« Fichier… », « Cleanh… »). Le média query concerne la vieille sidebar `.cmm-*` et masque
`.nav-item span`, pas `.cp-item`. CMM X à cette largeur passerait en icônes seules. **Score : 5,0**
(fonctionne, mais rendu dégradé).

### 3. Transition entre vues

| Critère | Spec CMM | Mesure | Verdict |
|---|---|---|---|
| Durée | 0,49 s (fabrique 4 × `CABasicAnimation`, timing-analysis §5) | 490 ms (`shell.css:292-293`) | **conforme** |
| Courbe | EaseInEaseOut = `cubic-bezier(0.42, 0, 0.58, 1)` | idem | **conforme** |
| Nature | « 4 keyPaths » non relevés statiquement (l'audit l'écrit : ui-specs §252) | opacity + transform (scale 0,97→1), stackées en grid | **plausible**, non vérifiable sans runtime macOS |
| Démontage | — (runtime CA) | `App.tsx` écoute `transitionend` puis démonte (commit `d9a4170`) | **correct** |
| Mouvement réduit | respecte `prefers-reduced-motion` | `shell.css:342-348` : `transition: none` | **conforme** |

**Score : 9,0.**

### 4. SmartScan — état initial

La vue est celle de la **maquette CleanPeak-UI-01** (laptop + bouton rond « Analyser »), pas
celle de CMM X (`SmartScanIntroViewController` : bouton 362×44 « Let's Get Started! », cercle
280×280 à (305, 222)). La divergence est **documentée** (CLAUDE.md §Phase 4). Comparée à la
maquette fournie, la capture `nav0.png` est fidèle au cadrage, aux couleurs et à la typographie.
Sans mesure contre `assets/design.png` dans ce rapport (déjà validée en Phase 4), la note tient à
la cohérence interne : **7,0** vs CMM, **9,0** vs la maquette CleanPeak-UI-01.

### 5. SmartScan — analyse en cours

Chorégraphie observée (`scan-mid.png` à 1,5 s) : une vague verticale lumineuse traverse l'écran
du portable ; les icônes « dépassées » s'estompent. Aucune couronne de progression visible ; le
bouton menthe disparaît le temps de l'analyse.

- **Fidélité moteur** : `ScanFeed` tweene chaque palier **389 ms EaseInEaseOut** (`SmartScanView.tsx:24,42`)
  — identique à `CABasicAnimation("strokeEnd")` du binaire (`timing-analysis.md` §2).
  `ProgressFollower.finished` exige désormais `value === 1` en mode tween (correction P0 `d9a4170`,
  `progress.ts:65`). **Conforme.**
- **Fidélité géométrique** : aucun arc 280×280. Choix CleanPeak-UI-01. **Divergence assumée.**
- **Fidélité chorégraphique** : la vague WebGL remplace le cercle. **Divergence assumée.**

**Score : 7,0** vs CMM / **8,0** vs maquette CleanPeak.

### 6. SmartScan — fin d'analyse

Transition « Analyse terminée » → « Résultats » → bascule vers la vue Nettoyage. Timings
mesurables (code) : `SETTLE_MS = 720 ms` pour la retombée des applications, puis
`HOLD_BEFORE_RESULTS_MS = 650 ms` d'attente avant bascule. **Score : 7,5.**

### 7. Vues classiques (Cleanup, Storage, Monitor, Apps, Startup, Security, Recovery, Settings)

Elles suivent toutes la transition `.cp-view` de 490 ms EaseInEaseOut (point 3). Chacune a un
fond opaque (`background: var(--bg)`), un titre, une description et un contenu dense ou vide. La
charte reste CleanPeak-UI-01 et n'imite pas de vue CMM X équivalente : CMM a par exemple un
`DataManager` dense avec arborescences, barres de taille, actions — CleanPeak montre pour le
moment « Lancez d'abord une analyse » quand aucun scan n'a eu lieu, puis des cartes de résultats
via `caItemIn` (ressort 0,5 s, damping 16, `from = 0`, importé mais non visible dans l'état
exploré).

- **Note moyenne : 7,0 – 8,0.** Settings monte à 8,0 pour sa densité et sa clarté.

### 8. Modules 3D (6 aperçus en volume)

Captures : `nav2.png` (Pièces jointes), `nav4.png` (Corbeilles), `nav5.png` (Fichiers volumineux,
équivalent `storage`), `nav6.png` (Menaces), `nav7.png` (Confidentialité), `nav8.png`
(Maintenance), `nav9.png` (Optimisation).

- Chacune suit le gabarit `ModuleHeroView` (scène WebGL 2 + titre + description + bouton rond
  « Aperçu »), accent couleur par module (`src/modules/accents.ts`). **Cohérent.**
- La règle « aucune donnée simulée, bouton actif = fonction réelle » est respectée : le libellé
  est **« Aperçu »** (pas « Analyser »), la pastille « aucun fichier n'est consulté ni modifié »
  est visible en haut à droite.
- Divergence vs CMM X totale (scènes originales issues des pages ChatGPT, non du bundle).
- **Score : 7,5** en moyenne. Optimisation sort à 8,0 car son lien vers la route `startup`
  réelle est bien câblé et la sidebar garde l'entrée Optimisation allumée (`also: ["startup"]`).

## Reliquats

### Bloquants avant diffusion (Exercice 2)

1. **Icônes CMM X dans `src/legacy/icons/`** : 15 PNG extraits du bundle CleanMyMac, servis par la
   sidebar et livrés dans l'application. Déjà noté dans CLAUDE.md Phase 3. **À remplacer par
   des pictogrammes CleanPeak originaux.** Le repli SVG existe (`src/app/icons/*.svg`) ; il
   suffit de vider la glob CMM ou de prioriser le SVG dans `Sidebar.tsx`.
2. **Sidebar responsive < 1040 px** : la media query `src/styles/app.css:999-...` réduit
   `--sidebar-w` à 72 px mais ne masque pas les libellés `.cp-item span`. Correctif suggéré :
   ajouter dans ce media query `.cp-item span, .cp-group-title { display: none; } .cp-item {
   justify-content: center; }`. Non appliqué (rapport, pas code).

### Non vérifiables depuis Linux

- Rendu réel de la dalle WebGL 2 sur un GPU Windows (SwiftShader n'autorise pas la mesure 60 FPS).
- Affichage sur un vrai écran macOS exécutant CMM X 4.15.15 (aucun accès ; aucune vidéo
  comparable dans `videos/`).
- Délais `initialAnimationDelay`, décalages inter-items et courbe exacte du module switch
  (fabrique 0,49 s), non présents statiquement dans le binaire (`audit-animations.md` §0.4).

### Mineur

- `src/legacy/` est code mort (importée par aucun fichier vivant, cf. `audit-animations.md` §0.1) :
  envisager sa suppression lors de l'exercice 2 ; ne pas le faire sans accord (règle machine).
- La vue Nettoyage dans son état vide (`nav1.png`) montre un grand bloc blanc centré avec un
  bouton « Aller à l'accueil » : OK fonctionnellement, mais pourrait proposer un aperçu Smart
  Scan comme CMM X 4.15.15 le fait.

## Recommandation

**L'exercice 1 est bouclé.** La charpente réclamée par la Phase 6 (sidebar 185 px à 15 modules
groupés, transitions 490 ms EaseInEaseOut, arc 389 ms EaseInEaseOut, ressort d'entrée 0,5 s
damping 16, rotation lente 20 s linéaire) est **implémentée et mesurée conforme au binaire
CMM X ARM64**. Les écarts restants vis-à-vis de CMM X concernent le **contenu principal**
(laptop + bouton menthe, scènes 3D) qui relève d'un **choix d'identité CleanPeak** acté dès la
Phase 4 — ils ne sont pas des défauts de reproduction, ils sont le point de départ de
l'exercice 2.

Deux réserves à traiter dans la foulée (hors scope de ce rapport) :

1. Corriger la sidebar responsive < 1040 px (une ligne de CSS).
2. Remplacer `src/legacy/icons/` par des pictogrammes CleanPeak originaux (exercice 2.2 du plan).

Une fois ces deux points réglés (et validés sur un vrai poste Windows via une session de
captures Tauri), l'exercice 2 peut commencer sans dette résiduelle.

---

**Références croisées** : `docs/motion-design/ui-specs.md`, `ui-specs-complet.md`,
`timing-analysis.md`, `audit-animations.md`, `plan-reproduction.md` §Tâche 8,
`CLAUDE.md` §Phases 4 à 6. Captures : scratchpad
`/tmp/claude-1000/s/441287372957/scratchpad/tache8/captures/` (session, non commitées).
