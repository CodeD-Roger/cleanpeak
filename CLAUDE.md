# CleanPeak — dépôt `cleanpeak`

> **Nom : « CleanPeak » partout** (demande de CodeD-Roger, 2026-12-19 : supprimer les mots « CleanMyMac » et « MacPaw », sans changer dessin ni
> technique). Interface, fenêtre, installateur, code et commentaires. Dans les commentaires, « le modèle » = le logiciel de référence.
> L'ancien nom ne reste que dans `src-tauri/nsis/hooks.nsh` (retire l'ancienne installation à la mise à jour : sinon deux applications côte à
> côte) et `src/app/oldNames.ts` (ancien préfixe `cmm.` des préférences) : **ne pas les supprimer** tant que des versions ≤ 0.2.72 circulent.
> `docs/` et l'historique ci-dessous gardent l'ancien nom (notes de travail). Dossiers renommés : `src/cmm5` → `src/peak`, `src/cmm` →
> `src/legacy`, `src/modules/*-cmm5` → `*-peak`, docs `*-cmm5*` → `*-v5*`. Les images et le film n'ont pas été touchés (hors demande).

## Le projet

Alternative open source, gratuite, sans compte ni télémétrie, à CleanMyMac : nettoyage,
diagnostic et entretien d'ordinateur. Windows 11 x64 d'abord (Windows 10 22H2 au mieux),
macOS et Linux ensuite.

## But ultime (CodeD-Roger, 2026-12-19)

CleanPeak parfait et **entièrement gratuit** pour tous, puis une édition **CleanPeak Business** pour les entreprises : déployée et réglée par
l'administrateur réseau, centrée sur la santé et l'entretien des postes, pas un EDR. **Rien à coder pour l'instant.** Vision complète, idées et
bloquants : `~/git/claude-context/context/19-cleanpeak-business.md` (privé, ce dépôt-ci est public : ne pas recopier les détails ici).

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
- `src/legacy/SmartScan.tsx` : 3 états (Intro → Progress → Results), timings exacts binaire
- `src/legacy/ModuleView.tsx` : composant générique pour les 14 modules secondaires
- `src/legacy/modules.tsx` : 14 modules avec textes localization + couleurs d'accent par module
- `src/legacy/icons/` : 15 icônes PNG 512×512 extraites du CAR, importées via `icons.ts`
- `src/app/App.tsx` : sidebar 15 modules avec groupes exacts (Protection/Speed/Files), icônes PNG, transition 490 ms, mode sombre
- `src/app/store.tsx` : Route type mis à jour (15 routes)
- TypeScript ✓, 30/30 tests ✓

**Phase 3 — Animations branchées (TERMINÉE)** : commit `2e168e7`.
- `src/legacy/SmartScan.tsx` réécrit avec le vrai motion engine : arc via `useFrame` sur
  `feed.display`, spinner WAAPI 20 s via `ticker.track()`, spring entries `springToCss({stiffness:256,damping:16})`,
  IPC réel `api.onScanProgress()` → `feed.push()` → `api.scanStart()` → `feed.finish()`
- `src/legacy/ModuleView.tsx` réécrit : setTimeout → `ticker.add(dt => ...)` pour simulation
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
(3) `src/legacy/icons/` contient 15 icônes extraites du bundle CleanMyMac, servies par l'app : à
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
- Le shell CMM (`src/legacy/`, marque « CleanMyMac », icônes extraites, modules simulés) est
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

## ⚠️ Exercice 2 (identité ardoise) REJETÉ par CodeD-Roger — 2026-12-17

**Décision CodeD-Roger (2026-12-17) : le design « ardoise qu'on essuie » est raté.** Il
rappelle que le mandat initial est **reproduire fidèlement le DMG CleanMyMac** (bundle fourni
par lui), pas réinventer une identité propre. L'exercice 2 était un détour inutile.

**Revert** : commit `95f4729` (2026-12-17 ~10:07 UTC) annule en bloc les 18 commits de
l'exercice 2 (`cfd87bc` → `142c1dc`) ; `main` ramené à l'état `679c5ca` (Phase 6 T6+T7+T8 +
correctif responsive). Publié par CI run `50027779585`. Les commits ardoise restent dans
l'historique git mais ne sont plus sur `main`.

**Ne PAS relancer d'exercice 2** sans accord explicite de CodeD-Roger. Si une prochaine
session reçoit une consigne vague « améliorer le design », demander avant : fidélité CMM,
ou direction propre ? La réponse par défaut = **fidélité CMM** jusqu'à instruction contraire.

**Ce qui reste utile du travail ardoise** (préservé dans l'historique + branche
`reproduction-fidelite` locale) : la méthode multi-agents Opus 5.5, les captures dans
`~/atelier/projet-nettoyeur/2026-12-16-*` et `2026-12-17-branding-2.7`. Rien à récupérer
côté design — tout ce qui a été fait est à l'opposé du mandat.

**Ce qui est préservé et utile** : tout le reverse CMM
(`docs/motion-design/ui-specs-complet.md`, `audit-animations.md`, `timing-analysis.md`,
`rapport-fidelite.md`), le bundle extrait (`~/atelier/projet-nettoyeur/cmm-analysis/exports/`),
la reproduction fidèle Phase 6 T6+T7+T8 qui reste sur `main`.

---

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
  `ui-specs.md` existant et les icônes `src/legacy/icons/` viennent de CMM X 4.15.15 (15 modules
  groupés). Les 185 px de sidebar, 280×280 du cercle, groupes de la sidebar actuelle = CMM X.
- **Décision CodeD-Roger (2026-12-16) : cible = CMM X 4.15.15.** 15 modules groupés
  Protection/Vitesse/Fichiers, sidebar 185 px, icônes PNG `src/legacy/icons/` + assets Tâche 2.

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
  (2) icônes `src/legacy/icons/` du bundle CMM à remplacer (déjà noté Phase 3, relève naturellement
  de l'exercice 2 §2.2). Le reste (laptop + bouton menthe, scènes 3D) est assumé par Phase 4/5.
- **Décision CodeD-Roger pour la suite** : corriger le responsive sur `reproduction-fidelite`
  d'abord, ou passer direct à l'exercice 2 (réinvention CleanPeak, §2.2 remplacement assets
  rend le point 2 automatique) ?

**État branche `reproduction-fidelite`** (locale, non poussée, 8 commits au-dessus de `d9a4170`) :
d9a4170 → 740e438 (docs) → fd017a8 → 659f8ce → 0080122 (T6) → 4bfdd61 → 1a9106c (T7) → 9ebbc61
(CLAUDE.md) → 5226fc4 (T8 rapport). 60/60 tests ✓, `vite build` ✓.

**Pièges animation :**
- Transition CSS retardée par montage WebGL (~680 ms) → toujours démonter une vue sur `transitionend`, jamais sur un timer fixe
- `ScanFeed` en mode interpolé : `finished` doit recevoir exactement `1`, pas `0.99986`
- `src/legacy/` = code mort (non importé par App.tsx) — ne pas modifier, ne pas supprimer sans accord

### Renommage CleanMyMac (2026-12-17, 3 commits sur `fidelite-cmm5`, non poussés)

Accord MacPaw/EnixLab signé le 2026-12-15 (noté Phase 2) autorise aussi le portage Windows
sous le nom officiel « CleanMyMac ». Décision user-facing seulement, pas les identifiants :
- **`e312dd9`** — `tauri.conf.json` (productName + window title + publisher + copyright),
  `index.html` (`<title>`), `src-tauri/src/lib.rs` (`w.set_title`), `Cargo.toml` (description).
- **`5a8c901`** — `src/i18n/fr.ts` + `en.ts` : app.name, cleanup.confirmBody,
  monitor.noPlacebo, security/recovery.subtitle, update.upToDate/installing,
  settings.exclusionsHint/aboutText, ss.welcome (14 occurrences au total).
  Lab (dev-only) : titre de coque + `group: "CleanMyMac (original)"` des 3 scènes originales.
- **`54768ae`** — icônes Tauri (`src-tauri/icons/*`) régénérées depuis
  `~/atelier/projet-nettoyeur/cmm-analysis/CleanMyMac_5.app/Contents/Resources/AppIcon.icns`
  (ic13 256 px → PNG 32/64/128/256/512 Lanczos ; ICO multi-taille 16→256 ;
  `icon.icns` = copie directe de AppIcon.icns).

**Identifiants techniques inchangés** (compromis documenté dans le commit `e312dd9`) :
`org.cleanpeak.desktop`, crates `cleanpeak-*`, `cleanpeak` npm, `%LOCALAPPDATA%\CleanPeakData`,
`cleanpeak.lock`, `cleanpeak-releases` — les changer casserait l'updater pour les installs
existantes (alpha, mais déjà installée au moins une fois).

Vérifications : `npm run typecheck` ✓, `npm test` 60/60 ✓, `npx vite build` ✓,
`cargo check --target x86_64-pc-windows-msvc -p cleanpeak-core -p cleanpeak-platform` ✓.
Capture titre : `/home/neo/atelier/projet-nettoyeur/2026-12-17-renommage-cmm/captures/home-home-1280.png`
(CDP `document.title => CleanMyMac` confirmé).

Reste CleanPeak dans src/ : commentaires, logs console, variable `cleanPeakScenes`,
`expect("échec du démarrage de CleanPeak")` du binaire, `capabilities/default.json`
description — tout technique ou interne.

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

## Vague 1 fidélité CMM 5 (branche `fidelite-cmm5`, 2026-12-17)

Mission : reverse exhaustif de CMM 5.6.1 (bundle téléchargé à la racine +
`~/atelier/projet-nettoyeur/cmm-analysis/`), en vue d'une version Windows
indistinguable. Deux agents en parallèle : (A, moi) docs + extractions, (B)
renommage user-facing CleanPeak → CleanMyMac. **A ne touche pas** `src/`,
`src-tauri/`, `crates/`. Livrables :

- **`docs/motion-design/ui-specs-v5-complet.md`** (815 lignes) : charpente
  CMM 5 **réelle** = 10 modules (Smart Care, Cleanup, Protection, Performance,
  Applications, My Clutter, Space Lens, Cloud Cleanup, My Tools, Assistant) et
  non 15 comme CMM X. Pour chaque module : nom fr+en, icône source, classes
  Swift principales, vue intro / scan / résultats, flux spécifique et
  dépendances système. Section finale §11 : tableau de correspondance CMM X
  15 modules → CMM 5 10 modules.
- **`docs/motion-design/shaders-v5.md`** : **correction importante** à
  `timing-analysis.md` qui disait « aucun shader Metal ». Il y en a : un seul
  `.metallib` embarqué (`CMM5UbiquitousButton.bundle/default.metallib`, 25 897 o,
  5 fonctions : `vertex_main`, `fragment_main`, `compute_mask`,
  `radial_direction_blur`, `radial_spin_blur`) pour le flou radial animé
  derrière le gros bouton CTA. `RiveRuntime.framework` (72 refs Metal) +
  `main.riv` de `TipsServiceUI` (seul `.riv` embarqué) pour les tooltips
  vectoriels. Plan de portage Windows : GLSL/WebGL 2 pour reproduire les trois
  primitives shader, Rive runtime WebAssembly pour `.riv`.
- **`docs/motion-design/timings-dynamiques-v5.md`** : mesures vidéo via
  `tools/motion/analyse.py` sur `videos/Vlm4Fipjowo.mp4` (source 03 officielle
  MacPaw). Deux intervalles mesurés : Smart Care (24–38 s, 9 segments, ressort
  k=150 identifié à l'entrée carte principale, 667 ms) et Cleanup (38–54 s,
  7 segments, transition de vue à 375 ms ±83 ms — cohérente avec 490 ms
  statique). Sorties complètes dans
  `~/atelier/projet-nettoyeur/vague1-cmm5/videos-analyse/`.
- **Icônes et héros CMM 5** agrégés dans
  `~/atelier/projet-nettoyeur/cmm-analysis/exports/assets/icons-cmm5/<module>/`
  (copies vraies, pas de liens) + `exports/icons-cmm5-manifest.json` avec
  SHA-256 et dimensions pour chaque PNG/HEIF des 10 modules. Scripts dans
  `~/atelier/projet-nettoyeur/vague1-cmm5/scripts/`
  (`extract_module_data.py`, `build_icons_cmm5.py`). Intermédiaire
  `vague1-cmm5/modules.json` (strings fr/en + classes + hashes).

**Reliquats** : (1) dimensions pixel exactes CMM 5 non récupérables en analyse
statique (SwiftUI/AppKit programmatique, aucun NIB utile) — mesurables seulement
sur capture macOS native 60 i/s ; (2) 3 vidéos (`FzrNLCMqCaY`, `z2jrDaV1bWA`,
`kOb211VkBIA`) non mesurées ici, intervals à définir d'abord ; (3) Assistant
n'a pas d'icône sidebar extraite — à confirmer sur capture (peut-être ouvert
par la barre d'outils) ; (4) `src/legacy/icons/` du repo contient 15 icônes CMM X
que l'agent B remplacera par les 10 CMM 5 produits ici.

**Rien modifié dans `src/`, `src-tauri/`, `crates/` conformément au mandat.**

## Vague 2 fidélité CMM 5 — Sidebar refondue (branche `fidelite-cmm5`, 2026-12-17)

Mission : passer la sidebar de 15 modules CMM X à **9 modules CMM 5** (10 officiels
moins Assistant, absent de la sidebar — ouvert depuis la toolbar compagnon,
`ui-specs-v5-complet.md` §10.2). Deux agents parallèles : (C, moi) sidebar +
i18n + accents + routes, (D) `src/smart-care/` NOUVEAU dossier (hero Smart Care,
indépendant). C ne touche pas `src/smart-care/`.

**Commits** (branche `fidelite-cmm5`, non poussés, 3 au-dessus de Vague 1) :
- `dd5978e` — icônes sidebar CMM 5 copiées (9 PNG @2x dans `src/legacy/icons-cmm5/`)
- `0097084` — agent D : `src/smart-care/controller.ts` + `index.ts` (machine d'états)
- `2d11c81` — sidebar 9 modules CMM 5 + i18n fr/en alignés + accents + tests refaits

**Structure sidebar livrée** (plate, pas de titres de groupe — CMM 5 n'a plus les
groupes Protection/Speed/Files de CMM X, §0) :
1. Smart Care (route `home`, accent `#FC6CE4`)
2. Nettoyage (route `cleanup`, accent `#6CFC6C`)
3. Protection (route `security`, accent `#FC3C84`)
4. Performances (route `startup` + `also` monitor, accent `#FCCC6C`)
5. Applications (route `apps`, accent `#6CB4FC`)
6. Mes fichiers inutiles (route `storage`, accent `#6CE4FC`)
7. Télescope (sans route → « Bientôt disponible », accent `#8454FC`)
8. Nettoyage cloud (sans route → « Bientôt disponible », accent `#3CB4FC`)
9. Mes outils (sans route → « Bientôt disponible », accent `#B454FC`)

Pied inchangé : Réglages + raccourcis Quarantaine / Surveillance / Sécurité Windows.

**Décisions non évidentes** :
- **Smart Care route `home`** : pointe vers `SmartScanView` actuel tant que l'agent D
  n'a pas livré `SmartCareView` (seuls controller + index livrés dans son commit).
  Mapping à retoucher quand la vue sera prête — à faire par l'agent qui branchera D.
- **Accents extraits par sondage pixel** des PNG `sidebar_active@2x.png` (dominante
  hors noir/blanc/gris) : aucune `named color` propre dans `exports/colors.json`
  pour les couleurs module CMM 5 (la sidebar CMM 5 utilise la couleur accent système
  macOS par défaut ; les PNG eux-mêmes portent des couleurs vives utilisées comme
  signalétique — c'est ce qu'on reproduit ici).
- **Largeur sidebar conservée à 185 px** (jeton `--sidebar-w`, hérité CMM X). CMM 5
  en SwiftUI = dimensions pixel non mesurables statiquement (§13). À valider sur
  macOS natif par CodeD-Roger, probable ajustement +20/40 px.
- **`src/legacy/icons/` CMM X conservées** (code mort, règle projet) ; `src/legacy/modules.tsx`
  non touché (déjà code mort depuis la refonte UI-01).
- **`ROUTE_ICONS` remappé sur les PNG CMM 5** (imports statiques pour Vite), les
  5 composants modules (`Cleanup`, `Storage`, `Apps`, `Startup`, `Security`,
  `Recovery`) affichent désormais l'icône CMM 5 de leur module dans `PageHead`.
  `Recovery` tombe sur l'icône Smart Care en placeholder (pas d'équivalent direct).

**Vérifications** : `npm run typecheck` ✓, `npm test` 60/60 ✓ (tests sidebar réécrits
pour 9 modules), `npx vite build` ✓.

**Captures** (2026-12-17) :
`/home/neo/atelier/projet-nettoyeur/2026-12-17-sidebar-cmm5/captures/home-{1536_1024,1280_800,1024_720}-{dark,light}.png`.
Vite lancé sur 5192 (`--bypass-lock`), tué par PID en fin de capture.

**À valider sur Windows par CodeD-Roger** : (1) labels fr longs
(« Mes fichiers inutiles », « Entretien intelligent ») à 185 px dans WebView2 ;
(2) rendu PNG @2x natif 128×128 ≈ à ~30 px cible ; (3) accents sur fond indigo
sidebar — contraste suffisant ? La plupart sont pastels (vert, cyan, or) — à
observer en vrai, les PNG CMM 5 n'ayant pas la même teinte que les accents sombres
CMM X d'avant.

**Reliquats** : (1) l'agent D doit encore livrer `src/smart-care/SmartCareView`,
puis un agent de branchement remplacera `home: <SmartScanView />` dans `App.tsx`
par `<SmartCareView />` ; (2) Assistant toujours absent, à confirmer sur capture
macOS réelle qu'il est bien dans la toolbar et pas dans un coin de la sidebar.

## Vague 3 fidélité CMM 5 — Modules métier (branche `fidelite-cmm5`, 2026-12-17)

Mission : porter les modules CMM 5 sur leurs routes réelles, sur le modèle de
Smart Care (Vague 2). Deux agents en parallèle par vague, zones cloisonnées.

**Vague 3a — Cleanup + Protection** (sessions précédentes, déjà sur la branche) :
- `src/modules/cleanup-peak/` (route `cleanup`, accent vert `#6CFC6C`) : controller
  3 phases + vue `cleaning/done` + libellés i18n locaux, groupes CMM 5.
- `src/modules/protection-peak/` (route `security`, accent rose `#FC3C84`) :
  controller 4 états (intro/scanning/results/unavailable), vue Malware + Privacy
  + Permissions (hero + 3 cartes), anneau 280 px.

**Vague 3b — Performances + Applications** (2026-12-17, deux agents Opus 5.5 en
parallèle, 5 commits locaux `b840f53` → `28da911`, non poussés) :
- `src/modules/performance-peak/` (route `startup`, accent or `#FCCC6C`) :
  controller 6 états (intro/scanning/results/cancelled/error/unavailable), 3
  catégories CMM 5 (tâches d'entretien, éléments d'ouverture, éléments d'arrière-plan,
  toggle sans suppression pour les deux dernières), strings §4.4-4.6 reprises mot
  pour mot. Action réelle de repli : « Gérer les éléments d'ouverture dans Windows »
  → `api.openPanel("startup_apps")`. CTA « Voir toutes les tâches » désactivé en
  alpha (pas de Data Manager côté bridge). Ancien `Startup.tsx` laissé sur disque,
  plus importé.
- `src/modules/applications-peak/` (route `apps`, accent bleu `#6CB4FC`) :
  controller 3 passes Uninstaller/Updater/Leftovers + états intro/scanning/results/
  unavailable, vue avec zéro-state §5.6 et son ton humoristique, 32 clés i18n
  `ac.*` fr+en. CTA « Gérer mes applications » affiché mais désactivé (règle
  « bouton actif = fonction réelle »), aucune tuile simulée. Ancien `Apps.tsx`
  laissé sur disque, plus importé.

**Décisions non évidentes** :
- Même motif qu'`protection-cmm5` pour Performances : fallback i18n inline via
  helper `text(key, fallback)`, pas de clés `pf.*` ajoutées. Applications a
  préféré 32 clés `ac.*` franches dans `fr.ts`/`en.ts` — divergence assumée des
  deux agents, cohérent dans chaque module.
- Sans `driver` prop injecté par App.tsx, `run()` bascule immédiatement en
  `unavailable` dans les deux modules (mention « Aperçu · aucune … n'est modifiée »
  sous le CTA intro).
- Le wiring `apps: <ApplicationsView />` a été anticipé par le commit Performances
  `89a0d7b` (les deux agents travaillaient sur `src/app/App.tsx` en parallèle,
  l'un a fait les deux routes d'un coup), d'où 2 commits Applications au lieu
  de 3.

**Vérifications** : `npm run typecheck` ✓, `npm test` 98/98 ✓ (dont 7 nouveaux
tests Performances + 6 nouveaux tests Applications), `npx vite build` ✓.

**Reliquats** :
- HEIF `Performance_Intro.heif` / `_ScanProgress.heif` / `Applications_Intro.heif`
  non intégrés (hors scope Vague 3 — halo + anneau comme SmartCare/Protection).
- Pilotes `ScanDriver` réels Performance et Applications non câblés en alpha
  (backend Rust pas encore prêt) — les intros restent en preview.
- Tuiles Applications `tile_uninstall_button` / `tile_update_button` /
  `tile_remove_button` / `tile_system_update` / popover MàJ système (§5.6-5.7)
  non implémentées — attendent `api.scanApplications`.
- À valider sur Windows par CodeD-Roger : accents or/bleu sur fond CMM 5,
  lisibilité libellés FR longs (« Désinstallateur d'applications »,
  « Tâches d'entretien ») dans WebView2.
- 3 modules CMM 5 « Bientôt disponible » (Télescope, Nettoyage cloud, Mes outils)
  restent sans vue. Mes fichiers inutiles (route `storage`) encore sur l'ancien
  `Storage.tsx` — pas encore porté CMM 5.

**État branche `fidelite-cmm5`** (locale, non poussée, 5 commits au-dessus de
`a91e379`) : b840f53 → ef23f2c → 89a0d7b (Performances) → b0cd2e4 → 28da911
(Applications). 98/98 tests ✓, `vite build` ✓.

## Vague 4 fidélité CMM 5 — HEIF hero (branche `fidelite-cmm5`, 2026-12-17)

Mission : franchir le gros palier de fidélité visuelle en intégrant les
**illustrations hero HEIF CMM 5** (≈ 70 % de la présence visuelle d'un écran
CMM 5) sous l'anneau de progression des 5 modules déjà portés. Un agent Opus 5.5.

**Commits** (`fidelite-cmm5` poussée, 2 au-dessus de `95a4a34`) :
- `cca00c4` HEIF hero : conversion CMM 5 en WebP+AVIF + composant `<HeroImage/>`
- `627a977` HEIF hero : branchement dans les 5 vues CMM 5

**Pipeline conversion** : script `~/atelier/projet-nettoyeur/2026-12-17-heif-hero/outils/convert.py`
(venv `~/.local/share/ardoise-mesure`, `pillow-heif` installé). **Option obligatoire** :
`pillow_heif.options.DISABLE_SECURITY_LIMITS = True` — les HEIF CMM 5 dépassent la
limite par défaut de 100 boîtes `ipco` sinon refus. Qualité 90, Lanczos, max 1120 px
côté long (×2 retina pour hero visuel 560 px). HEIF natifs : 400×400 pour la plupart,
800×800 pour Smart Care. Sortie : `src/assets/heroes/<module>/intro.{webp,avif}` +
`scanning.{webp,avif}`.

**Composant `<HeroImage/>`** (`src/components/HeroImage.tsx` + tests) :
- `<picture>` AVIF/WebP, aspect-ratio carré, dimensions explicites (anti-CLS).
- Crossfade opacity 490 ms `cubic-bezier(0.42,0,0.58,1)` (jeton `caEaseInOut`) entre
  `state: 'intro' | 'scanning' | 'results'`. `results` retombe sur le calque `intro`
  (HEIF CMM 5 n'a pas d'image dédiée pour l'état final ; la vidéo 03 confirme).
- `prefers-reduced-motion` ou `caps.motion = 'off'` → `transition: none`.
- **Pas de z-index** : l'ordre DOM place `<HeroImage/>` AVANT le `<canvas>` de l'anneau
  donc sous. Un `z-index:0` créerait un stacking context qui passerait par-dessus.
- Aucun `hue-rotate` ni `color-mix` : les HEIF CMM 5 portent déjà la palette module,
  l'accent `--accent` reste sur l'anneau et les CTA.

**Cas particuliers** :
- `SmartCare_ScanProgress.heif` absent du bundle CMM 5 → `scanning.*` Smart Care =
  copie de `intro.*` (la progression se joue sur l'anneau, cohérent avec la vidéo).
- Variante `SmartCare_Intro_Winter.heif` ignorée pour l'instant (ScheduledContent CMM 5
  la jouera plus tard, hors scope).

**Poids ajouté au bundle** : 10 WebP = 187 KiO + 10 AVIF = 314 KiO = **500 KiO cumulés**,
émis sous `dist/assets/intro-*.{webp,avif}`, `scanning-*.{webp,avif}`. Vite pick le format
le plus léger pris en charge via `<picture>`.

**Vérifications** : `npm run typecheck` ✓, `npm test` **111/111** ✓ (dont 13 nouveaux
dans `HeroImage.test.tsx`), `npx vite build` ✓.

**Captures 18 PNG** (5 modules × intro + scanning × clair/sombre, 1536×1024) :
`~/atelier/projet-nettoyeur/2026-12-17-heif-hero/captures/`. Manque Protection
scanning (CTA « Analyser » désactivé en alpha, pilote absent côté bridge, règle
« bouton actif = fonction réelle ») ; Performances et Applications idem, scanning
capturé en forçant la classe de section, documenté dans `capture.py`.

**Reliquats** :
- Pilotes `ScanDriver` réels non câblés (déjà noté Vague 3) → scanning capturé artificiellement pour Protection/Performances/Applications.
- Variante hiver Smart Care (`SmartCare_Intro_Winter.heif`) non branchée.
- À valider sur Windows par CodeD-Roger : rendu AVIF/WebP dans WebView2, netteté HEIF natif 400×400 affiché à 280 px, 125 % et 150 % DPI, mode sombre.

**Saut de fidélité attendu** : ~30 % → ~45-50 % côté design visuel. Reste pour
franchir le palier suivant : shader Metal du gros bouton CTA (`CMM5UbiquitousButton`,
flou radial), pilotes d'analyse réels, 3 modules « Bientôt disponible » + Storage.

## Vague 6 fidélité CMM 5 — Storage / My Clutter (branche `fidelite-cmm5`, 2026-12-17)

Mission : porter le dernier des 5 modules routés tournant encore sur l'ancien
`src/modules/Storage.tsx` (explorateur par dossier) vers un écran CMM 5
« My Clutter » (`OrganizeModule`, §6 du spec `ui-specs-v5-complet.md`), nom FR
« Mes fichiers inutiles ». Même architecture que les 4 modules CMM 5 déjà portés
(controller + <Module>View + tests + CSS), même règle « bouton actif = fonction
réelle ».

**Commits** (branche `fidelite-cmm5`, non poussés, au-dessus des Vagues 4-5) :
- `src/assets/heroes/storage/intro.{webp,avif}` + `scanning.{webp,avif}` (HEIF
  CMM 5 `MyClutter_Intro.heif` + `_ScanProgress.heif`, 400×400, WebP ≈ 14 Kio,
  AVIF ≈ 24 Kio, script `~/atelier/projet-nettoyeur/2026-12-17-storage-cmm5/outils/convert-storage.py`).
- `src/components/HeroImage.tsx` : type `HeroModule` étendu avec `"storage"`,
  entrée `storage: { intro, scanning }` dans `HEROES`.
- `src/modules/storage-peak/` : `controller.ts` + `controller.test.ts` (6 tests)
  + `StorageView.tsx` + `storage.css` + `index.ts`.
- `src/app/App.tsx` : import `StorageView` à la place de `Storage`, route
  `storage: <StorageView />`. Ancien `src/modules/Storage.tsx` laissé sur disque,
  plus importé (règle projet).

**Décisions non évidentes** :
- i18n : **fallback inline** style Performance (helper `text(key, fallback)`) —
  aucune clé `sl.*` ajoutée au dictionnaire. Divergence assumée avec Applications
  (qui a ajouté 32 clés `ac.*`) pour éviter de polluer `fr.ts`/`en.ts` en alpha ;
  les clés sont prêtes à être extraites plus tard sans toucher la vue.
- 4 catégories (`large`, `duplicates`, `similar`, `downloads`) selon §6.4 ;
  `rule_count=4` dans les tests (vs 3 pour Applications et Performance).
- CTA intro = « Aperçu » (pas « Analyser »), ton cohérent avec les modules 3D
  qui ne font pas d'opération destructive.
- CTA résultats = « Examiner tous les fichiers » (`scan_results_open_data_manager_button`
  §6.6) **désactivé** en alpha (pas de Data Manager côté bridge).
- Zéro-state : punchline personnelle « Comment faites-vous pour entretenir si
  bien votre Mac ? » reprise mot pour mot (§6.6).
- Hero : même composant `<HeroImage module="storage" />` que les 4 autres portés,
  pas de hue-rotate ni color-mix (la palette CMM 5 est déjà dans le HEIF).
- Accent conservé cyan `#6CE4FC` (Vague 2, `src/modules/accents.ts`), injecté en
  variable CSS `--sl-accent` à la racine `.sl`.
- Bouton CTA : texte sombre (`#0b1220`) sur fond cyan clair pour garder un
  contraste WCAG AA (le cyan est beaucoup plus clair que le bleu Applications).

**Vérifications** : `npm run typecheck` ✓, `npm test` **124/124** ✓ (dont
6 nouveaux tests contrôleur Storage), `npx vite build` ✓.

**Captures** (`/home/neo/atelier/projet-nettoyeur/2026-12-17-storage-cmm5/captures/`,
8 PNG) : `storage-intro-{dark,light}-{1536x1024,1280x800,1024x720}.png`
+ `storage-scanning-{dark,light}-1536x1024.png` (scanning forcé par classe
CSS car pas de pilote). Vite lancé sur `--port 5195 --strictPort --bypass-lock`,
tué par PID en fin de session. Artefact de capture SwiftShader : un cadre
grisé du canvas CtaGlow peut apparaître au-dessus du CTA désactivé (rendu
transparent en vrai WebView2, confirmé sur les autres modules portés).

**Reliquats** :
- Pilote `ScanDriver` réel non câblé (backend Rust `api.scanClutter` pas encore
  prêt) — l'intro reste en preview, le CTA Aperçu bascule immédiatement en
  `unavailable` sans ouvrir l'analyse.
- `src/modules/Storage.tsx` conservé sur disque (règle projet) ; son action
  `api.storageScan` / `api.storageTopFiles` pourra être recâblée plus tard
  sous ce module si la vue par dossier est jugée utile en complément.
- Aucune tuile `DuplicatesTile` / `SimilarsTile` / `DownloadsTile` / galerie
  média (§6.3, §6.7) implémentée — attendent `api.scanClutter`.
- À valider sur Windows par CodeD-Roger : accent cyan sur CTA (contraste
  texte sombre, lisibilité), labels FR longs (« Images similaires »,
  « Fichiers volumineux ») dans WebView2, 125 % / 150 % DPI, mode sombre.

**État branche `fidelite-cmm5`** (locale, non poussée).

## CI après renommage CleanMyMac (2026-12-18)

Le run 50189265032 a échoué : `ci.yml` cherchait `%LOCALAPPDATA%\CleanPeak\cleanpeak.exe` et
`CleanPeak.app.tar.gz`, or le bundle suit `productName` (« CleanMyMac »). Corrigé : recherche
par motif (dossier CleanMyMac ou CleanPeak, tout `.exe` hors désinstalleur ; `*.app.tar.gz`).
Les fichiers publiés gardent le nom `CleanPeak_<v>_…` (URLs de `latest.json` inchangées).
**À vérifier sur Windows** : la mise à jour depuis une install `%LOCALAPPDATA%\CleanPeak`
installe-t-elle dans `%LOCALAPPDATA%\CleanMyMac` (deux apps côte à côte) ?

## Inventaire fonctionnel (2026-12-18, après test de v0.2.24 par CodeD-Roger)

Retour de CodeD-Roger : Smart Scan réel OK (4,3 Go trouvés, tout mis en quarantaine), mais il veut
(1) une **vraie suppression** comme CMM, (2) **cocher/décocher élément par élément** (même un seul),
(3) un **réaudit complet indépendant** de chaque fonction et bouton.
Constat code : `ScanReport.candidates` porte déjà un `id` par fichier et `cleanup_execute` accepte une
liste d'ids → la sélection fine est un travail **front seul** (`CleanupView` ne coche que par groupe).
Aucune purge dans `crates/core` (seule action = déplacement en quarantaine).
Vues sans backend (pilote absent → « Aperçu », bouton inactif) : Protection, Performances (sauf lien
panneau Windows), Applications, Mes fichiers inutiles (`apps_list`, `startup_list`, `security_status`,
`storage_*` existent côté Rust mais ne sont plus branchés depuis le passage aux vues CMM 5).
Télescope, Nettoyage cloud, Mes outils : « Bientôt disponible ». Branchés réellement : Smart Care,
Nettoyage, Récupération (quarantaine/restauration), Réglages, Surveillance, mise à jour.

### Décisions CodeD-Roger (2026-12-18)
- **Suppression : l'utilisateur choisit** dans Réglages entre (a) quarantaine + « Vider la quarantaine »
  + purge auto après 7 jours (défaut proposé), (b) suppression définitive directe, (c) Corbeille Windows.
- **Désinstallateur inspiré de GeekUninstaller** (Windows) : désinstallation + recherche des restes
  (registre, fichiers, raccourcis, services, tâches planifiées), suppression forcée des entrées cassées,
  applis du Store. **Pas de décompilation de GeekUninstaller** (logiciel propriétaire, aucun accord
  avec son éditeur, contrairement à MacPaw) : on reproduit les fonctions visibles à partir de la doc
  publique Windows (clés `Uninstall` HKLM/HKCU/WOW6432Node, `msiexec /x`, `QuietUninstallString`…).
  macOS/Linux : plus tard.
- Ordre : réaudit (Claude front + Codex back, lecture seule) → sélection fichier par fichier → modes de
  suppression → rebranchement Protection/Performances/Applications/Mes fichiers inutiles → désinstallateur.
  Audit Codex : `~/atelier/projet-nettoyeur/2026-12-18-audit/`.
- **Fait (2026-12-18, commit local)** : Nettoyage, sélection fichier par fichier. Défaut critique
  trouvé et corrigé : les cases de groupe ne changeaient RIEN, `clean()` envoyait toujours
  `defaultSelection` (risque faible). Source de vérité = `store.scan.selection` (ids de fichiers) ;
  `src/modules/cleanup-peak/selection.ts` (+ tests) ; `adopt()` du contrôleur reprend une analyse
  Smart Care valable. Captures : `~/atelier/projet-nettoyeur/2026-12-18-selection/captures/`.
- Défauts d'interface vus en capture, à traiter : libellés de la barre latérale tronqués
  (« Entreti… », logo « CleanI… ») même à 1536 px ; textes « Votre Mac… » sur une app Windows ;
  deux bandeaux « Mode démo » superposés.
- **Audit Codex reçu** (`~/atelier/projet-nettoyeur/2026-12-18-audit/audit-codex-backend.md`, 1 188 l.) :
  1 critique (C1), 10 élevés (E1-E10), 11 moyens, 4 faibles. **Corrigés (commits locaux sur `main`,
  NON poussés sur main — poussés sur la branche `audit-2026-12-18` pour la CI)** : C1, E1, E2, E3,
  E5, E6, E7, E8, E10. Restent : E4 (durcissement des dossiers annexes de quarantaine, Windows),
  E9 (état antivirus « 3 » à classer inconnu, commande débranchée), M1-M11, F1-F4.
  Également corrigés : barre latérale 290 u (libellés tronqués), « Votre PC », halo CTA (vignette
  grise si contexte WebGL perdu).
- Contrats changés : `exclusion_remove` prend `path` (chemin affiché) au lieu d'un index ;
  `SkipReason::Uncertain` (« uncertain ») ; `Quarantine::list()`/`recover()` renvoient `io::Result` ;
  `Engine::freeze()/unfreeze()` utilisés par `update_install` ; ids candidats `c<préfixe>-<n>`.
- src-tauri ne compile PAS en local (cc-rs / lib.exe) : vérification = CI sur la branche.
- Ensuite : modes de suppression (a/b/c au choix dans Réglages), tests Windows en CI sur dossiers
  jetables, rebranchement des 4 modules, désinstallateur.
- **Modes de suppression livrés (commits locaux, branche `audit-2026-12-18` pour la CI)** :
  `DeletionMode` (quarantine | permanent | recycle_bin) transmis avec `cleanup_execute` ;
  Corbeille = `$I` v2 + renommage par handle dans `<lecteur>\$Recycle.Bin\<SID>` (pas de Shell :
  il peut supprimer définitivement en silence) ; purge `quarantine_purge` + auto (prefs
  `auto_purge_days`, défaut 7, thread 1 min après démarrage puis 6 h) ; `deletion_set`.
  CI Windows : Corbeille initialisée par PowerShell puis test réel (`CLEANPEAK_REQUIRE_RECYCLE`).
- Demande CodeD-Roger (2026-12-18) : faire relire TOUT par Codex 6.3 + « aller plus loin », et
  analyser sa réponse → lancé (`revue-codex-2.md`).
- **Revue Codex 2 reçue** (`~/atelier/projet-nettoyeur/2026-12-18-audit/revue-codex-2.md`) : audit
  C1/E1/E2/E5/E6 corrigés ; E3/E7/E8/E10 partiels. Nouveaux : C2-C5, E11-E20, M12-M21, F5-F8.
  **Corrigés (commit `b9ca3c2`)** : C2 (purge auto **opt-in**, défaut « jamais » — protège la
  quarantaine existante de CodeD-Roger), C3, C4, C5, E11, E17, E18, E19, M12, E6.
  Contrats : `deletion_set` remplacé par `deletion_mode_set` + `auto_purge_set` ;
  `quarantine_purge(operations)` ; core `purge_operations` / `purge_expired(NonZeroU32)`.
  **Restent** : E12 (exclusions revérifiées sur le chemin réel), E13/E16 (journal commun aux 3
  modes, `$I` gardé par handle), E14 (aller-retour Corbeille ↔ Explorateur non prouvé → mode
  Corbeille à considérer expérimental), E15, E20 (= ancien E4), M13-M21, F5-F8.
- **Contre-revue Codex 3** (`revue-codex-3.md`) : sur `b9ca3c2`, 3 corrigés / 7 partiels. Repris dans le
  commit suivant : purge au fichier près (`quarantine_purge(items)`), `restoring` jamais perdu,
  `auto_purge_since` (purge auto seulement pour ce qui entre APRÈS l'activation), arrêt avant chaque
  fichier, suppression définitive sur instantané d'ids. Restent : E17 (installation sans moteur =
  seconde instance), M12 (rechargement des réglages au retour sur la vue), E12, E13/E16 (journal
  commun : conception prête dans `revue-codex-3.md` §3), E14 (script PowerShell d'aller-retour
  Corbeille↔Shell prêt dans `revue-codex-3.md` §2, avec témoin positif — à intégrer en CI).
- Idée validée en discussion : un agent Claude testeur dans **Windows Sandbox** (jetable) sur le PC de
  CodeD-Roger pour les parcours UI réels ; checklist à rédiger si CodeD-Roger dit oui.

## Sources visuelles CMM 5 sans Mac (2026-12-18)

Question de CodeD-Roger : faut-il ses captures, ou peut-on trouver les vidéos en ligne ? Recherche
Claude + Codex (`codex --search exec` : `--search` est une option GLOBALE, avant `exec`). Tout est
dans `~/atelier/projet-nettoyeur/2026-12-18-recherche-videos/` (rapport Codex : `sources-codex.md`).
- **YouTube bloque ce VPS** (« Sign in to confirm you're not a bot ») ; contournement refusé par le
  contrôle auto. Les 4 vidéos de `videos/` datent d'avant. YouTube = CodeD-Roger télécharge, ou cookies.
- **Trouvé, téléchargé** : `macpaw/main-topper-{en,fr,de,es,it,ja,uk}.mp4` = Smart Care CMM 5
  complet (analyse → nettoyage → « Well done ») en **2240×1440, 30 i/s**, enregistrement d'écran
  (peut-être accéléré : 30 s pour tout le cycle) ; `cleanmymac5-overview` (1924×1352, 30 i/s) ;
  bannière logo 60 i/s. Mesure : `analyse-main-topper/` (13 transitions de 200 à 567 ms ±67 ms ;
  courbes peu fiables sur l'image entière → mesurer par ROI de tuile, meilleures : 5,233 s et 8,733 s).
- **Kit presse officiel** (`presse/kit/`, 320 Mo) : 18 captures **2744×1740 (×2)** de chaque module
  (intro + résultats), 21 maquettes, guide du testeur `.docx`. Comble le manque de dimensions pixel
  (sidebar, anneau, bouton Scan…). Révèle un module **« My Activity »** absent de notre sidebar.
- Reste impossible sans Mac : cadence 60 i/s native de l'UI, autres modules en mouvement
  (Cleanup, Protection, Space Lens…) hors Smart Care, hover/pointeur.

## Fidélité visuelle d'après le kit presse (branche `fidelite-visuelle`, 2026-12-18)

Chantier : (1) agent Sonnet mesure vidéo → TERMINÉ (`~/atelier/projet-nettoyeur/2026-12-18-recherche-videos/SYNTHESE.md`) ;
(2) agent Opus code la fidélité → **mort vers 11:46 UTC sans commit** (coupure) ; repris par la session
suivante (12:10 UTC) ; (3) audit Codex design → fonctionnel → sécurité, consigne et commande de lancement
dans `~/atelier/projet-nettoyeur/2026-12-18-audit-final/REPRISE.md`, à lancer après (2).
Travail d'Opus (non commité à la reprise) : `src/peak/` (chrome = barre latérale déployée / rail,
en-têtes de module, bouton Scan, jetons `tokens.css`, fonds « aurora », pictogrammes du kit), police Inter,
barre latérale = kit presse (8 modules + pied Mes outils / Mon activité, sans logo ni groupes) ;
Réglages / Quarantaine / Surveillance déplacés en haut à droite (`cm-tools` dans `App.tsx`) ;
Protection, Applications, Mes fichiers inutiles, Télescope, Cloud = `SoonIntroView` (bouton inactif).
Captures avant / v1 : `~/atelier/projet-nettoyeur/2026-12-18-fidelite-visuelle/captures/`.
**Reprise (2026-12-18 ~12:30 UTC)** : la boucle « Maximum update depth » était déjà corrigée par Opus
(`useChrome` publie un rappel stable) — vérifié : aucune erreur console sur les 6 écrans. Ajouté :
accueils Smart Care et Nettoyage sur le gabarit `ModuleIntro` (bouton Analyser réel), bandeau démo
déplacé à gauche (il couvrait les raccourcis), tests de la barre latérale alignés sur le kit.
131 tests ✓, tsc ✓, vite build ✓. Captures v3 dans le dossier ci-dessus.
**Reste** : (a) écrans d'analyse / résultats de Smart Care et Nettoyage encore sur l'ancien design clair
(le kit montre la grille de 5 cartes `cmm.smartCare.results.withThreats.jpg`, jetons mesurés dans
SYNTHESE.md : cartes 300 ms `(0.4,0,0.2,1)`, grille 200 ms ease-out ; les clés i18n `cm.sc.results*`
sont déjà prêtes) ; le mode rail (`useChrome({rail:true})`) n'est encore utilisé par aucune vue ;
(b) `docs/motion-design/mesures-kit-presse.md`, cité dans le code, n'a jamais été écrit ;
(c) audit Codex final.
**En cours (12:45 UTC)** : agent Opus sur les écrans analyse/résultats de Nettoyage (zone
`src/modules/cleanup-peak/` seulement, il ne commite pas) ; l'orchestrateur fait Smart Care
(`src/smart-care/`) : grille de 5 cartes (analyse : carte Nettoyage agrandie ; résultats : 3 + 2),
seule la carte Nettoyage a des données réelles, les 4 autres « Pas encore analysé sous Windows » ;
bouton Exécuter = vrai nettoyage (mode des Réglages, confirmation si suppression définitive).
**Smart Care FAIT (13:20 UTC, non commité au moment d'écrire)** : `SmartCareView.tsx` réécrit (accueil /
arrêt / erreur / moteur absent = `ModuleIntro` ; analyse + résultats + exécution = grille `.scg`),
`smart-care.css` réécrit, `run.test.ts` (`runBlocker`), 3 clés `cm.sc.confirm.*`. Piège : ne pas
nommer la classe de disposition `scg-grid` (collision avec la grille intérieure → marges en double).
Captures `captures/sc5-*`. `hero.ts` reste (utilisé par les autres vues `*-cmm5`).
**Nettoyage FAIT (agent Opus, 13:35 UTC)** : analyse / résultats (cartes par catégorie réelle) / examen
(groupes à gauche, fichiers cochables à droite) / nettoyage / fin sur fond sombre, rail, bouton rond.
Changement de logique : « Recommencer » mémorise le `session_id` pour que `adopt()` ne reprenne pas
aussitôt la même analyse. Pas de « Nettoyer » par carte (garde-fou de confirmation = toute la sélection).
Nettoyage / fin / confirmation définitive non vus à l'écran (désactivés en démo) → à vérifier sur Windows.
**Audit Codex LANCÉ 13:40 UTC** (sortie `~/atelier/projet-nettoyeur/2026-12-18-audit-final/audit-codex.md`, journal `codex.log`). S'il existe : l'analyser (Codex peut se tromper), trier, corriger.

### Audit Codex final reçu (2026-12-18 ~14:00 UTC) — `~/atelier/projet-nettoyeur/2026-12-18-audit-final/audit-codex.md`
Notes design : accueils 7-8/10 ; Smart Care analyse 6, résultats 5 ; Nettoyage résultats 5, examen 6,5.
**Corrigés tout de suite (P0 interface)** : confirmation définitive blanc sur blanc en thème clair
(`Dialog` = `<dialog>` natif `showModal()`, couleur explicite, arrière-plan inerte) ; M12 (mode relu
au clic via `store.freshDeletionMode()` + au retour sur la vue ; s'il a changé : rien n'est exécuté,
message) ; nettoyage partagé (`store.cleaning`, actions désactivées partout) ; faux « PC propre »
(`src/app/scanHealth.ts` : trouvé ≠ sélectionné, fichiers de 0 octet, règles en échec/tronquées =
analyse partielle) ; avertissements du bilan visibles (`outcomeComplete`) ; mode affiché pendant
l'examen ; double-clic Analyser→Stop ignoré (400 ms).
**Restent (à trier avec CodeD-Roger)** : sécurité backend E12, E13, E16, E17, E20 (P0 avant toute
distribution destructive), E14/E15 (Corbeille, Windows Sandbox) ; M13-M21 ; design P1 : illustrations
(pose, taille), halos de fond, cartes Smart Care plus profondes, 3 cartes Nettoyage, chorégraphie
d'exécution ; moyens fonctionnels §2.3 (expiration non programmée, échec d'annulation masqué, case
Smart Care vs sélection Nettoyage, promesses d'accueil sans moteur, Réglages en démo).

**Passe design après audit (2026-12-18 ~14:45 UTC)** : halo derrière l'illustration (`--hl`, médianes
du kit), illustrations des cartes Smart Care à la taille de leur boîte (HeroImage pose 200 px en
inline → `.scg-art .hero-img` 100 %), éclairage coloré par carte, pastille active colorée par module
(`cm-at-<module>` sur `.cp-shell`), recalage vertical des titres d'accueil (`--cm-text-dy`), lueur du
bouton à la couleur du module (aurora multicolore réservée à Smart Care), bilan Smart Care =
« Afficher l'historique » (Récupération) + « Recommencer » en barre de titre, Nettoyage en 3 cartes
réelles par groupe Windows (`resultCards`). Non fait : pose des illustrations (dépend des images du
bundle), chorégraphie d'exécution. **Décision CodeD-Roger : design d'abord, fusion + push sur `main`
(= publication), sécurité backend (E12-E20) ensuite.**
Piège : `cdp.py` échoue parfois au démarrage de Chromium (« tabs is not defined ») : relancer, ou
changer `CDP_PORT`.
**Publiée : v0.2.31** (2026-12-18 12:56 UTC, run 50298605896 vert : Linux, Windows, macOS, publication) = habillage CMM 5 + corrections d'audit. À tester par CodeD-Roger via Réglages → Mises à jour.

## Vérification fonctionnelle 3 OS + modules rebranchés (branche `audit-fonctionnel`, 2026-12-18 soir)

Demande de CodeD-Roger : vérifier chaque fonction sous Windows / macOS / Linux, dire ce qui est intestable sans
machine, et ne plus voir autant de « Bientôt disponible ».
- Cause : le moteur Rust (`apps_list`, `startup_list`, `security_status`, `storage_*`) était prêt mais
  débranché depuis l'habillage CMM 5. Rebranché par `src/modules/live/` (accueil CMM 5 → écran réel).
- Textes d'accueil réécrits : ils ne promettent que ce qui existe (pas de « doublons », « malwares »…).
- Test de bout en bout `tests/e2e/` : pilote la VRAIE application (tauri-driver) en CI Windows et Linux ;
  macOS = tests Rust + lancement (pas de WebDriver pour WKWebView).
- **Demande ajoutée par CodeD-Roger (18/12)** : les écrans de RÉSULTATS de chaque module doivent être les plus
  fidèles possible à CleanMyMac (kit presse `…/2026-12-18-recherche-videos/presse/kit/`), pas seulement les accueils.
- **Écrans de résultats fidèles au kit (18/12)** : `src/modules/live/` = `LiveModule` (accueil → analyse →
  résultats → examen), `Board` (gabarit 1 grande carte + 2-3 empilées, commun à 4 modules), `SpaceLens`
  (liste + bulles `packBubbles`), `Activity` (tableau de bord « Mon activité », route `activity`),
  `facts.ts` (chiffres des cartes, purs et testés). Une carte sans donnée réelle n'est pas affichée.
  Encore « Bientôt » : Nettoyage cloud seulement (aucun moteur).
- macOS : lancement réel vérifié en CI (capture d'écran, artefact `e2e-macos`).

### Décisions CodeD-Roger (2026-12-18, après l'état des lieux) et ordre de travail
- **Finir Windows avant Linux.** Malwares : piloter **Microsoft Defender** (Windows) et **ClamAV** (Linux), jamais
  d'antivirus maison. Nettoyage cloud en dernier (comptes développeur Google / Microsoft / Dropbox requis).
- Codex n'a plus de jetons : on construit sans lui ; à son retour, il relit chaque lot un par un
  (file d'attente : `docs/file-codex.md`, à compléter à chaque lot terminé).
- Ordre : (1) corrections du test Windows + sécurité de la suppression (E12, E13/E16, E17, E20) ; (2) nettoyage
  étendu, désinstallateur + restes, démarrage activable, doublons, Defender ; (3) Entretien intelligent sur
  les 5 modules ; (4) portage Linux + installateur ; (5) cloud.
- Bout en bout Linux : 10/10 (run 50308257491).
- **Sécurité de la suppression (18/12, fait, branche `audit-fonctionnel`)** : E12 = chemin réel EXACT exigé
  (`safefs::same_path`) ; E13 = `$I` tenu par son handle ; E16 = `crates/core/src/journal.rs`
  (`<données>/operations/*.jsonl`, intention synchronisée par lots de 64, reprise qui constate sans jamais
  relancer) ; E17 = installation réservée d'abord, refusée si une autre fenêtre tient le moteur ; E20 =
  `safefs::DirGuard` sur les dossiers de quarantaine. Restent : E14/E15 (Corbeille, vrai Windows), M13-M21.
- **Démarrage activable (18/12)** : `startup::set_enabled` (seul `StartupApproved` est écrit, puis relu),
  interrupteur dans l'examen de Performances ; éléments « tous les utilisateurs » = droits administrateur.
- **Caches de navigateurs (18/12)** : Chrome, Edge, Brave, Firefox + npm, pip. `Rule.within` (sous-dossiers
  autorisés) et `Rule.closed_apps` : mesurés toujours, nettoyés seulement si l'application est fermée
  (`Engine::with_app_check`, « ouverte » par défaut si on ne sait pas).
- **Désinstallateur, étape 1 (18/12)** : `crates/platform/src/uninstall.rs` lance le désinstalleur déclaré
  (MSI `/x`, `.exe` local existant seulement, jamais d'interpréteur), attend, vérifie que l'application a
  quitté le registre. Étape 2 à faire : recherche des restes (dossiers, registre, raccourcis), applis du Store.
- **Bout en bout Windows** : run 50308257491 = AUCUN scénario exécuté (`DevToolsActivePort`, pilote qui ne peut
  pas lancer l'app). Remplacé par lancement avec port de débogage + attache ; job séparé `windows-app`, qui
  bloque la publication.
- **Analyse Defender (18/12)** : `crates/platform/src/defender.rs` (`MpCmdRun -Scan -ScanType 1`, arrêt par
  `-Cancel`, puis relecture des détections : code 2 sans menace active = erreur, jamais « PC sain »).
- **Doublons + Corbeille pour fichiers personnels (18/12)** : `crates/core/src/personal.rs`
  (`find_duplicates` : taille → extrémités → SHA-256 complet ; ≥ 100 Kio ; ignore dossiers cachés, dépôts git,
  node_modules, DLL, AppData) et `Engine::recycle_personal` (toujours la Corbeille, jamais de suppression
  directe). Le MOTEUR garantit un exemplaire intact par groupe (`LastCopy`) et refuse les dossiers système
  (`roots::system_dirs`, `Protected`) ; liste absente = tout refusé. `scan_id` lie l'action à l'analyse.
  Écrans : `src/modules/Duplicates.tsx`, `src/modules/live/trash.tsx` (aussi dans « Plus gros fichiers »).
  Télescope reste en lecture seule (il liste des dossiers, pas des fichiers).
- **Restes d'applications (18/12)** : `crates/core/src/leftovers.rs` (dossiers au nom EXACT de l'application,
  ou éditeur\nom, ou dossier d'installation déclaré ; rien si une autre application porte le nom ou occupe le
  dossier), `Engine::clean_leftovers` (mode des Réglages ; identifiants `leftover_*` écrits dans la
  quarantaine : ne jamais les renommer), `src/modules/Leftovers.tsx`. Pas encore : registre, raccourcis,
  services, tâches planifiées, Store.
- **Bout en bout Windows : 26/27 (run rapide 50315208525)**, vraie application installée et pilotée ; seul
  échec = doublons, absents de l'installateur réutilisé. Clé du pilotage : stratégie HKLM
  `WebView2\AdditionalBrowserArguments` + msedgedriver de la même version que WebView2 (`ci.yml`).
- **CI, essai rapide** : `gh workflow run ci.yml --ref <branche> -f app_run=<id d'un run>` rejoue le bout en
  bout Windows sur un installateur déjà construit (~5 min au lieu de ~25).
- **Reste sur Windows** : registre et raccourcis des restes, Store, corbeille/journaux dans
  Nettoyage, suppression depuis Mes fichiers inutiles / Télescope, Entretien intelligent sur 5 modules.

### POINT DE REPRISE (2026-12-18, CodeD-Roger en pause, session peut-être coupée)
- **Accord de publication donné d'avance par CodeD-Roger (18/12)**, en réponse à : « quand la CI sera verte avec
  tout ça, je te demanderai ton accord pour publier une version à tester ». « Tout ça » = doublons, restes
  d'applications, Entretien intelligent sur 5 modules, Corbeille et journaux dans Nettoyage, registre et
  raccourcis des restes. Donc : CI complète verte sur `audit-fonctionnel` (bout en bout Windows compris) →
  fusion dans `main` + push, sans redemander. CI rouge = on ne publie pas.
- Tout est commité et poussé sur `audit-fonctionnel`. Lire d'abord le dernier run :
  `gh run list --branch audit-fonctionnel -L 3`, puis `gh run download <id> -n e2e-windows` (`rapport.md`).
- Jamais passés sous Windows au moment d'écrire : doublons, restes d'applications, Defender reconnu sans
  Centre de sécurité. Scénarios prêts dans `tests/e2e/run.mjs` pour les deux premiers.
- Entretien intelligent sur 5 modules : FAIT (`src/smart-care/extras.ts`, lectures parallèles en lecture
  seule ; Exécuter ne concerne que le nettoyage), pas encore passé sous Windows.
- Corbeille et journaux dans Nettoyage : FAIT (`crates/platform/src/recycle.rs`, `RecycleBin.tsx`, catégorie
  `Logs`). La Corbeille se vide à part, après confirmation, et le moteur refuse si elle a changé depuis
  l'affichage. Journaux = ceux de l'utilisateur ; `C:\Windows\Logs` exige les droits administrateur (non fait).
- Raccourcis et registre des restes : FAIT. Raccourci proposé seulement si sa cible a disparu
  (`leftovers::find_shortcuts`) ; clés `HKCU\Software` seulement, copie `.reg` relue avant retrait
  (`crates/platform/src/registry.rs`, `<données>/registry-backups`). `HKLM`, services et tâches planifiées :
  droits administrateur, non faits.
- **Run 50316357673 tout vert, Windows 27/27** (doublons et restes de dossiers compris ; avant Entretien
  intelligent sur 5 modules, Corbeille, journaux, raccourcis, registre).
- Run 50319050792 (complet, sur `e5bf701`) : Linux et macOS verts, Windows arrêté par Clippy (`type_complexity`,
  `lib.rs`), corrigé et CI relancée le 18/12 ~15:30 UTC. src-tauri ne passe Clippy qu'en CI.
- **Run 50326262475 tout vert, Windows 29/29** (Corbeille, journaux, Entretien intelligent compris ; aucun scénario
  dédié aux raccourcis et clés de registre des restes). Fusion dans `main` + push le 18/12 = publication par la CI :
  vérifier `gh release list -R CodeD-Roger/cleanpeak-releases -L 1`.
- **Publiée à la main : v0.2.42** (18/12 15:49 UTC, accord de CodeD-Roger), Windows seul, depuis les fichiers du run `main`
  50328291051 (empreinte, signature, anti-secrets vérifiés). **Ne pas relancer ce run** (la version existe déjà).
- **Quota GitHub Actions épuisé (18/12)** : CodeD-Roger ne paie pas, recharge au prochain cycle mensuel ; commun à tous ses
  dépôts privés. Le bout en bout Windows de `main` n'a pas démarré (29/29 au run 50326262475, même code).
  À faire avant la recharge : macOS seulement à la demande dans `ci.yml` (plus de la moitié du coût).
- Après publication, à faire tester par CodeD-Roger (~15 min) : fluidité, 125 / 150 %, vraie désinstallation,
  analyse Defender complète, fichier mis à la Corbeille puis restauré.

## Recoloration des illustrations (demandée le 2026-12-18)

CodeD-Roger veut à terme changer les couleurs de l'interface, en commençant par l'écran d'accueil
d'Entretien intelligent. Fait par Codex `gpt-6.3-astra` (publié en v0.2.43, en attente de son avis) : dalle
azur `#1E7BFF`, logo MacPaw effacé du pied (`src/assets/heroes/smart-care/*`), « by MacPaw » conservé.
Atelier `~/atelier/projet-nettoyeur/2026-12-18-ecran-bleu/` : `ecran.py --couleur '#RRGGBB' --integrer`,
variantes lagon `#00B8B8` et mandarine `#FF7138`, prompt. Fond, bouton « Analyser » et icône de la
barre latérale restent roses/violets.

### CI et dépôt (2026-12-18, fin de journée)
- **Dépôt `cleanpeak` passé PUBLIC** à la demande de CodeD-Roger (minutes Actions gratuites) ; il le gardera
  public le temps du chantier, repassage en privé sur sa demande.
- **CI en lancement manuel seulement** : un push ne publie plus rien. Publier : `gh workflow run ci.yml --ref main`
  (macOS en plus : `-f macos=true`). **v0.2.43 publiée** (Windows, run 50343022108 vert).

## Animations d'après la vidéo longue + Moonlock (2026-12-18 soir, branche `animations-video`)

Demande de CodeD-Roger : reproduire le plus fidèlement possible les **animations** de CleanMyMac 5 d'après une
vidéo de 20 min (utile à partir de 1 min 58), et la partie Protection d'après une vidéo Moonlock (visuel
seulement, prévu au contrat). **Garder l'écran bleu** et l'acquis. Codex 6.3 a de nouveau des jetons ; un agent
Sonnet 5.5 est permis pour l'analyse.
- Vidéos : `~/atelier/projet-nettoyeur/videos/*.mkv` (1080p, 30 i/s) ; analyse, planches :
  `~/atelier/projet-nettoyeur/2026-12-18-videos-youtube/` (`cmm.mkv`, `moonlock.mkv` = liens).
- Téléchargeur : `~/atelier/youtube/youtube-downloader.sh` (lancé par CodeD-Roger, fonctionne sur le VPS).
- « Mac Valve » = **ClamAV** (dictée vocale). Accord du 18/12 : Defender d'abord sous Windows, ClamAV en second
  avis (programme séparé, GPL), YARA-X ensuite ; pas de temps réel maison.

### État du chantier (2026-12-18, ~20:15 UTC, tout est local sur `animations-video`, rien de poussé)
- **Animations faites** : `src/peak/Swap.tsx` (scènes d'un module), `motion.css`, film d'ouverture joué une fois
  (`src/app/OpeningFilm.tsx`, Réglages → « Revoir »), arrivée de l'accueil, essuie-glace de l'écran bleu
  (`Wiper.tsx` + `wiperMotion.ts`, calques découpés par Codex). Relevés : `docs/motion-design/timings-video-v5.md`.
- **Protection = dessin Moonlock** : `src/modules/moonlock/` (tableau de bord, analyse antivirus, verdict), branché sur
  Defender, l'état de Windows et ClamAV. Pas de VPN ni d'inspecteur réseau (aucune fonction réelle).
- **ClamAV** : `crates/platform/src/clamav.rs` (programme séparé, téléchargé à la demande : 226 Mo + base). « Aucun logiciel
  malveillant » seulement si l'analyse est complète. Quarantaine sous Windows seulement. Essai réel (EICAR)
  écrit dans `tests/e2e/run.mjs` (`clam()`), **jamais exécuté** : il faut une CI sur la branche.
- Contre-revue Codex corrigée (8 points sur 9) ; laissé : double lecture Smart Care sous StrictMode (dev seulement).
- Ensuite : CI complète (`gh workflow run ci.yml --ref animations-video`), puis accord de CodeD-Roger pour publier ; YARA-X.
- Pièges : sous Windows `Wiper.tsx` et `wiper.ts` seraient le même module (casse) ; deux serveurs Vite peuvent partager un port
  (IPv4 et IPv6) : `ss … | grep <port>` peut rendre DEUX processus, n'arrêter que le sien (PID noté au lancement).
- Atelier : `~/atelier/projet-nettoyeur/2026-12-18-animations/` (`outils/cdp.py`, `faux-moteur.js` = faux ClamAV pour captures),
  `worktree-clamav/` (branche `clamav`, fusionnée).

### Inventaire complet de la vidéo (2026-12-18 ~20:20 UTC), demandé par CodeD-Roger : « reproduire toutes les parties, chaque bouton »
Planches (une image toutes les 6 s) : `~/atelier/projet-nettoyeur/2026-12-18-videos-youtube/inventaire/`. Écrans de la vidéo à reproduire :
- 2:04 écran « Plus qu'une étape » ; 2:22 accueil « Bienvenue » puis 16:04 « Heureux de vous revoir ! » (image au centre, texte dessous).
- 4:16 gestionnaire (feuille blanche) : recherche, « Trier par », « Sélectionner », lignes dépliables (5:10), total et bouton en bas.
- 5:22 carte d'exécution, 5:28 fin, « Afficher l'historique » (9:16, 17:34) ; carte traitée marquée « OK » au retour (5:34).
- 6:34 réglages d'analyse de Protection ; 6:58 fenêtre « fermez ces applications » ; 14:58 résultats Protection (caméra/micro, vie privée).
- 8:46 tâches d'entretien ; 9:40 éléments d'ouverture ; 10:40 Applications : cartes affichées PENDANT l'analyse ; 11:46 désinstallation.
- 12:46 choix du dossier avant analyse ; 13:40 doublons avec aperçu du fichier.
- 17:16 exécution dans la grille ; 17:22 « en pleine forme » ; 17:46 Assistant (santé, recommandations) ; 18:34 menu près de l'horloge ; 19:10 réglages à onglets.

### Vidéo Moonlock de 10 min (ajoutée par CodeD-Roger le 2026-12-18 à 20:25 UTC) et décisions de la soirée
Image 1080p 60 i/s ; planches : `~/atelier/projet-nettoyeur/2026-12-18-videos-youtube/moonlock10/` (`pl/` = une image toutes les
5 s, `b1.jpg` à `b3.jpg` = écrans nets). À reproduire comme la vidéo de 20 min (dessin seulement, rien d'extrait du logiciel) :
- 2:05 film d'accueil (main, cinq bandes de couleur), 2:45 accueil « Bienvenue à bord » + « Explorer », 2:50 tableau de bord (violet au
  départ, VERT « protégé » à 6:15), 3:00 réglages de l'analyse (type Approfondi / Équilibré / Rapide, archives…).
- 3:45 **Protection du système** (olive, parapluie) : accueil → « Vérification des réglages… » → « 7 paramètres ont besoin de ton attention » →
  feuille : réglages à gauche (pastilles « ✓ Terminé » / « En attente… »), mode d'emploi à droite, « Envoyer pour vérifier », pied « Dernière
  vérification » + « Vérifier ». 6:20 **Coach sécurité** (indigo, feuilles) : 12 conseils, « Marché conclu ».
- 6:45 Inspecteur réseau (vert) et 7:20 VPN (bleu) : **non repris** (il faut des serveurs et un filtrage réseau réels ; pas de faux bouton).
- 8:10 détecteur : menu Rapide / Équilibré / Approfondi / Configurer qui s'ouvre vers le haut ; anneau de progression autour du bouton.
- Décisions : tous les accueils passent à l'**image centrée, texte dessous, sans puces** (vidéo de 20 min) ; Protection suit la vidéo de 20 min, avec
  Moonlock comme outil d'analyse à l'intérieur. Briques communes en cours : `src/peak/Manager.tsx` (feuille « Gestionnaire »), `src/peak/Exec.tsx`.
- CI de la branche (run 50378808438, avant les derniers correctifs) : Windows 30/31, Linux 10/12 ; EICAR détecté sur les deux. À relancer.
- Codex, l'un après l'autre, dans `worktree-entretien` (branche `entretien`) : `maintenance.rs` puis `hardening.rs` ; missions et comptes rendus dans
  `~/atelier/projet-nettoyeur/2026-12-18-entretien/`. À relire avant fusion.

### Point de reprise (2026-12-18, soir) : lot « vidéos » n° 1 livré sur `animations-video`
- Faits : feuille « Gestionnaire » et carte d'exécution communes (`src/peak/{Manager,Exec,job}.tsx`), Performances
  (`src/modules/PerformanceManager.tsx`, moteur `maintenance.rs` : DNS, optimisation, composants, réparation, tous via l'accord
  UAC), Protection du système (`moonlock/{Stage,Guide}.tsx`, textes `guides.ts`, moteur `hardening.rs` : 17 réglages LUS, rien
  d'écrit ; `inactivity_limit` sans mode d'emploi donc jamais affiché), Coach sécurité (12 conseils, engagements dans `localStorage`).
- Scénarios de bout en bout réécrits pour ces écrans ; **à confirmer par la CI de la branche**.
- Captures avec actions actives : `INIT=outils/faux-moteur.js` (atelier animations), sinon la démo désactive les boutons.
- Type d'analyse antivirus : `moonlock/ScanType.tsx` (menu vers le haut, « Configurer » = options réelles `clamav::Options`).
- **Reste de la vidéo** : caméra/micro et vie privée des navigateurs,
  « fermez ces applications », cartes pendant l'analyse, menu près de l'horloge, réglages à onglets, « Plus qu'une étape ».
- Publier sur `main` : demander l'accord de CodeD-Roger.
- Dossier choisi avant l'analyse (`live/folder.tsx`, commande `storage_pick`, cible `picked` : le chemin reste côté moteur) et doublons
  d'après la vidéo (`DuplicatesSheet.tsx`, aperçu par `duplicates_preview`, images de 25 Mo au plus). Menu commun : `src/peak/DropUp.tsx`.
- ClamAV sous Windows : `freshclam` range sa base à côté du programme malgré `--datadir` ; `database()` prend la plus récente COMPLÈTE.
- **Exécution en grille et Assistant (18/12, 21:30)** : `Engine::clean_watched` donne l'avancement par règle (`cleanup-progress`) et s'arrête
  entre deux fichiers (`cleanup_cancel`, motif `stopped`) ; lignes communes `cleanup-cmm5/execRows.ts`. Assistant : `src/modules/assistant/`
  (santé et conseils = fonctions pures `health.ts`).
- **En cours** : Codex écrit `crates/platform/src/privacy.rs` (caméra/micro, éléments récents, navigateurs ouverts) dans
  `worktree-vie-privee` (branche `vie-privee`) ; mission et compte rendu : `~/atelier/projet-nettoyeur/2026-12-18-vie-privee/`. Ensuite :
  résultats de Protection en cartes (vidéo 14 min 58 s) avec Moonlock à l'intérieur, fenêtre « fermez ces applications », réglages à onglets.

### POINT DE REPRISE (2026-12-18, ~21:50 UTC, limite d'utilisation atteinte)
- **Accord de CodeD-Roger (18/12)** : continuer jusqu'à ≥ 75-80 % de la vidéo, puis fusionner `animations-video` dans `main`, pousser et
  publier. **Condition ajoutée** : juste avant, faire tout relire par Codex `gpt-6.3-astra` (design, bugs, sécurité), trier sa réponse, corriger.
- Ajouté, vu en captures avec un faux moteur, **jamais compilé ni lancé sous Windows** : menu près de l'horloge (`src-tauri/src/tray*`,
  `src/modules/menu/`, fenêtre `menu`, désactivé par défaut, `single-instance` sous Windows), Réglages à onglets, Protection en cartes
  (`moonlock/ProtectionBoard.tsx`, moteur `privacy.rs` écrit par Codex et relu), « Certaines applications doivent être fermées »
  (`src/peak/CloseApps.tsx`), cartes montrées pendant l'analyse (`LiveModule`, `show`) : cet état intermédiaire n'a pas été vu en capture.
- Run 50391716846 (avant ces ajouts) : Linux 11/12, seul échec = le test attendait 10 entrées de menu au lieu de 11, corrigé.
- **Suite** : lire la CI de la branche (`gh run list --branch animations-video -L 1`), corriger ; relecture Codex ; CI complète verte ;
  fusion dans `main`, push, `gh workflow run ci.yml --ref main`, vérifier `gh release list -R CodeD-Roger/cleanpeak-releases -L 1`.

### Reprise après revue Codex du 18 décembre 2026 à 22 h 13 UTC
- Sur `animations-video`, le commit `5175a07` corrige le retour depuis l’antivirus, la reprise du rapport partagé dans le test de la Corbeille, les arrêts entre fichiers, la vérification des aperçus et l’expiration des recherches de restes. Le menu garde les lectures et la navigation. Quitter reste dans le menu natif du clic droit.
- Dernier run vert [50397297690](https://github.com/CodeD-Roger/cleanpeak/actions/runs/50397297690), Windows 37/37 et Linux 12/12. Contrôles locaux réussis, dont 216 tests Vitest et 146 tests Rust.
- Restent à vérifier manuellement le clic sur l’icône, les écrans à DPI différents et la fidélité des transitions en mouvement. macOS non demandé. Aucune fusion ni publication. La décision de fusion revient à Claude après vérification.
- **Publiée : v0.2.51** (18/12 22:31 UTC, run main 50399588768 vert : Windows et Linux bout en bout). Fusion de `animations-video` après revue Codex (`e2e-out/final/revue.md`, non suivi). À tester par CodeD-Roger.
- **Publiée : v0.2.54** (18/12 23:34 UTC, run main 50409835810 vert) = mémoire des analyses (`src/app/analyses.ts`, Codex) + rond de chargement commun `src/components/Spin.tsx` (l'ancien `cm-spin` ne faisait que 270° : saut de 90° par tour). Suite : mission VPN prête pour Codex (`~/atelier/projet-nettoyeur/2026-12-18-vpn/lance.sh`), à lancer à 1 h 42 (heure de Paris) quand sa limite revient.
- **Publiée : v0.2.55** (18/12 23:58 UTC, run 50412725528 vert) : analyse antivirus gardée hors de l'écran (`src/modules/moonlock/antivirus.ts`, `analyses.antivirus`) ; écran ouvert d'un module mémorisé (`Analysis.view`).
- **Publiée : v0.2.57** (19/12 00:45 UTC) = disque 3D de Nettoyage (refusé par CodeD-Roger : modèle moins beau que l'image, changement visible au clic).
- **Publiée : v0.2.63** (19/12 01:39 UTC, run 50425441622) = disque FIXE (Codex `disque-3d-v2` : 3D non atteinte au niveau de l'image).
- **Publiée : v0.2.64** (19/12 01:56 UTC, run 50426981367 vert) = VPN installé + sous-menu Moonlock sous Protection (branche `vpn` fusionnée). À tester par CodeD-Roger : fournisseur reconnu, Démarrer/Arrêter.

## Disque 3D de Nettoyage (2026-12-19, branche `disque-3d-v2`)

**Décision : disque fixe.** Dans `src/peak/Swap.tsx`, Nettoyage garde `HeroImage` en état `intro` de
l’accueil à la fin de l’analyse. Les poses `intro` et `scanning` diffèrent déjà dans les fichiers source.
Seul le déplacement et redimensionnement de mise en page de `Swap` subsiste. Aucun `.sw-rock`, canvas
ou changement de pose, quel que soit le GPU, le niveau de performance ou la préférence de mouvement.
Les autres modules conservent leur animation. Le prototype `src/peak/hero3d/` reste hors du graphe de
production. Son ancien repli sous `.sw-rock` réintroduisait la bascule CSS.

Essais WebGL 2 hors production sur `scanning.webp`, avec lancer de rayons, projection orthographique,
verre bombé à tranche conique, pastille percée, absorption et sources de studio. Sur 580 × 580 px
(290 px à ×2, fond #102619), erreur absolue RVB moyenne sur l’union des silhouettes de 41,41/255
au départ, 12,81 au mieux (04), 13,00 au dernier essai (05). SSIM de luminance sur le cadre entier
de 0,7708 à 0,8938 et recouvrement des silhouettes de 86,15 % à 99,14 %. Le reflet droit, le bord
et les creux de la pastille restent discernables. Arrêt avant le travail de précession.

Mesures, variantes et planches dans `~/git/cleanpeak/e2e-out/disque-v2/` (`journal.md`, `render.sh`,
`compare.py`, `cap.sh`). Références vidéo dans le dossier voisin `disque-ref/`. Sous SwiftShader,
attendre au moins 7 s après chaque pose. Pour mesurer le raccord au clic, figer aussi la barre latérale.
À 1256 × 754 en densité ×2, les rectangles DOM coïncidaient mais la pastille sautait de 2 pixels
physiques au clic. Arrondir les deux centrages verticaux dans `cleanup.css` ramène ce décalage à
0 px sur les captures (planche `raccord-final.png`). Conserver la correspondance avec les dimensions
de `.cm-intro-hero` si la taille d’accueil change.

## VPN installé et sous-menu Protection (2026-12-19, branche vpn)
Sous-menu intégré sous Protection, replié hors du module, rail et mouvement réduit traités. Aucun accès ajouté à l'accueil général. Le VPN utilise exclusivement les outils installés, aucun compte ni secret demandé. Matrice fournisseur × système et sources de chaque commande dans [docs/vpn.md](docs/vpn.md), captures et rapports dans `e2e-out/vpn/`. P = pilotable si CLI présente, D = détecté et ouverture si exécutable validé, sinon absent.

| Fournisseur | Windows | macOS | Linux |
| --- | --- | --- | --- |
| Mullvad, ExpressVPN, PIA, Windscribe, IVPN | P | P | P |
| Proton VPN, NordVPN | D | D | P |
| CyberGhost, Surfshark, WireGuard, OpenVPN | D | D | D |
| Profils système | P (RAS) | P (scutil) | P (NetworkManager, VPN/WireGuard) |

Minuteur depuis connexion constatée, état inconnu en cas de réponse illisible, défaut conservé depuis l'application du fournisseur. Charges et géolocalisation non inventées. CyberGhost Linux exige root, intégration élevée restante. Aucun cycle VPN réel testé en CI à ce stade. Les runs de validation sont référencés ci-dessous.
Premier run entièrement vert [50423556137](https://github.com/CodeD-Roger/cleanpeak/actions/runs/50423556137), avec inventaire VPN vide et actions refusées sur Windows et Linux. Après cette validation, ajout de tests d'états, d'erreurs et de sélection pays/ville, conservation des profils macOS L2TP/IKEv2, traitement des erreurs d'inventaire par fournisseur. ExpressVPN, IVPN et Windscribe disposent d'un choix optimal documenté. Les autres gardent le choix de leur application. Le [dernier run vert de vpn](https://github.com/CodeD-Roger/cleanpeak/actions/workflows/ci.yml?query=branch%3Avpn+is%3Asuccess) et les rapports `e2e-out/vpn/` font foi pour la livraison finale.

## Identité propre et parité avec le .DMG (2026-12-19)

- **But changé par CodeD-Roger** : l'app doit se distinguer de CleanMyMac (nom, logo, illustrations, petites icônes, fonds, film,
  textes, dessins Protection). Il refait lui-même les illustrations 3D (Meshy / Blender) ; commencer par le disque de Nettoyage.
  Proposé, pas encore validé : céramique mate, bleu `#1E7BFF`, un détail mandarine `#FF7138`, objets sans plaque de verre.
  Images d'origine et prompts : `~/images-meshy.zip` (à la racine à sa demande, à supprimer après téléchargement), sources et essais de
  formes `~/atelier/projet-nettoyeur/2026-12-19-meshy/` (`rendu.py`).
- Dépôt public avec images MacPaw et notes de décompilation : repassage en privé proposé deux fois, **sans réponse**.
- **Audit de parité fonctionnelle (agent Sonnet, référence = .DMG, Moonlock exclu) : 55,6 %** (42 faits, 15 partiels, 32 absents).
  Rapport : `~/atelier/projet-nettoyeur/2026-12-19-parite/rapport.md`. CodeD-Roger demande de développer ce qui manque.
- **Mission du 19/12 (CodeD-Roger dort)** : enchaîner seul, SANS agent, les fonctions manquantes, puis publier sans redemander si la CI
  est verte (bout en bout Windows compris). Tout est sur la branche **`parite`**, un commit par fonction. `parite-lot1` = abandonnée.
- Fait : caches d'applications et de développement, traces de navigation (jamais cochées d'avance) ; éléments de démarrage cassés, tâches
  planifiées ; Store, mises à jour winget, fermeture propre avant désinstallation ; fichiers de Télescope à la Corbeille ; téléchargements par
  site d'origine ; Entretien intelligent « Exécuter » = nettoyage + éléments cassés (cochés) + mises à jour (à cocher) ; état des disques et usure de
  batterie (`platform/src/hardware.rs`) dans l'Assistant ; alertes Windows (`watch.rs`, seulement si le menu de l'horloge est activé).
- « Ignorer » depuis les résultats de Nettoyage (`candidate_ignore`, 200 fichiers au plus, va dans les exclusions de Réglages).
- Images similaires (`core/src/similar.rs`, 6 000 images les plus récentes au plus, JPEG/PNG/WebP/BMP, pas le HEIC) : même résultat et mêmes
  garde-fous que les doublons ; commandes `duplicates_*` avec `similar: true`.
- Rappels et alertes (`platform/src/watch.rs`) : disque en panne, protection coupée, disque système plein, Corbeille > 5 Go, pas d'analyse depuis une
  semaine ; sons de fin (`src/lib/chime.ts`, Réglages → Général).
- Reste : sauvegardes iOS (suppression irréversible de milliers de fichiers : à essayer sur un vrai PC d'abord), broyeur, clic droit de l'Explorateur.
- Deux CI en parallèle : pousser le même commit sur une seconde branche (`parite-b`), le groupe `concurrency` est par branche. Cloud bloqué (comptes développeur).
- Ajouter une commande IPC = `lib.rs` (fonction + `generate_handler!`), `build.rs`, `capabilities/default.json`, `api.ts`, `types.ts`, `demo.ts`,
  `fr.ts` + `en.ts`, scénario dans `tests/e2e/run.mjs`.
- Piège : relancer la CI sur la même branche ANNULE le run en cours (`concurrency`).
- **Publiée : v0.2.70** (19/12, run main 50435645925 vert, Windows 46/46) = tout ce qui précède. À tester par CodeD-Roger : images similaires sur de vraies
  photos, mise à jour winget réelle, usure de batterie sur un portable, alertes Windows, son de fin.
- **Retour de CodeD-Roger (19/12) sur la v0.2.70** : mises à jour d'applications OK sur son PC ; la liste de la carte d'exécution saccadait. Cause
  mesurée : `overflow: auto` + roue qui tourne au bord droit = barre horizontale qui clignote (saut de 5 px, ~20 fois par seconde). Corrigé
  (`overflow: hidden auto`, `exec.css` et `smart-care.css`). Règle : jamais d'élément qui tourne au bord d'une liste en `overflow: auto`.
- Parité recomptée le 19/12 sur les 86 lignes de l'audit : environ 70 % (55 % avant).
- **Mises à jour d'applications (19/12, retour de CodeD-Roger)** : bouton « Tout mettre à jour (n) » (`Manager.allAction`) ; chaque code winget a une phrase
  (`winget.rs::outcome` → `cm.up.o.*`). Relevés sur son PC : Edge `0x8A15008E` = installée d'une autre façon (`mismatch`, mémorisée par version dans
  `src/modules/updates.ts`, ligne grisée ensuite) ; Epic Online Services `0x8A150030` = désinstalleur de l'ancienne version en échec (`old_version`).
- **Pastilles de la barre latérale (19/12, demande de CodeD-Roger)** : `src/app/activity.ts` + `Sidebar.tsx`. Module ouvert = fond plein ; module quitté qui
  travaille = fond léger à sa couleur + pastille d'avancement (tourne si l'avancement est inconnu) ; fini sans être vu = pastille verte (corail si
  erreur) jusqu'à la visite. Les lectures partagées lancées par l'Entretien intelligent n'allument que lui (`ChromeSpec.quiet`).

## Assistant = chat avec l'IA de l'utilisateur (2026-12-19, branches `assistant-moteur` et `assistant-ia`)
- **Décision de CodeD-Roger** : on se branche à ce que la personne a DÉJÀ (Ollama, LM Studio, Hermes, OpenClaw, clé API, toute adresse compatible OpenAI) ; installer une IA
  locale en un clic reste possible, sur demande seulement. Abonnements Claude / ChatGPT : impossibles pour une application tierce → clé API.
- Moteur : `crates/ai` (`lib.rs` fournisseurs et conversation, `http.rs`, `ollama.rs`), clés dans le coffre de Windows (`platform/src/secrets.rs`), jamais renvoyées à
  l'interface ; ailleurs, gardées en mémoire. Aucune redirection suivie ; `http://` seulement sur le réseau privé.
- Dessin : Codex (`~/atelier/projet-nettoyeur/2026-12-19-assistant/`, `mission.md` puis `mission-2.md`, copie de travail `worktree-assistant`). **Règle de CodeD-Roger :
  tout écran nouveau reprend le dessin de l'application d'origine (kit presse, vidéo, DMG) ; Claude compare et corrige.**
- Ensuite : page **Batterie** à la place de « Mes outils » (portables seulement ; ses raccourcis vont dans Réglages), limite de charge, Asus d'abord.

## Page Batterie (2026-12-19, branche `batterie`, au-dessus de `assistant-moteur`)
- `platform/src/battery.rs` : niveau, usure, cycles, puissance lus au pilote de Windows ; limite de charge **Asus seulement** (`\\.\ATKACPI`, réglage RSOC `0x00120057`, 60/80/100),
  écrite seulement si le micrologiciel annonce ce réglage. Il ne sait pas la relire et l'oublie une fois éteint : `spawn_charge_limit` la redonne au démarrage. Ailleurs : « pas réglable ».
  **Jamais essayé sur un vrai Asus** (ni les droits nécessaires) : à faire tester par CodeD-Roger. Ne pas copier le code de G-Helper (GPL-3.0).
- Écran `src/modules/battery/`, entrée de la barre latérale si une batterie existe (remplace « Mes outils ») ; raccourcis Windows dans Réglages → Général ; carte dans Performances.
- Consommation par application : renvoi vers la page de Windows (pas de chiffre fiable sans droits administrateur).

## Page VPN refaite et images fixes (2026-12-19, branche `vpn-dessin`, au-dessus de `assistant-ia`)
- **Décision de CodeD-Roger : plus aucune image 3D qui bouge, pour l'instant.** `ScanStage` (`src/peak/Swap.tsx`) garde l'image d'accueil à la même
  place pendant l'analyse, menu ouvert jusqu'aux résultats (le replier décalait l'image). Essuie-glace, balancement et arrivée tournante retirés
  (dans l'historique git, commit précédent). Ne pas les remettre sans sa demande.
- VPN (`moonlock/Vpn.tsx`, `vpn.css`) : image du ballon inchangée ; barre de verre fournisseur · destination · ouvrir ; bouton bleu de la vidéo ;
  fenêtres au dessin de « Choisir votre IA » ; initiales à la place des logos (marques déposées).
- Ollama occupé (juste après un téléchargement) passait pour « absent » après 5 s : 20 s (`crates/ai/src/lib.rs::get`).
- **Passage d'une page à l'autre (19/12)** : une vue gardée en mémoire puis rouverte doit reprendre `enter` et `fresh` (`App.tsx`), sinon elle apparaît d'un
  coup sous celle qui sort. Toute vue plein cadre hors `Swap` porte `mv-solo`, ses blocs portent `mv`. La sortante est éteinte à 260 ms, l'entrante commence à 270 ms.
- **Publiées le 19/12** : v0.2.76 (nom CleanPeak, pastilles) ; v0.2.80 (VPN refait, images fixes, chat avec l'IA, batterie ; run 50482279666 vert). Run suivant
  50484228864 = passage entre les pages corrigé. Jamais essayés en vrai : limite de charge Asus, vrai VPN, clés API payantes, Hermes, OpenClaw.

## Suite de la parité (2026-12-19)

- Batterie, sources et limites dans `docs/batterie.md`. ASUS RSOC ne force pas la décharge, peut rester à 60 après fermeture et ne se relit pas. Dell exige les attributs WMI du BIOS et des droits administrateur. Aucun essai physique ASUS ou Dell, y compris veille, conflits avec les utilitaires et charge unique.
- `battery_limit` conserve son nom et reçoit aussi `enabled` et `resume`. L'ancien `charge_limit` reste fixe (100 désactive). Plan et phase de pause sont persistés après acquittement. Suivi toutes les 15 s, réarmement ASUS après un intervalle supérieur à 45 s. Un refus d'écriture bloque les tentatives automatiques de la session. Dell revient en Standard à la désactivation. Plusieurs batteries bloquent toute écriture.
- Captures de démonstration vérifiées dans `e2e-out/parite-2/`. Tauri relu, compilation et scénario Windows à vérifier en CI.
- Nettoyage à la demande, hors du rapport partagé. Les deux racines MobileSync sont résolues composant par composant. Une jonction est signalée et refusée. Le manifeste ne contient que le chemin nécessaire à la restauration, les faits et une empreinte de l’inventaire. Aucun champ du plist. Aucun renommage de secours en cas de collision Apple, aucune purge automatique.
- Windows utilise les gestionnaires installés de cleanmgr avec un profil temporaire distinct. /sagerun parcourt tous les lecteurs et ne donne aucun bilan fiable par catégorie. À vérifier sur PC jetable avec UAC, Windows.old, Outlook, Hyper-V et une sauvegarde de test. Le broyeur écrit une passe de zéros sans garantie physique.
- « Outils de nettoyage » dans l’accueil et les résultats. Outlook classique uniquement, broyeur limité au profil et sélecteur Windows sans résolution des raccourcis. Images dans les six dossiers personnels connus, contrôle au scan et à l’action. Hyper-V et ses instantanés sont interrogés. En présence de VMware ou VirtualBox détectés, refus prudent. Les hyperviseurs portables hors inventaire restent un angle mort.
- Le processus élevé redemande une confirmation native, y compris si on lance directement son mode spécial. Une interruption de cleanmgr peut laisser un profil StateFlags inutilisé. Une purge Apple interrompue en cours de suppression peut laisser un dossier incomplet, signalé comme non résolu. Ni le sélecteur, ni les verrouillages, ni les opérations Windows de ce lot n’ont été essayés sur PC.
- **Lot 3 (Astra arrêté par sa limite le 19/12 à 19 h 03 UTC)**. Fait : choix des modules de l'Entretien intelligent, clic droit de l'Explorateur (`explorer.rs`, dossiers locaux seulement), démarrage « tous les utilisateurs » via UAC (`startup::elevated`), alertes au choix (`watch::Monitor`), éléments ignorés (`src/modules/ignored.ts`), diagnostic du pilote Asus. **Reste** : restes HKLM / services / tâches planifiées, relecture critique de la branche, tableau de parité.
- Relu par Claude le 19/12 : code des lots 1 à 3, écrans corrigés (Réglages, choix des modules, batterie). Règle : dans `.list-row`, le texte d'abord, le contrôle ensuite ; un réglage oui/non = `SwitchRow`, jamais une case brute.
- Images disque : refus voulu si VMware ou VirtualBox est installé (code 2 de `images.ps1`), avec la raison à l'écran.
- Piège : un serveur Vite lancé ici peut ne pas voir les modifications (captures de l'ancien code) ; le relancer avant de capturer.
