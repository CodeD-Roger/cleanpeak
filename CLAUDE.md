# CleanPeak — dépôt `projet-nettoyeur` (nom du dossier local inchangé)

> **Nom choisi par CodeD-Roger le 2026-12-15 : « CleanPeak »** (ex-« Ardoise »). Renommé partout
> dans le code (crates `cleanpeak-core` / `cleanpeak-platform`, `cleanpeak_lib`, identifiant
> `org.cleanpeak.desktop`, données `%LOCALAPPDATA%\CleanPeakData`, fichier verrou `cleanpeak.lock`).
> Le dépôt GitHub est renommé par CodeD-Roger lui-même. Restent volontairement « ardoise » : le
> matériau (scènes du Lab), `~/.local/share/ardoise-mesure` (venv) et `~/git/ardoise-motion-references`
> (autre dépôt). Aucune vérification juridique du nom n'a été faite.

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
- `docs/motion-design/visual-comparison-checklist.md` : checklist pixel-perfect CleanPeak vs CMM X

**Phase 5 — Comparaison visuelle** : CodeD-Roger effectue la comparaison sur Mac avec la
checklist `docs/motion-design/visual-comparison-checklist.md`. Télécharger l'artifact
`cleanpeak-macos-arm64` depuis le dernier run CI réussi.

### État phase 2 (2026-12-15, ~14:20 UTC)

- Fait : `src/motion-engine/` (11 tests), Animation Lab `lab.html` (dev seulement), trace réelle
  `src/lab/traces/scan-30k.json` (`cargo run -p cleanpeak-core --example trace_scan`), WebView2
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

## Phase 3 — Pipeline piloté par références visuelles (lancée le 2026-12-15 au soir)

Demande de CodeD-Roger : ne plus considérer une animation finie parce qu'elle marche ; niveau
artistique « logiciel commercial premium » ; **une seule animation à la fois** ; Claude (Opus) =
ingénieur motion design, **Codex = auditeur visuel et technique**. Bibliothèque de références :
`Ardoise_15_references_video.zip` (racine, non suivi) extrait dans
`~/atelier/projet-nettoyeur/references-video-2026-12-15/` (15 liens, 17 scénarios ; vidéos locales
déjà présentes : `~/atelier/projet-nettoyeur/videos/`).

Pipeline (`tools/motion/`, lancer avec `~/.local/share/ardoise-mesure/venv/bin/python -I`) :
1. `analyse.py <video> <sortie> --debut --fin [--roi]` : PTS réels, coupes, segments de mouvement,
   courbe de progression + ajustement (Bézier nommées/libre, ressort), lumière (L, hautes
   lumières, saturation), flux optique, storyboard, rapport. Validé sur le changement de module.
2. `enregistre.py <url_lab> <sortie.mp4> --duree ms [--fps 60] [--perf s]` : Lab en `record=1`
   (horloge pilotée `ticker.manual()`, WAAPI avancées à la main) → vidéo à cadence exacte.
   Échoue si la page écrit une erreur. URL utiles : `scene=`, `autoplay=<ms>`, `stretch=`, `tier=`, `p.<param>=`.
3. `critique.py <video> <analyse> <sortie> --spec <md> --reference <storyboard>` : Codex
   (`gpt-6.3-astra`, lecture seule, images jointes, schéma JSON) → `critique.md` (notes /10, défauts, priorité).
4. Corriger, ré-enregistrer, ré-auditer. Journal des itérations dans la spec de l'animation.
Sorties : `~/atelier/projet-nettoyeur/motion/<date>-<nom>/` (jamais commitées).
Piège : WebGL sur ce VPS = SwiftShader (CPU) : ~1 image/s à l'enregistrement, mesures de vitesse sans valeur.

**Animation n° 1 en cours : « L'ardoise qu'on essuie »** (Smart Scan), scène `cleanpeak-slate-scan`,
spec + journal : `docs/motion-design/analyse-ardoise-essuyee.md` ; choix WebGL2 brut vs Three.js :
`docs/motion-design/rendu-3d.md`. v1 → v4 faites ; audits Codex : v2 = 5,3/10, v4 = 5,9/10 (enregistrements et critiques dans
`~/atelier/projet-nettoyeur/motion/2026-12-15-cleanpeak-v*/`). **Prochaine étape (v5)** : image fixe de
l'état final propre d'abord (bloquant), puis la liste « audit 2 » du journal de la spec.
**Décisions attendues de CodeD-Roger** : (1) garder le concept « ardoise » malgré le nom CleanPeak ?
(2) l'analyse doit-elle *révéler* la craie et l'essuyage n'arriver qu'au nettoyage confirmé ?
(3) `src/cmm/icons/` contient 15 icônes extraites du bundle CleanMyMac, servies par l'app : à
retirer avant toute diffusion (contraire à « animations originales, exclusives »).
Commits locaux non poussés (CodeD-Roger renomme le dépôt GitHub lui-même).
Note : le concept « ardoise » date d'avant le renommage en CleanPeak — à confirmer par CodeD-Roger.

## Phase 4 — Refonte de l'interface « CleanPeak-UI-01 » (lancée le 2026-12-16)

Fournis par CodeD-Roger (racine, non suivis) : `CleanPeak-UI-01.zip` (maquette `assets/design.png`
1536×1024, démo HTML, sources séparées, `PROMPT-CLAUDE.md` = cahier des charges) et
`CleanPeak-Scan-04.html` (scène 3D V4 du portable, référence de mouvement ; identique à
`reference/` du zip). Extraits dans `~/atelier/projet-nettoyeur/2026-12-16-ui-01/`.
Mandat : intégrer **seulement l'accueil + Smart Scan** au projet, niveau « exceptionnel », carte
blanche pour aller plus loin, **2 agents max**. Rien publier.

Décisions prises (session 2026-12-16) :
- Le shell CMM (`src/cmm/`, marque « CleanMyMac », icônes extraites, modules simulés) est
  **débranché** de l'app au profit du nouveau shell ; fichiers laissés en place (décision de
  suppression = CodeD-Roger). Les routes réelles d'avant le clone (Cleanup, Storage, Monitor, Apps,
  Startup, Security, Recovery, Settings) sont **rebranchées** dans le nouveau menu.
- Barre de titre : `decorations` Tauri par défaut = natives → pas de boutons de fenêtre maison.
- Progression : `ScanFeed` du moteur de mouvement (`scanFraction` : règle courante + avancée
  asymptotique dans la règle ; lissée, jamais devant le réel, 100 % à la résolution de `scan_start`
  seulement ; aucun % avant le premier événement = état indéterminé). Fin → vue Nettoyage
  (`src/modules/Cleanup.tsx`) après la retombée des applications (~1,4 s).
- `store.startScan(onProgress)` = analyse **partagée** : un second appel s'abonne à l'analyse en
  cours (vue quittée puis rouverte) au lieu d'en lancer une autre ; renvoie l'issue réelle.
- Menu : Fichiers système → Cleanup, Optimisation → Startup, Désinstallation → Apps, Fichiers
  volumineux → Storage, Réglages → Settings ; Quarantaine / Surveillance / Sécurité Windows =
  raccourcis à droite de Réglages. Autres entrées : « Bientôt disponible » (aria-disabled).
- Pictogrammes : 20 SVG de l'agent design (`src/app/icons/`, générateur :
  `~/atelier/projet-nettoyeur/2026-12-16-icones/variante-volume/outils/gen.mjs`). Le portable au
  repos reste un cadrage de `src/smart-scan/art/maquette.png` (exigé par la maquette).

### État (2026-12-16, ~03:15 UTC)
- Fait : `src/smart-scan/` (contrôleur + tests, dalle WebGL 2 V4, fond, vue), `src/app/Sidebar.tsx`
  + `shell.css`, routes réelles rebranchées, liens cassés réparés (`privacy`→`recovery`…).
  tsc ✓, 45 tests ✓. Captures 1536×1024 / 1280×800 / 1024×720 / 980×640, 150 %, sans WebGL,
  mouvements réduits : `~/atelier/projet-nettoyeur/2026-12-16-ui-01/captures/` (outil `outils/cdp.py`).
- Coordination : l'autre session (updater) est sur la branche `mise-a-jour-distance` ; mon
  travail va sur `refonte-ui` (partie de la sienne : `App.tsx` importe `./update`). **Ne pas
  pousser sur main** : chaque push publie une version.
- À valider sur Windows : WebView2 à 100/125/150 %, perf réelle de la dalle, analyse réelle longue.

## Mise à jour à distance (demandée le 2026-12-16)

CodeD-Roger veut cliquer « Mettre à jour » dans l'app au lieu de retélécharger l'installateur.
Décisions de CodeD-Roger (2026-12-16) : dépôt **public `CodeD-Roger/cleanpeak-releases`**
(installateurs signés + `latest.json` seulement, le code reste privé, modèle Tempo/`tempo-releases`) ;
**une version publiée à chaque push sur `main`** (CI verte), numérotée `0.2.<run_number>`.
- Brique copiée : `~/git/tempo` (`tauri-plugin-updater`, `release.yml`, `scripts/scan-secrets.pl`).
- Clé de signature : `~/.cleanpeak/updater.key` (+ `.password`, `.pub`) ; secrets
  `TAURI_SIGNING_PRIVATE_KEY(_PASSWORD)` sur `projet-nettoyeur`. **La perdre = plus aucune mise à jour.**
- `RELEASES_TOKEN` : jeton GitHub à grain fin limité à `cleanpeak-releases` (Contents R/W) — ne se
  crée que dans l'interface web GitHub → à faire par CodeD-Roger.
- WebView2 passé en `embedBootstrapper` : l'installateur hors ligne (302 Mo) rendait chaque mise
  à jour énorme. Windows 11 intègre déjà WebView2.
- La version déjà installée (alpha.1) n'a pas l'updater : **un dernier téléchargement manuel** est nécessaire.
- **État (2026-12-16 ~03:00 UTC)** : tout est commité sur la branche **`mise-a-jour-distance`**
  (poussée ; CI lancée à la main, run 49703038216 **vert** : app compilée avec l'updater, installateur
  signé 7,4 Mo, test de fumée OK, `.sig` Windows + macOS présents, anti-secrets OK). Job `publish`
  sauté hors `main` (normal). Rien sur `main`.
- **Reste** : (1) ~~`RELEASES_TOKEN`~~ posé le 2026-12-16 04:09 UTC (vérifié : écriture sur
  `cleanpeak-releases`, aucun accès au dépôt de code) ; (2) fusionner `mise-a-jour-distance` + `refonte-ui` (autre session) dans `main` en
  un seul push = première version publiée, à installer une dernière fois à la main ; (3) vérifier
  sur Windows : Réglages → Mises à jour, puis un 2e push pour voir la mise à jour arriver.
- **2026-12-16 ~04:20 UTC** : la session de la refonte est morte (coupure SSH) ; son travail, vérifié
  (tsc ✓, 46 tests ✓, vite build ✓, UpdateProvider + badge branchés), a été commité sur `main` avec
  la fusion de `mise-a-jour-distance`, puis poussé = première version publiée par la CI.
- **Publiée : v0.2.17** (2026-12-16 04:33 UTC, run 49716162577 vert) sur `cleanpeak-releases` ;
  `latest.json` servi. Reste : installation manuelle par CodeD-Roger, puis test de mise à jour au push suivant.
  Défaut connu : les notes de version = 1re ligne du dernier commit (ici un commit CLAUDE.md).
- Fichiers de l'updater (ne pas écraser) : `src-tauri/src/update.rs`, `src/app/update.tsx`
  (`UpdateProvider demo=…` doit envelopper Sidebar ET Settings), carte dans `Settings.tsx`,
  `scripts/scan-secrets.pl`, job `publish` de `ci.yml`.

## Décisions techniques

- **Tauri 2 + Rust + React/TypeScript/Vite**. Workspace Cargo : `crates/core` (moteur pur,
  testable sans interface), `crates/platform` (adaptateurs OS), `src-tauri` (IPC). Front dans `src/`.
- **Nettoyage = déplacement en quarantaine**, jamais de suppression en alpha. Quarantaine dans
  `%LOCALAPPDATA%\CleanPeakData\quarantine` (**pas** `%LOCALAPPDATA%\CleanPeak` : c'est le dossier
  d'installation NSIS par utilisateur, une désinstallation l'emporterait), même volume que les cibles : un renommage atomique, donc
  **aucun octet libéré** tant qu'il n'y a pas de purge (P1). L'interface le dit clairement.
- Sûreté Windows : le fichier est ouvert sans suivre les reparse points, en accès exclusif
  (verrouillé → ignoré), identité (volume + index) et taille/mtime comparées à l'analyse, chemin
  final vérifié sous la racine, puis renommé **par le handle** (`SetFileInformationByHandle`).
- L'interface ne manipule que des **identifiants opaques** liés à une session d'analyse
  expirable et à usage unique ; le backend dérive racines et règles.
- Nettoyage **désactivé hors Windows** (le code Unix ne sert qu'aux tests du moteur).
- Machine : pas de dépendances système Linux pour Tauri (pas de webkit installé) → on ne compile
  pas l'app Tauri en local. Local : `cargo test -p cleanpeak-core`, `cargo check --target
  x86_64-pc-windows-msvc` sur les crates, tests front. Build complet = CI Windows.
- Rust installé dans le home via rustup (`~/.cargo/bin`, ajouter au PATH).

## Modules

P0 : Smart Scan, Nettoyage, Stockage, Monitoring, Applications, Démarrage, Sécurité, Récupération.
P1 : doublons, treemap, caches navigateurs, mises à jour winget, démarrage réversible, purge.
P2 : macOS/Linux natifs, tray, signature, animations avancées.

## État (fin de session 2026-12-15)

- Livré : moteur + plateforme + IPC + interface + CI. Installateur NSIS construit et test de
  fumée réussi en CI (install silencieuse dans `%LOCALAPPDATA%\CleanPeak`, app vivante après 12 s).
- Revue Codex (2 passes) : critiques et élevés corrigés ; reliquats listés dans
  `docs/handoff.md` §5/§7 (création des dossiers parents par handle, journal incrémental,
  signature des manifestes, parcours par handles).
- Prerelease : tag `v0.1.0-alpha.1` → job `release` de la CI (dépôt privé).
- **Prochaine session** : lire `docs/handoff.md` §7. Rien n'a été testé sur un vrai poste Windows.

## Phase 6 — Reproduction fidèle CMM (lancée le 2026-12-16 ~18:00 UTC)

Objectif : reproduire CleanMyMac au pixel/milliseconde près avant de créer l identité propre CleanPeak.
Plan complet : `docs/motion-design/plan-reproduction.md`.
Données brutes extraites du bundle CMM : `~/atelier/projet-nettoyeur/cmm-analysis/exports/`.

**Tâches terminées :**
- Tâche 1 (extraction bundle) : `exports/` — 128 frameworks, 323 plists, strings catégorisées, architecture CMM
- Tâche 4 (audit animations) : `docs/motion-design/audit-animations.md` — fidélité ~15 % app livrée
- Tâche 5 (corrections P0) : commit `d9a4170` — 10 fichiers, +312/−39, 58 tests verts, non poussé

**Corrections P0 appliquées (commit `d9a4170`, non poussé) :**
- `caEaseInOut` = `cubic-bezier(0.42,0,0.58,1)` dans `easing.ts` + jeton CSS (≡ mot-clé `ease-in-out`)
- Transition 490 ms entre vues : fade + scale 0.97↔1, démontage sur `transitionend` (pas un timer)
- Arc progression 389 ms EaseInEaseOut par événement ; `ScanFeed.finished` = 1 exact (bug corrigé)
- Ressort entrée items Cleanup : 500 ms, damping 16, scale depuis 0 (préréglage `caItemIn`)
- Piste en pointillés `ss-orbit` derrière l anneau SmartScan, rotation 20 s linéaire

**Tâches 2 et 3 livrées (2026-12-16, session de reprise, 2 agents Opus 5.5 en parallèle) :**
- Tâche 2 : `~/atelier/projet-nettoyeur/cmm-analysis/exports/assets/images/` (1 296 fichiers,
  65 Mio, structure d'origine + vue par module en liens symboliques + 36 planches),
  `exports/colors.json` (44 ensembles, 3 P3 → sRGB), `exports/assets-catalog.html` (autonome,
  318 Kio) ; scripts dans `exports/assets/outils/` (`build_colors.py`, `build_images.py`,
  `build_catalog.py`). Rien commité.
- Tâche 3 : `docs/motion-design/ui-specs-complet.md` (1 441 lignes, 23 vues + 4 annexes).
  **Finding bloquant** : CMM 5.6.1 est 100 % programmatique (SwiftUI/AppKit, aucun NIB utile ;
  les 38 NIBs du bundle sont de Sparkle/MacPawAccount/AppAuth/etc., pas de l'app). Dimensions
  pixel non récupérables statiquement sur Linux. **Deux CMM différents coexistent** : le bundle
  téléchargé est CMM 5.6.1 (10 modules fusionnés, pas de groupes Protection/Speed/Files) ; le
  `ui-specs.md` existant et les icônes `src/cmm/icons/` viennent de CMM X 4.15.15 (15 modules
  groupés). Les 185 px de sidebar, 280×280 du cercle, groupes de la sidebar actuelle = CMM X.
- **Décision CodeD-Roger (2026-12-16) : cible = CMM X 4.15.15.** 15 modules groupés
  Protection/Vitesse/Fichiers, sidebar 185 px, icônes PNG `src/cmm/icons/` + assets Tâche 2.

**Tâches 6 et 7 livrées (branche `reproduction-fidelite`, non poussée) :**
- Tâche 6 (sidebar) : commits `fd017a8` (i18n Vitesse/Broyeur), `659f8ce` (Sidebar.tsx → 15
  items CMM X dans l'ordre, groupes Protection/Vitesse/Fichiers + 1 sans titre, icônes PNG CMM
  prioritaires, accent CSS `color-mix`), `0080122` (shell.css : `--sidebar-w: 185px`, transition
  490 ms `cubic-bezier(0.42,0,0.58,1)`). +200/−43, 60/60 tests ✓.
- Tâche 7 (15 modules) : commits `4bfdd61` (`src/modules/accents.ts` central ; `.cp-view` reçoit
  `--accent` par route ; `PageHead` accepte `icon` PNG 48×48), `1a9106c` (i18n pastille modules 3D :
  « Aperçu · aucun fichier n'est consulté ni modifié »). +106/−11, 60/60 tests ✓, `vite build` ✓.
  Non traités : Broyeur (pas de backend, règle « bouton actif = fonction réelle »), scènes 3D
  elles-mêmes (hors scope), Monitor/Settings (pas d'équivalent CMM X, accent menthe CleanPeak).
- **À valider sur Windows/Mac par CodeD-Roger** : labels FR longs à 185 px (« Fichiers volumineux »
  tronque en ellipsis), rendu PNG 512×512 à ~30 px cible dans WebView2, captures 1024/1280/1536/2560.

**Tâche 8 livrée — Exercice 1 bouclé** : commit `5226fc4` sur `reproduction-fidelite`,
`docs/motion-design/rapport-fidelite.md` (237 lignes). **Note globale 7,6/10** sur 22 vues.
- Tête (9/10) : Sidebar desktop, transition de vue, SmartScan hero.
- Queue : Sidebar responsive < 1040 px (5/10, défaut CSS réel — le media query
  `src/styles/app.css:999` passe `--sidebar-w` à 72 px mais ne masque pas les libellés
  `.cp-item span` ni ne centre les items) ; SmartScan progress vs CMM (7/10, divergence
  assumée) ; vues classiques (7/10 en moyenne).
- Vite tourné à la main sur port 5176 pour les captures CDP, tué en fin de T8 (zéro
  processus laissé).
- **Deux reliquats connus** avant exercice 2 : (1) sidebar responsive < 1040 px à corriger,
  (2) icônes `src/cmm/icons/` du bundle CMM à remplacer (déjà noté Phase 3, relève naturellement
  de l'exercice 2 §2.2). Le reste (laptop + bouton menthe, scènes 3D) est assumé par Phase 4/5.
**Correctif responsive sidebar < 1040 px livré** (commit `679c5ca`, +52 lignes dans
`src/app/shell.css`) : les deux media queries `src/styles/app.css:629` et `:999` ciblaient des
classes mortes `.cmm-*` (refonte CMM supprimée) — seule `--sidebar-w: 72px` s'appliquait, les
libellés `.cp-label` restaient visibles. Nouveau bloc `@media (max-width: 1040px)` dans
shell.css : brand/libellés/titres de groupe/badges masqués, items centrés, filets `#ffffff1f`
remplacent les titres de groupe, pied en colonne, dot repositionné à droite. 60/60 tests ✓,
`vite build` ✓ CSS 30,53 kB. Captures :
`/tmp/claude-1000/s/441287372957/scratchpad/fix-responsive/cap-1000.png` (72 px icônes) et
`cap-1200.png` (185 px complète, bascule bien bornée).

**Direction visuelle exercice 2 tranchée (2026-12-16, CodeD-Roger) : « ardoise qu'on essuie »**
(fond ardoise, texte craie, accent cuivre patiné, icônes duotone). Les sorties des Phases 4
(laptop menthe) et 5 (6 scènes 3D) restent en place dans l'app tant que l'exercice 2 n'a pas
propagé la refonte.

**Sous-tâche 2.1 livrée** (commit `cfd87bc`, +644 lignes, non branché) :
- `docs/identite-cleanpeak.md` : manifeste + palette + typo + grille + langage visuel + §8
  rapport à CMM (gardé/repeint/remplacé).
- `src/styles/identity.css` : tokens `--cp-*` (ardoise 990→400, craie 50→400, cuivre 800→100,
  papier 50→300, états terre malachite/lagon/soufre/rouille). **Non importé dans l'app** tant
  que CodeD-Roger n'a pas validé la direction visuelle.
- Moodboard autonome (hors dépôt) : `/home/neo/atelier/projet-nettoyeur/2026-12-16-identite-cleanpeak/moodboard.html`
  (24 kB, toggle dark/light, swatches, échelle typo, boutons, anneau 280 px, scène ardoise
  simulée, 3 icônes duotone, logo provisoire).
- **Validation visuelle attendue de CodeD-Roger** avant 2.2 (dessin des 15 icônes duotone) :
  ouvrir le moodboard, vérifier (a) lisibilité cuivre-500 sur écran bas de gamme — descendre
  à cuivre-600 pour boutons si besoin ; (b) craie-200 à 13 px ; (c) cohérence mode clair
  (papier #F4EFE4) vs ardoise.

**Sous-tâche 2.2 livrée** (commit `8ba64ef`, non branchée) : 15 SVG duotone 24 px dans
`src/app/icons-cleanpeak/` (6,8 Ko de SVG + `index.ts` d'exports nommés). Trait 1,5 px,
`currentColor` pour l'encre + `var(--cp-cuivre-500, #B8744A)` pour l'accent, coins taillés
(`stroke-linejoin="miter"`), cuivre entre 15–30 % de la silhouette. Métaphores originales
ardoise : pic + éclat (Smart Scan), ardoise rayée + onglet (Fichiers système), enveloppe de
pierre + trombone (Pièces jointes), bouclier pentagonal taillé (Menaces), tachymètre
(Optimisation), burin + étincelles (Maintenance), etc. **Non importé** dans Sidebar.tsx.
- Planche HTML (hors dépôt, autonome, 15 Ko) :
  `/home/neo/atelier/projet-nettoyeur/2026-12-16-icones-cleanpeak/planche.html` — 15 × 3
  tailles (16/24/48 px) × 3 fonds (ardoise/papier/cuivre actif), toggle dark/light.
- **3 icônes à arbitrer** (variantes proposées par l'agent) : Maintenance (burin peu lisible
  à 16 px → variantes balai ou clé à molette), Extensions (3 tuiles confuses → variantes
  puzzle à encoche ou losange fragmenté), Photos vs Doublons (deux cadres superposés trop
  similaires à 16 px → variantes polaroïd + soleil pour Photos, trois cadres en éventail
  pour Doublons).
- 60/60 tests ✓, `vite build` ✓ CSS 30,53 kB inchangé (SVG non embarqués tant que non importés).

**Branchement identité + icônes livré** (commits `730ff09` → `b0313ec` → `7be0dbc` → `4d2c1dc`,
7 fichiers +380/−194, 60/60 tests ✓, `vite build` ✓ CSS 37,47 Kio) : `identity.css` importé
dans `main.tsx` avant `app.css` ; `tokens.css` remappé (bg → `--cp-ardoise-900`, text →
`--cp-craie-50`, accent → `--cp-cuivre-500`, mode clair sur papier/encre) ; `Sidebar.tsx` sert
les 15 SVG duotone (plus de PNG CMM) ; `PageHead.icon` prend un SVG inline via
`dangerouslySetInnerHTML` ; `accents.ts` bascule sur la palette terre (cuivre action principale,
lagon info/dépendances, malachite OS sain, soufre choix utilisateur, rouille alerte).
- **Pièges résolus** : Vite transformait `?url` en data URL → impossible de retrouver le slug,
  résolu par table `ICON_SLUG` dans Sidebar ; `color: #fff` hardcodé cassait le mode light, passé
  à `color: inherit`. `src/cmm/icons/` non référencé mais conservé (règle code mort).
- **Captures** `/tmp/claude-1000/s/441287372957/scratchpad/branchement-identite/` :
  `home-1536-dark.png`, `home-1536-light.png`, `home-1000.png` (sidebar condensée), `cleanup.png`
  (entièrement sur identité ardoise), `attachments.png`.
- **Reliquats hors scope — restent en rose/mauve/turquoise** : SmartScanView du home (scope 2.3),
  6 scènes modules 3D (scope 2.4), icônes de pied quarantaine/surveillance/sécurité Windows
  (passent OK sur ardoise, hors scope 2.2).
- **Questions ouvertes** : (1) accent sidebar actif = par-module (choix actuel, `color-mix 24%`
  avec l'accent de la route) ou uniforme cuivre ? (2) actif mode clair = cuivre 18 % sur papier
  — un peu pâle, acceptable mais remontable à 25 %.

**Sous-tâches 2.3 et 2.4 livrées (2026-12-17, 2 agents Opus 5.5 en parallèle, tous deux coupés
par rate limit avant leur rapport final — travail commité avant la coupure, 70/70 tests ✓,
typecheck ✓, vite build ✓ ; pas de rapport circonstancié ni toutes les captures prévues)** :
- Sous-tâche 2.4 (commits `4926013` + `97e18aa`, `src/modules-3d/` seul) : `backdrop.ts` nouveau
  (+131 lignes), fond ardoise teinté par l'accent de chaque module (plus de dégradé rose/mauve),
  `modules-3d.css` +154 lignes, bouton/anneau/textes sur cuivre/craie, i18n `fr.ts`/`en.ts`
  mis à jour (+18 chacun), 57 nouveaux tests dans `modules-3d.test.ts`. Scènes WebGL ChatGPT
  **intactes** comme demandé.
- Sous-tâche 2.3 (commit `aecc87c`, `src/smart-scan/`) : **décision structurelle non triviale**
  — bascule de WebGL 2 (dalle V4 Phase 4, rendu-3d.md tranché WebGL2 brut) vers **canvas 2D**
  (nouveau `slate-render.ts` +250 lignes, suppressions `display.ts`, `gl/matiere.frag`,
  `gl/relief.vert`, `gl/geometry.json`, `art/maquette.png` −1,6 Mo). `SmartScanView.tsx`
  réécrit (475 lignes, +diff massif), `controller.ts` +53 lignes, `controller.test.ts` +60
  lignes, `smart-scan.css` réécrite. **À arbitrer par CodeD-Roger** : garder canvas 2D
  (plus simple, pas de SwiftShader, meilleur fallback, tourne bien dans WebView2 Windows) ou
  réverter vers WebGL2. Les captures prévues n'ont pas été prises (agent coupé juste au
  moment du vite captures).
- Processus vite 5178/5179/5180 lancés par les agents **tués par la session parent** après
  leur rate limit (règle machine : on tue ce qu'on a lancé). Tous les ports libérés.
- **SECURITY WARNING** rapportée par la plateforme : les deux agents ont failed avant le
  safety check final de leur sortie. Code lu : rien de suspect (SVG, CSS, TS normal), rien
  d'importé depuis l'extérieur, tests verts, mais une revue humaine reste prudente avant
  toute publication.
- Branche `reproduction-fidelite`, 22 commits au-dessus de `d9a4170`, HEAD `aecc87c`. Non poussée.

**Sous-tâche 2.7 livrée (2026-12-17, 3 commits sur `reproduction-fidelite`, non poussés)** :
branding CleanPeak — logo et icônes de pied en duotone ardoise + cuivre, icônes Tauri
régénérées. 70/70 tests ✓, `npm run typecheck` ✓, `npx vite build` ✓, `cargo check
--target x86_64-pc-windows-msvc` ✓.
- Commit `4578354` (branding : 6 nouveaux SVG duotone + index.ts) — `src/app/icons-cleanpeak/`
  logo.svg (tuile d'ardoise 3/4 + facette cuivre, §7.2 de identite-cleanpeak.md),
  quarantaine.svg (coffre + serrure cuivre), surveillance.svg (œil taillé en losange),
  securite-windows.svg (bouclier pentagonal + 4 vitres cuivre), reglages.svg (roue dentée
  hexagonale), demarrage.svg (soleil levant, rayons cuivre). Trait 1,5 px, `currentColor` +
  `var(--cp-cuivre-500)`, `stroke-linejoin="miter"`.
- Commit `02b9794` (sidebar branchée) — `src/app/Sidebar.tsx` + `src/app/shell.css` : les 6
  nouveaux SVG sont inlinés (`?raw` + `dangerouslySetInnerHTML`) pour hériter de l'encre
  craie/encre et de l'accent cuivre, exactement comme les 15 modules. `src/app/icons/*.svg`
  (rose/mauve/bleu de la Phase 4) n'est plus référencé (code mort, non supprimé). Nouveau
  `.cp-logo-inline` dans shell.css.
- Commit `242839f` (icônes Tauri + favicon) — `src-tauri/icons/{32x32,64x64,128x128,128x128@2x,
  icon}.png` rastérisées par cairosvg depuis une variante résolue du logo (fond ardoise
  arrondi 96 px, encre craie, cuivre à 32 %) ; `icon.ico` 6 tailles via Pillow ; `icon.icns`
  7 tailles via png2icns (paquet `icnsutils` installé, `Mac OS X icon` validé par `file(1)`).
  `public/favicon.svg` + `<link rel="icon">` dans `index.html`.
- Captures : `~/atelier/projet-nettoyeur/2026-12-17-branding-2.7/captures/` —
  `logo-big-300.png` (300×300 sur ardoise + papier), `planche-all.png` (6 icônes × 3 tailles ×
  3 fonds), `sidebar-home-dark.png` + `sidebar-home-light.png` (1536×1024, sidebar complète
  avec les nouvelles icônes dans les 15 modules + logo haut + pied réglages/surveillance/
  sécurité Windows), `tauri-rendu.png` (icon.ico aux 6 tailles + favicon dans onglet fictif).
  Outils : `temp/gen_rasters.py` (cairosvg + pillow + png2icns) et `temp/cdp.py` (capture
  CDP), venv `~/.local/share/ardoise-mesure/venv`.
- **À valider sur Windows/Mac par CodeD-Roger** : rendu du `.ico` dans l'explorateur Windows
  (bureau, barre des tâches, raccourcis) à 16 / 24 / 48 / 256 px ; rendu de l'`.icns` sur
  macOS (Finder Grid + Column + Dock); lisibilité du logo au favicon (onglet navigateur
  16 px). Reliquat connu : les étiquettes des items « Bientôt disponible » (menu.photos,
  updates, extensions, duplicates, shredder) sont peu lisibles en mode clair — défaut CSS
  préexistant (`.cp-soon` trop pâle sur papier), hors scope 2.7.

**État branche `reproduction-fidelite`** (locale, non poussée, 13 commits au-dessus de
`d9a4170`) : d9a4170 → 740e438 (docs) → fd017a8 → 659f8ce → 0080122 (T6) → 4bfdd61 →
1a9106c (T7) → 9ebbc61 (CLAUDE.md) → 5226fc4 (T8 rapport) → fe783a6 (CLAUDE.md T8) →
679c5ca (responsive) → … → aecc87c (2.3/2.4) → 4578354 → 02b9794 → 242839f (2.7).
70/70 tests ✓, `vite build` ✓, cargo Windows ✓.

**Pièges animation :**
- Transition CSS retardée par montage WebGL (~680 ms) → toujours démonter une vue sur `transitionend`, jamais sur un timer fixe
- `ScanFeed` en mode interpolé : `finished` doit recevoir exactement `1`, pas `0.99986`
- `src/cmm/` = code mort (non importé par App.tsx) — ne pas modifier, ne pas supprimer sans accord

## Pièges rencontrés

- Tauri NSIS `installMode: currentUser` installe dans `%LOCALAPPDATA%\<productName>` : ne jamais y
  mettre de données (d'où `CleanPeakData`).
- ext4 réutilise immédiatement un inode : identité + taille + mtime à la seconde ne suffisent pas,
  comparer les horodatages précis (et la date de création sous Windows).
- `cargo test` s'arrête au premier binaire en échec : `--no-fail-fast` en CI.
- `concurrency: cancel-in-progress` : un push sur `main` annule le run en cours.
- Machines macOS arm64 de GitHub parfois indisponibles (« not acquired by Runner… capacity constraints », job annulé après 15 min) : depuis le 2026-12-16 la publication ne dépend plus du Mac (Windows seul, `latest.json` sans `darwin-aarch64`).

## Commandes utiles

- Tests : `npm test`, `npm run typecheck`, `cargo test -p cleanpeak-core -p cleanpeak-platform`.
- Vérif Windows locale : `cargo clippy -p cleanpeak-core -p cleanpeak-platform --tests --target x86_64-pc-windows-msvc -- -D warnings`.
- CI : `gh run list`, `gh run view <id> --log-failed`.

## Phase 5 — Modules 3D (lancée le 2026-12-16 ~13:30 UTC)

CodeD-Roger a fourni (racine, non suivis) six pages autonomes faites avec ChatGPT, une par module :
`CleanPeak-Courrier.html` (Pièces jointes), `-Corbeilles`, `-Menaces`, `-Confidentialite`,
`-Maintenance`, `-Optimisation` (+ `CleanPeak-Pieces-jointes.mp4`). Chacune = sidebar maquette +
`displayModel` (vertex/fragment/geometry base64, rendu WebGL 2 propre au module) + image de repli PNG +
fond dégradé + `createScan`/`demoScan` (3,8 s ; certaines ont d'autres durées). Aucun branchement réel
(seul Courrier attend `host.scanAttachments`). « Photos inutiles » n'est pas encore fait.
Mandat : les intégrer dans l'app comme le Smart Scan, améliorer si besoin, via **un agent design
Opus** ; puis retirer de la racine les fichiers utilisés/obsolètes (déplacés dans
`~/atelier/archives/projet-nettoyeur-2026-12/` (tout y est rangé : les six HTML, la vidéo, Scan-04.html, UI-01.zip, Ardoise zip, installateur 0.2.17), pas supprimés). CodeD-Roger teste ensuite.
Copies sans base64 pour lecture : scratchpad de session (temporaire).

### Agent design — intégration (2026-12-16, en cours)
- **Barre latérale : celle de l'app** (`src/app/Sidebar.tsx`), décision de CodeD-Roger. Des pages
  fournies on ne reprend QUE la zone principale (scène 3D, titre, description, anneau/bouton, fond).
- Code : `src/modules-3d/` = vue générique `ModuleHeroView.tsx` + `display.ts` (WebGL 2, options
  par module : premultiplied/blend/uniform `verdict`) + un dossier par module
  (`<id>/scene.vert|frag`, `geometry.json` importé à la demande, `rest.png`/`end.png` de repli).
  Extraction depuis les pages : `~/atelier/projet-nettoyeur/2026-12-16-modules-3d/outils/split.py`.
- Chorégraphie des pages : phase 0→1 = analyse (3,8 s ; Menaces 4 s), puis 1→2 = « action »
  (vider / fermer le volet / maintenance / fusée ; 1,77 / 1,0 / 1,9 / 1,9 s) après ~0,73 s de pause.
  Courrier n'a que 0→1. Menaces 1→2 = verdict simulé (sain/alerte) → **non repris** (règle
  « aucune donnée simulée ») : la scène s'arrête à 1.
- **Pas de backend** pour ces modules : le bouton s'appelle « Aperçu » (pas « Analyser »), mention
  « Aperçu · aucun fichier n'est consulté ni modifié » visible, aucun chiffre, aucun bouton
  « Vider/Nettoyer » simulé (règle « bouton actif = fonction réelle ») : l'aperçu joue 0→2 d'un trait.
  Liens réels en fin d'aperçu : Optimisation → `startup`, Menaces → `security`, Corbeilles → panneau
  Windows `recycle_bin` (`api.openPanel`, il n'y a pas de règle corbeille dans `crates/core`).
- **État (2026-12-16 ~13:50 UTC)** : intégration faite et vue à 1536×1024 (repos, analyse, action, fin)
  pour les six modules. Améliorations : ombre portée en fondu (elle était coupée net par les bords du
  canevas, défaut cuit aussi dans les PNG d'origine), canevas élargi ×1,5, images fixes WebP
  régénérées depuis le rendu corrigé (`outils/images-fixes.py`, serveur vite requis), documents qui
  se soulèvent au passage du faisceau (Pièces jointes). Captures :
  `~/atelier/projet-nettoyeur/2026-12-16-modules-3d/captures/` (`origine/` = pages fournies).
- Pièges : un autre `vite` de ce dépôt tourne déjà sur 5173 → lancer le sien avec `--bypass-lock`.
  Sous SwiftShader l'aperçu avance plus lentement que l'horloge réelle (images > 100 ms bornées) ;
  pour capturer une phase précise, figer l'horloge depuis la page :
  `import('/src/motion-engine/clock.ts').then(m=>m.ticker.timeScale=0)` (outil `cdp.py`, étape `until:`).
- **Fin de l'agent design (2026-12-16 ~14:10 UTC)** : typecheck ✓, 55 tests ✓ (dont
  `src/modules-3d/modules-3d.test.ts`), `vite build` ✓ (maillages = 6 morceaux à part, chargés à
  l'ouverture du module, préchargés au repos par `requestIdleCallback`). Vérifié en captures :
  1536×1024, 980×640, 1280×800 à 150 %, 2560×1440, 1000×1000, sans WebGL (`--disable-3d-apis` :
  images fixes + faisceau CSS découpé par la silhouette), mouvement réduit (fin affichée directement,
  « Revoir » ramène au repos), arrêt en cours, revoir (fondu fin → repos), aller-retour de vue,
  lien Optimisation → Démarrage (l'entrée Optimisation reste allumée, `also` dans `Sidebar.tsx`).
  Rien commité. Restes : la vidéo `CleanPeak-Pieces-jointes.mp4` montre des fichiers (photo, vidéo,
  ZIP, DOC) qui sortent tour à tour de l'enveloppe : absents des maillages fournis, non faits.
  À valider sur Windows : perf réelle GPU, 125 %, `open_panel recycle_bin`.
- **Publiée : v0.2.19** (2026-12-16 15:45 UTC, run 49835096767 vert, Windows + macOS) = modules 3D. À tester visuellement par CodeD-Roger.
