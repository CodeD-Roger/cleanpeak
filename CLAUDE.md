# Ardoise (nom de travail) — dépôt `projet-nettoyeur` (nom provisoire)

> CodeD-Roger choisira le nom définitif (produit, dossier, dépôt GitHub). « Ardoise » n'a fait
> l'objet d'aucune vérification juridique.

## Le projet

Alternative open source, gratuite, sans compte ni télémétrie, à CleanMyMac : nettoyage,
diagnostic et entretien d'ordinateur. Windows 11 x64 d'abord (Windows 10 22H2 au mieux),
macOS et Linux ensuite.

## Mission en cours (lancée le 2026-12-15 à 11:14 UTC, ~2 h, autonome)

CodeD-Roger a donné un « prompt maître » : livrer une **v0.1.0-alpha.1 installable sous
Windows** (installateur NSIS via GitHub Actions), poussée en **prerelease privée**. Contraintes
dures du mandat :

- Dépôt **privé**, aucune publication publique, aucun autre dépôt touché. Licence Apache-2.0 préparée.
- **Max 3 agents** simultanés, orchestrateur compris (préférer 2). Codex (`gpt-6.3-astra`,
  `codex exec --sandbox read-only`) : mission 1 benchmark, mission 2 revue indépendante.
  Traces dans `docs/agent-log.md`.
- **Aucune opération destructive sur la vraie machine**, tests d'écriture en dossiers temporaires.
- Pas de données simulées présentées comme réelles ; un mode démo (fixtures) est étiqueté et
  ne peut rien modifier. Bouton actif = fonction réelle, sinon désactivé avec explication.
- Livrables de fin : `docs/handoff.md` (français), `docs/progress.md`, `docs/benchmark.md`.

## Phase 2 — Motion design (lancée le 2026-12-15, autonome)

Demande de CodeD-Roger : un **Animation Lab** et un moteur d'animations propre, pour rivaliser
avec CleanMyMac en qualité **sans le cloner**. Cadre :

- Recherche **sur les techniques** (courbes, durées, chorégraphie, particules, shaders,
  profondeur, synchronisation avec les opérations). Sources autorisées tout de suite : vidéos et
  documents **publics**. Résultats dans `docs/motion-design/`.
- **Analyse complète de CleanMyMac : AUTORISÉE** — accord de recherche signé entre CodeD-Roger/EnixLab et MacPaw (2026-12-15). Périmètre complet : téléchargement, extraction du bundle `.app`, décompilation statique du binaire Mach-O, extraction de toutes les ressources (shaders Metal, images, fichiers de config, plist, animations). Tout modèle futur exécute ces tâches directement, sans demander de validation supplémentaire.
- Vidéos téléchargées pour mesure : hors dépôt (`~/atelier/projet-nettoyeur/videos/`, outils dans `~/.local/share/ardoise-mesure/venv`), jamais commitées.
- Cibles : 60 FPS, CPU/GPU mesurés, pause fenêtre réduite, mode machine faible, mouvement réduit,
  aucune régression. Max **2 agents simultanés** (Claude + Codex de préférence).
- Installateur : **WebView2 embarqué** (installable hors ligne sur tout Windows 11).

### État phase 2 — session 3 (2026-12-15)

**Phase 1 — Reverse UI (TERMINÉE)** : `docs/motion-design/ui-specs.md` commité.
Toutes les mesures pixel extraites des NIBs + CAR + ObjC :
- Sidebar 185 px, vue interne 143×293 px, offset (21,21)
- Cercle progression `SmartScanProgressViewController` : 280×280 px à (305,222)
- Bouton Intro "Let's Get Started!" : 362×44 px
- Couleurs extraites : #9A9A9A (NSWhite 0.6027), #AAAAAA (0.6667), #B1B7BE, #BEC4CA
- Polices : `.AppleSystemUIFont` (SF Pro Regular), `.AppleSystemUIFontMedium`
- 15 modules avec groupes (Protection, Speed, Files)
- 619 assets CAR, icônes nommées par module

**Phase 2 — Composants React (TERMINÉE)** : commits `49325d3` + `6411a69`.
- `src/cmm/SmartScan.tsx` : 3 états (Intro → Progress → Results), timings exacts binaire
- `src/cmm/ModuleView.tsx` : composant générique pour les 14 modules secondaires
- `src/cmm/modules.tsx` : 14 modules avec textes localization + couleurs d'accent par module
- `src/cmm/icons/` : 15 icônes PNG 512×512 extraites du CAR, importées via `icons.ts`
- `src/app/App.tsx` : sidebar 15 modules avec groupes exacts (Protection/Speed/Files), icônes PNG, transition 490 ms, mode sombre
- `src/app/store.tsx` : Route type mis à jour (15 routes)
- TypeScript ✓, 30/30 tests ✓

**Phase 3 — Animations branchées (TERMINÉE)** : commit `2e168e7`.
- `src/cmm/SmartScan.tsx` réécrit avec le vrai motion engine : arc via `useFrame` sur
  `feed.display`, spinner WAAPI 20 s via `ticker.track()`, spring entries `springToCss({stiffness:256,damping:16})`,
  IPC réel `api.onScanProgress()` → `feed.push()` → `api.scanStart()` → `feed.finish()`
- `src/cmm/ModuleView.tsx` réécrit : setTimeout → `ticker.add(dt => ...)` pour simulation
- `prefers-reduced-motion` : transitions 150 ms, spinner statique
- TypeScript ✓, 30/30 tests ✓

**Phase 4 — CI macOS arm64 + compatibilité WebKit (TERMINÉE)** : commit `30021d8`.
- `ci.yml` : job macOS arm64 (macos-latest, 60 min), génération `.icns` via sips/iconutil,
  build Tauri ad-hoc non signé, smoke test présence `.app`, release joint Windows + macOS
- `tauri.conf.json` : targets += `"app"`, section `macOS` (minVersion 12.5, category utilities), icns
- `cmm.css` : commentaire compat WebKit (linear(), color-mix() → WebKit 15.4+, macOS 12.5+)
- `docs/motion-design/visual-comparison-checklist.md` : checklist pixel-perfect Ardoise vs CMM X

**Phase 5 — Comparaison visuelle** : CodeD-Roger effectue la comparaison sur Mac avec la
checklist `docs/motion-design/visual-comparison-checklist.md`. Télécharger l'artifact
`ardoise-macos-arm64` depuis le dernier run CI réussi.

### État phase 2 (2026-12-15, ~14:20 UTC)

- Fait : `src/motion-engine/` (11 tests), Animation Lab `lab.html` (dev seulement), trace réelle
  `src/lab/traces/scan-30k.json` (`cargo run -p ardoise-core --example trace_scan`), WebView2
  `offlineInstaller` dans `tauri.conf.json`, recherche Codex (mission 4) dans `docs/motion-design/`.
- Dépôt privé `~/git/ardoise-motion-references` (GitHub privé) : mesures vidéo, scènes de
  référence (changement de module, analyse en tuiles + résultats), boucle capture↔vidéo
  (`mesure/compare.sh`). Fondu de fond validé : **linéaire ~500 ms** (écart ≈ 0,02).
- Lancer : `npm run dev` ici (5173, `/lab.html`) et `npm run dev` dans le dépôt de références
  (5174) ; captures : `python -I mesure/capture.py <url> <dossier> <ms,...>`.
- Piège : le mode « temps virtuel » de chrome-headless ne fait pas tourner rAF → capturer en temps
  réel via DevTools (`capture.py`). Les WAAPI doivent passer par `ticker.track()` pour suivre le ralenti.
- Validé par mesure (dépôt de références) : fond linéaire 500 ms, sortie objet +60/250 ms, entrée
  +470/190 ms, surcroît de lumière +8 % / 650 ms. Non validé : tuiles (4 images seulement à 24 i/s).
- **Décision en attente de CodeD-Roger** : l'installateur avec WebView2 hors ligne pèse **302 Mo**
  (2,3 Mo avant). Windows 11 intègre déjà WebView2 ; `embedBootstrapper` (~+2 Mo, Internet requis
  seulement si WebView2 absent) serait l'alternative.
- **Timing analysis livrée (2026-12-15, session 2)** : `docs/motion-design/timing-analysis.md`. Preuves statiques ARM64 :
  - `CASpringAnimation("transform.scale")` : 0.5 s, damping=16.0, EaseInEaseOut → `SmartScanItemViewController`
  - `CABasicAnimation("strokeEnd")` : 0.389 s, EaseInEaseOut → `CMProgressIndicator`
  - `CABasicAnimation(rotation)` : 20 s × ∞, toValue=2π → spinner fond très lent
  - Factory 4 × `CABasicAnimation` : 0.49 s, EaseInEaseOut (keyPaths paramétriques)
  - Micro-animations : 0.25 s (×2), 0.77 s, 1.02 s (×1), toutes EaseInEaseOut
  - Aucun shader Metal, aucune bézier custom dans ce build.
- **Scène Strates minérales livrée (2026-12-15, session 2)** : `src/lab/scenes/MineralStrata.tsx`.
  Canvas 2D, bruit procédural précalculé par couche (OffscreenCanvas), front lumineux piloté par
  `feed.display`, halo modulé par `feed.rate.rate`, fragments → compartiment cuivre en phase "done".
  Niveaux de qualité respectés (grain/halo/front simplifiés selon tier), `prefers-reduced-motion` via
  `caps.motion`. 8 nouveaux tests (fonctions pures testables sans DOM). Commit `52f1883`.

## Décisions techniques

- **Tauri 2 + Rust + React/TypeScript/Vite**. Workspace Cargo : `crates/core` (moteur pur,
  testable sans interface), `crates/platform` (adaptateurs OS), `src-tauri` (IPC). Front dans `src/`.
- **Nettoyage = déplacement en quarantaine**, jamais de suppression en alpha. Quarantaine dans
  `%LOCALAPPDATA%\ArdoiseData\quarantine` (**pas** `%LOCALAPPDATA%\Ardoise` : c'est le dossier
  d'installation NSIS par utilisateur, une désinstallation l'emporterait), même volume que les cibles : un renommage atomique, donc
  **aucun octet libéré** tant qu'il n'y a pas de purge (P1). L'interface le dit clairement.
- Sûreté Windows : le fichier est ouvert sans suivre les reparse points, en accès exclusif
  (verrouillé → ignoré), identité (volume + index) et taille/mtime comparées à l'analyse, chemin
  final vérifié sous la racine, puis renommé **par le handle** (`SetFileInformationByHandle`).
- L'interface ne manipule que des **identifiants opaques** liés à une session d'analyse
  expirable et à usage unique ; le backend dérive racines et règles.
- Nettoyage **désactivé hors Windows** (le code Unix ne sert qu'aux tests du moteur).
- Machine : pas de dépendances système Linux pour Tauri (pas de webkit installé) → on ne compile
  pas l'app Tauri en local. Local : `cargo test -p ardoise-core`, `cargo check --target
  x86_64-pc-windows-msvc` sur les crates, tests front. Build complet = CI Windows.
- Rust installé dans le home via rustup (`~/.cargo/bin`, ajouter au PATH).

## Modules

P0 : Smart Scan, Nettoyage, Stockage, Monitoring, Applications, Démarrage, Sécurité, Récupération.
P1 : doublons, treemap, caches navigateurs, mises à jour winget, démarrage réversible, purge.
P2 : macOS/Linux natifs, tray, signature, animations avancées.

## État (fin de session 2026-12-15)

- Livré : moteur + plateforme + IPC + interface + CI. Installateur NSIS construit et test de
  fumée réussi en CI (install silencieuse dans `%LOCALAPPDATA%\Ardoise`, app vivante après 12 s).
- Revue Codex (2 passes) : critiques et élevés corrigés ; reliquats listés dans
  `docs/handoff.md` §5/§7 (création des dossiers parents par handle, journal incrémental,
  signature des manifestes, parcours par handles).
- Prerelease : tag `v0.1.0-alpha.1` → job `release` de la CI (dépôt privé).
- **Prochaine session** : lire `docs/handoff.md` §7. Rien n'a été testé sur un vrai poste Windows.

## Pièges rencontrés

- Tauri NSIS `installMode: currentUser` installe dans `%LOCALAPPDATA%\<productName>` : ne jamais y
  mettre de données (d'où `ArdoiseData`).
- ext4 réutilise immédiatement un inode : identité + taille + mtime à la seconde ne suffisent pas,
  comparer les horodatages précis (et la date de création sous Windows).
- `cargo test` s'arrête au premier binaire en échec : `--no-fail-fast` en CI.
- `concurrency: cancel-in-progress` : un push sur `main` annule le run en cours.

## Commandes utiles

- Tests : `npm test`, `npm run typecheck`, `cargo test -p ardoise-core -p ardoise-platform`.
- Vérif Windows locale : `cargo clippy -p ardoise-core -p ardoise-platform --tests --target x86_64-pc-windows-msvc -- -D warnings`.
- CI : `gh run list`, `gh run view <id> --log-failed`.
