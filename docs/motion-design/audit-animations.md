# Audit de fidélité des animations — CleanPeak face à CleanMyMac X 4.15.15

> Audit du 2026-12-16, lecture seule. Références : `timing-analysis.md` (valeurs du binaire ARM64)
> et `ui-specs.md` (NIBs). Code audité : `src/legacy/`, `src/smart-scan/`, `src/motion-engine/`,
> `src/app/Sidebar.tsx`, `src/app/shell.css`, plus `src/app/App.tsx`, `src/styles/` et
> `src/modules-3d/` quand ils portent une animation visible.
>
> Les chiffres de ressort ont été calculés avec `src/motion-engine/easing.ts` lui-même
> (`spring`, `springToCss`, `cubicBezier`).

## 0. À lire avant le tableau

1. **`src/legacy/` n'est plus affiché.** Aucun fichier hors de `src/legacy/` ne l'importe : `App.tsx`
   monte `SmartScanView` (`src/smart-scan/`) et `ModuleHeroView` (`src/modules-3d/`). Les
   animations « calquées sur CMM » (`SmartScan.tsx`, `ModuleView.tsx`, `cmm.css`) sont donc du
   code mort pour l'utilisateur. L'application livrée (v0.2.19) suit la maquette CleanPeak-UI-01
   et les pages ChatGPT, pas le binaire CMM.
2. **« EaseInEaseOut » est mal traduit partout.** `kCAMediaTimingFunctionEaseInEaseOut` vaut
   `cubic-bezier(0.42, 0, 0.58, 1)`. Le code emploie `cubic-bezier(0.65, 0, 0.35, 1)`
   (`curves.inOut`, `easing.ts:130`) en le présentant comme la valeur du binaire. L'écart atteint
   **8,5 % de la course à t = 0,64** : visible sur une transition de 0,5 s.
3. **Le ressort ne correspond pas à `CASpringAnimation`.** Le code utilise
   `springToCss({ stiffness: 256, damping: 16 })`. Avec une masse de 1, cela donne ζ = 0,5,
   **16,3 % de dépassement** et une durée de **865 ms**. Le binaire fixe `damping = 16`,
   `duration = 0.5`. Raideur et masse n'ont pas été relevées dans le binaire ; avec les valeurs par
   défaut de Core Animation (raideur 100, masse 1), on obtient ζ = 0,8, environ 1,5 % de
   dépassement, et l'animation est **coupée à 0,5 s** (valeur 1,015, puis saut à la valeur
   finale). Core Animation applique en plus EaseInEaseOut au temps du ressort.
4. Les valeurs de chorégraphie (`initialAnimationDelay`, `transitionDuration:`, keyPaths de la
   fabrique de 0,49 s) **ne sont pas dans le binaire statique** : on ne peut pas mesurer d'écart
   pour elles, seulement constater une présence ou une absence.

---

## Section 1 — Tableau des animations identifiées

Légende de l'écart : durée (code − spec) ; courbe ; propriété animée.
« — » dans Fichier = rien d'implémenté (voir section 2).

### 1.a Animations décrites dans la spec CMM

| Animation | Fichier impl. | Timing actuel | Spec CMM réelle | Écart | Priorité |
|---|---|---|---|---|---|
| Entrée d'un item Smart Scan (scale), `cmm/` | `src/legacy/SmartScan.tsx:32-35` (ressort), `:231-243` (application), `:392` (décalage) | `linear()` échantillonnant un ressort k=256, c=16, m=1 → **865 ms**, ζ=0,5, dépassement 16 % ; part de `scale(0.94) translateY(8px)` + opacity 0→1 ; décalage 80 ms/item (60 ms en résultats, `:469`) | `CASpringAnimation("transform.scale")` **0,5 s**, damping 16, EaseInEaseOut, **fromValue 0** (spec l.13-14, 43-49) | +365 ms ; rebond ×10 environ ; départ 0,94 au lieu de 0 ; translateY et opacity ajoutés ; EaseInEaseOut absent | **P0** (code mort, voir §0) |
| Entrée d'un item de résultat, `ModuleView` | `src/legacy/ModuleView.tsx:22-25`, `:172-185` | même ressort 865 ms, décalage 55 ms (`:173`) | même spec 0,5 s / damping 16 | idem ligne précédente | P1 (code mort) |
| Entrée d'un item, **app livrée** | — (`src/smart-scan/` n'a pas de cartes d'items) | aucune | 0,5 s ressort | absente | P0 si la fidélité CMM est visée |
| Arc de progression (strokeEnd), `cmm/` | `src/legacy/SmartScan.tsx:122-127` + `src/motion-engine/progress.ts:10, 33-51` | suivi par ressort critique ω=9 rad/s, recalculé à chaque image (95 % atteints en ≈ 0,53 s, profil ease-out) ; fraction `scanFraction` asymptotique (`scan-events.ts:18-22`) | `CABasicAnimation("strokeEnd")` **0,389 s**, EaseInEaseOut, de la valeur courante vers la nouvelle à chaque événement (spec l.15, 65-72) | ≈ +140 ms jusqu'à 95 % ; courbe ease-out (départ brusque) au lieu d'ease-in-out ; pas de recalage `beginTime` | **P0** (code mort) |
| Arc de progression (strokeEnd), `ModuleView` | `src/legacy/ModuleView.tsx:84-88` | idem ; en plus, progression **simulée** sur 3 s (`:204`, `:228-243`) | 0,389 s EaseInEaseOut | idem ; données simulées contraires aux règles du projet | P1 (code mort) |
| Anneau de progression, **app livrée** | `src/smart-scan/SmartScanView.tsx:143-151` (`--p`), `src/smart-scan/smart-scan.css:232-236` (conic-gradient) | même ressort critique ω=9 ; fraction stricte (règles terminées / total), donc par paliers ; plafonnée à 0,99 avant la fin | 0,389 s EaseInEaseOut par mise à jour | même écart de courbe ; chaque palier dure ≈ 0,5 s en ease-out au lieu de 0,389 s en ease-in-out | **P0** |
| Rotation lente (20 s × ∞), `cmm/` | `src/legacy/SmartScan.tsx:129-143` (WAAPI), `src/legacy/cmm.css:61-70` (`.cmm-spinner`) | **20 s linéaire ∞** : durée exacte ; appliquée à une **icône spinner de 36 px** au centre (`:189-211`) et aux spinners de 22 px des cartes « en cours » (`:247-269`) | `CABasicAnimation(rotation)` 20 s, linéaire, repeatCount FLT_MAX, 0→2π, sur une couche de `CMProgressIndicator` (`thinkingLayer` ou `waveLayer`, spec l.16, 76-83) | durée OK ; mauvaise cible : un spinner de 22 px à 20 s/tour paraît figé (18°/s), l'état « en cours » des cartes semble bloqué | P1 |
| Rotation lente, `ModuleView` | `src/legacy/ModuleView.tsx:90-103` | 20 s linéaire ∞ appliquée à **l'icône du module** (48 px, `:142-155`) | idem | durée OK ; l'icône du module ne tourne pas dans CMM (elle est en `ParallaxImageView`, ui-specs l.146-147) | P1 |
| Rotation, **app livrée** (état indéterminé) | `src/smart-scan/smart-scan.css:237-245` | conic-gradient tournant **1,4 s** linéaire ∞ | 20 s linéaire ∞ | −18,6 s : rotation 14× plus rapide ; rôle différent (indicateur d'attente, pas couche de fond) | P1 |
| Transition entre états Smart Scan (fabrique 0,49 s), `cmm/` | `src/legacy/SmartScan.tsx:592-599` | `opacity 490ms cubic-bezier(0.65,0,0.35,1)`, **mais opacity reste à 1** : la transition ne se déclenche jamais ; les vues Intro/Progress/Results sont montées et démontées d'un coup (`:601-625`) | 4 × `CABasicAnimation` **0,49 s** EaseInEaseOut, keyPaths inconnus (spec l.17, 123-124) | durée OK sur le papier ; effet nul ; courbe fausse | **P0** (code mort) |
| Changement de module (sidebar → vue), **app livrée** | `src/app/App.tsx:149` (`key={route}` sans transition) ; pour les vues classiques, `src/styles/app.css:175-182` (`page-in`) | vues plein cadre : **aucune transition** (remontage sec) ; vues classiques : `page-in` 520 ms `cubic-bezier(0.22,1,0.36,1)` (opacity + translateY 6 px) | 0,49 s EaseInEaseOut (interprétation ui-specs l.252) ; la durée réelle de `SmartScanRestartFluidModuleTransition` n'a pas été relevée | plein cadre : absente ; classiques : +30 ms, ease-out au lieu d'ease-in-out | **P0** |
| Micro-animations 0,25 s (×2), `cmm/` | `src/legacy/cmm.css:124-125` (bouton principal, fond), `:273` (badge), `:312` (Stop), `:377` (bouton secondaire) | 250 ms ; courbe `(0.65,0,0.35,1)` sur le bouton principal, `ease` CSS par défaut ailleurs. Le survol du bouton change `filter` (`:128-130`), qui **n'est pas dans la transition** : saut instantané | `CABasicAnimation` **0,25 s** EaseInEaseOut (spec l.18) ; « hover, press » = interprétation (ui-specs l.253) | durée OK ; courbe fausse partout ; survol non animé | P1 |
| Micro-animations, **app livrée** | `src/app/shell.css:94` (survol menu), `:140-142` (« Bientôt ») ; `src/smart-scan/smart-scan.css:183-185` (bouton rond) | 160 ms `ease` ; 160/200 ms `cubic-bezier(0.2,0,0,1)` ; 190 ms `cubic-bezier(0.2,0,0,1)` | 0,25 s EaseInEaseOut | −60 à −90 ms ; courbe décélérée au lieu d'ease-in-out | P2 |
| Animation répétée 1,02 s | — | absente (le plus proche : `ss-breathe` 1,2 s ease-in-out, `smart-scan.css:248-257`, qui fait pulser les points d'attente) | `CABasicAnimation` **1,02 s** EaseInEaseOut + repeatCount (spec l.19, 119-121) | absente ; `ss-breathe` : +180 ms, courbe `ease-in-out` CSS (0.42,0,0.58,1) correcte | P1 |
| Animation 0,77 s | — | absente | `CABasicAnimation` **0,77 s**, courbe non relevée (spec l.20) | absente ; rôle inconnu | P2 |
| Délai d'entrée initial (`initialAnimationDelay`) | `src/legacy/SmartScan.tsx:366-370` et `:429-432`, `ModuleView.tsx:276-280` | `setTimeout` 30 ms puis décalage de 80 / 60 / 55 ms par item | valeur non relevée (runtime, spec l.135) | non comparable ; décalages inventés | P2 |

### 1.b Animations du code à mettre en face de la spec (récapitulatif par fichier)

| Animation | Fichier impl. | Timing actuel | Spec CMM réelle | Écart | Priorité |
|---|---|---|---|---|---|
| Cartes « en cours » de ModuleView (opacity) | `src/legacy/ModuleView.tsx:356-374` (transition `:362`) | `opacity 390ms cubic-bezier(0.65,0,0.35,1)` | aucune ; 0,389 s est la durée du **strokeEnd** | durée de l'arc appliquée à une opacité ; courbe fausse | P2 (code mort) |
| Bouton principal, appui | `src/legacy/cmm.css:125`, `:132-134` | `transform 70ms` vers `scale(0.98)` | aucune (recommandation Codex « 0,07-0,10 s », timing-analysis l.157, marquée « original ») | hors spec | P2 |
| Icône du menu CMM, survol | `src/legacy/cmm.css:391-405` | `scale(1.08)` 160 ms | `HoveredScaleView` existe (ui-specs l.17), durée et échelle non relevées | non comparable ; classe inutilisée | P2 |
| Repli mouvement réduit | `src/legacy/SmartScan.tsx:233, 597` ; `ModuleView.tsx:175, 362` | fondus 150 ms `ease` | aucune | accessibilité : à garder | — |
| Apparition de la dalle WebGL | `src/smart-scan/smart-scan.css:98-108` | opacity 320 ms `cubic-bezier(0.2,0,0,1)` | aucune | hors spec | P2 |
| Retombée des applications en fin d'analyse | `src/smart-scan/SmartScanView.tsx:21, 28, 153-159` | 720 ms `cubic-bezier(0.45,0,0.2,1)` puis attente 650 ms (`:22, :170`) | aucune | hors spec | P2 |
| Montée du titre et de la légende | `src/smart-scan/smart-scan.css:309-319` | `ss-rise` 420 ms `cubic-bezier(0.2,0,0,1)`, translateY 0,25 em | aucune | hors spec | P2 |
| Apparition de « Arrêter » | `src/smart-scan/smart-scan.css:288, 303-307` | fondu 320 ms, délai 400 ms | aucune | hors spec | P2 |
| Apparition de l'anneau | `src/smart-scan/smart-scan.css:223-231` | opacity 240 ms `ease` | aucune | hors spec | P2 |
| Survol/appui du bouton rond | `src/smart-scan/smart-scan.css:183-204` | 190 ms, scale 1,035 / 0,97 | aucune | hors spec | P2 |
| Menu : survol, pastille « Bientôt » | `src/app/shell.css:94, 135-148` | 160 ms ; 160/200 ms, translateX −4 u | aucune (CMM : `HoveredScaleView`, `moduleGlowColor`) | hors spec | P2 |

---

## Section 2 — Animations manquantes

Animations du binaire (ou classes d'animation documentées) sans implémentation dans le code
**affiché**. Le code mort de `src/legacy/` est signalé quand il en contient une version.

| # | Animation (spec) | Timing spec | État | Où l'implémenter |
|---|---|---|---|---|
| M1 | Entrée des items Smart Scan, `CASpringAnimation(transform.scale)` 0 → cible | **0,5 s**, damping 16, EaseInEaseOut (raideur/masse : défauts CA supposés, 100 / 1) | absente de l'app ; version fausse dans `src/legacy/SmartScan.tsx:231-243` | Ajouter dans `src/motion-engine/easing.ts` un `caSpring({ damping: 16, stiffness: 100, mass: 1, durationMs: 500, timing: caEaseInOut })` qui échantillonne s(caEaseInOut(t/0,5)·0,5) puis termine à 1 à 500 ms, l'exporter en `linear()` CSS. Consommateurs : les cartes de `src/legacy/SmartScan.tsx` / `ModuleView.tsx`, ou de futurs items dans `src/smart-scan/SmartScanView.tsx`. |
| M2 | Arc strokeEnd par événement | **0,389 s** EaseInEaseOut, de la valeur affichée vers la nouvelle cible | remplacée par un ressort critique ω=9 | `src/motion-engine/progress.ts` : mode `tween` dans `ProgressFollower` (au `set`, interpolation de 389 ms depuis la valeur affichée avec `cubicBezier(0.42,0,0.58,1)`, en gardant les invariants : jamais en arrière, jamais devant le réel). Activé par `ScanFeed` (`feed.ts:24`) pour Smart Scan. |
| M3 | Rotation de fond de `CMProgressIndicator` (`thinkingLayer`/`waveLayer`) | **20 s** linéaire, ∞, 0 → 2π | présente mais sur la mauvaise cible (`cmm/`), absente de l'app (1,4 s) | `src/smart-scan/smart-scan.css` : une couche décorative de l'anneau (`.ss-ring::after`, texture ou reflet) qui tourne en 20 s, distincte de l'indicateur d'attente. |
| M4 | Fabrique 4 × CABasicAnimation (transition d'état / de module) | **0,49 s** EaseInEaseOut | inopérante dans `cmm/SmartScan.tsx:592-599` ; absente de l'app | `src/app/App.tsx:149` : fondu enchaîné de `.cp-view` à chaque changement de route (garder l'ancienne vue 490 ms, ou View Transitions API si WebView2/WebKit le permettent) ; `src/smart-scan/SmartScanView.tsx` : relais repos → analyse → fin. |
| M5 | `SmartScanRestartFluidModuleTransition` (« Start Over » → nouvelle analyse) | durée non relevée (`transitionDuration:` dynamique) ; famille probable 0,49 s | absente | `src/smart-scan/controller.ts` (état `done` → `scanning`) + transition visuelle dans `SmartScanView.tsx`. Mesurer la durée sur une vidéo avant d'implémenter (`tools/motion/analyse.py`). |
| M6 | Animation répétée | **1,02 s** EaseInEaseOut, repeatCount | absente (`ss-breathe` 1,2 s s'en approche) | Candidat le plus probable : pulsation de `waveLayer` pendant l'analyse. Rapprocher `ss-breathe` (`smart-scan.css:251-257`) de 1 020 ms, ou l'appliquer à un halo de l'anneau. À confirmer par vidéo. |
| M7 | Animation courte | **0,77 s**, courbe non relevée | absente | Rôle inconnu (adresse `0x10053dc00`, zone 0x14f000). Ne rien implémenter avant identification dynamique. |
| M8 | Micro-animations | **0,25 s** EaseInEaseOut | présentes mais à 140-200 ms dans l'app | `src/app/shell.css:94, 140-142`, `src/smart-scan/smart-scan.css:183-185`, jeton `--dur-fast` (`src/styles/tokens.css:33`, 140 ms). |
| M9 | `initialAnimationDelay` + `scalingUpTimingFunction` / `scalingDownTimingFunction` / `hideAnimationKey` (sortie des items) | valeurs runtime | entrée seulement ; **aucune animation de sortie** (les cartes sont démontées d'un coup) | `src/legacy/SmartScan.tsx:601-625` ou futurs items : sortie par scale vers le bas, même famille de ressort. |
| M10 | `ParallaxImageView` (icône centrale du cercle) | non temporelle (suit le pointeur) | absente | Icône centrale de l'anneau (`SmartScanView.tsx:253-271`) ou des vues `modules-3d` : translation de quelques pixels selon la position du pointeur, coupée en mouvement réduit. |
| M11 | `moduleGlowColor` / `moduleGlowEnabled` (halo de sélection par module) | non relevée | absente (le menu n'a qu'un fond `#ffffff3d`, `shell.css:103-106`) | `src/app/shell.css` `.cp-item.active` + couleur par module dans `Sidebar.tsx:28-77`. |
| M12 | `HoveredScaleView` (conteneur du menu agrandi au survol) | non relevée | absente | `src/app/shell.css` `.cp-item:hover`. Échelle et durée à mesurer. |
| M13 | `MinimumDurationPerformer` (durée minimale d'une progression) | `minimumDuration` runtime | absente | `src/smart-scan/controller.ts` : durée d'affichage minimale **sans fausse progression** (CMM l'associe à `fakeProgress`, contraire à la règle « aucune donnée simulée » : ne reprendre que le plancher de durée). |
| M14 | `DockIconAnimator` (icône animée dans le Dock) | `framesPerSecond` runtime | absente | Équivalent Windows : progression dans la barre des tâches (`ITaskbarList3` via `src-tauri`). P2. |

---

## Section 3 — Animations en excès

Animations du code sans équivalent dans les specs CMM. « Justifiable » = rôle d'accessibilité,
de maquette validée par CodeD-Roger ou de règle du projet.

### 3.a `src/legacy/` (code mort, à corriger seulement si ce shell revient)

| Animation | Emplacement | Verdict |
|---|---|---|
| `translateY(8px)` + opacity dans l'entrée des cartes | `SmartScan.tsx:240-242`, `ModuleView.tsx:182-184` | **À supprimer** : CMM anime seulement `transform.scale`. |
| Décalages 80 / 60 / 55 ms + `setTimeout` 30 ms | `SmartScan.tsx:368, 392, 469` ; `ModuleView.tsx:173, 277` | Inventés ; à garder en attendant la vraie valeur d'`initialAnimationDelay`, en le notant. |
| Icône du module tournant en 20 s | `ModuleView.tsx:90-103` | **À supprimer** (l'icône est en parallaxe dans CMM). |
| Spinners de cartes à 20 s/tour | `cmm.css:65-70` appliqué en `SmartScan.tsx:247-253` | **À corriger** : figés en apparence. Les 20 s concernent la couche de fond du cercle. |
| Opacité des cartes « Scanning / Analyzing / Processing » à 390 ms | `ModuleView.tsx:356-374` | **À supprimer** : cartes fictives (règle « pas de données simulées ») et durée de l'arc mal réutilisée. |
| Appui 70 ms `scale(0.98)` | `cmm.css:125, 132-134` | Recommandation Codex « originale », pas CMM ; justifiable. |
| Transitions 250 ms `ease` des badges, Stop et boutons secondaires | `cmm.css:273, 312, 377` | Durée CMM, courbe fausse : passer en EaseInEaseOut. |
| `@keyframes cmm-fadein`, `.cmm-nav-icon` (160 ms, scale 1,08) | `cmm.css:38-41`, `:391-405` | Jamais utilisés : à supprimer. |

### 3.b Application livrée (`src/smart-scan/`, shell, styles globaux, modules 3D)

| Animation | Emplacement | Verdict |
|---|---|---|
| Indicateur indéterminé tournant en 1,4 s | `smart-scan.css:237-245` | Justifiable (aucun pourcentage inventé avant le premier événement), mais en contradiction avec les 20 s de CMM. |
| Points d'attente qui pulsent (`ss-breathe` 1,2 s) | `smart-scan.css:248-257` | Justifiable ; peut devenir l'animation répétée de 1,02 s (M6). |
| Dalle WebGL : vague pilotée par la progression, retombée 720 ms, attente 650 ms | `SmartScanView.tsx:18-28, 143-172`, `display.ts` | Maquette CleanPeak (scène V4), aucune base CMM. Justifiée par le mandat phase 4 (« sans cloner »). |
| Montée du titre 420 ms ; fondu de « Arrêter » 320 ms + 400 ms ; anneau 240 ms ; dalle 320 ms | `smart-scan.css:309-319, 288, 223-224, 103` | Durées CleanPeak : à aligner sur 0,49 / 0,25 s si la fidélité CMM est visée. |
| Bouton rond : survol scale 1,035, appui 0,97, 190 ms | `smart-scan.css:183-204` | Maquette ; justifiable. |
| Menu : fond 160 ms, pastille « Bientôt » 160/200 ms | `shell.css:94, 135-148` | Maquette ; à passer à 250 ms EaseInEaseOut pour la fidélité. |
| `page-in` 520 ms, `rise` 520/260 ms, `fade` 260 ms | `src/styles/app.css:175-182, 756-762, 848-866` | Grammaire CleanPeak (`--ease-out`, `tokens.css:31-35`) ; proche des 0,49 s mais en ease-out. |
| Orbe : `drift` 18 s / 26 s (3,2 / 5 s en analyse) ; `shimmer` 1,4 s | `src/styles/app.css:680-700, 538-545` | Ancien accueil (`Home.tsx`, non routé) et squelettes de chargement ; sans équivalent CMM. |
| Modules 3D : analyse 3,8 / 4 s, attente 733 ms, actions 1,0-1,9 s, retour 180 ms, fondus 420 / 240 / 170 / 190 ms | `src/modules-3d/modules.ts:53-102`, `ModuleHeroView.tsx:28`, `modules-3d.css:32-117` | Repris des pages ChatGPT fournies par CodeD-Roger ; aucune base CMM. Justifié par la phase 5. |

### 3.c Incohérences de documentation

- `src/legacy/SmartScan.tsx:7-8` et `cmm.css:222` affirment « 500 ms + spring damping=16 » et
  « 490 ms cubic-bezier(0.65,0,0.35,1) » : le ressort dure 865 ms et la courbe n'est pas
  EaseInEaseOut.
- `ui-specs.md` §13 (l.254) donne « — » comme courbe de l'animation de 1,02 s, alors que
  `timing-analysis.md` l.19 dit EaseInEaseOut. `ui-specs.md` attribue aussi 0,25 s à
  « Hover, press » et 0,49 s à « Changements de module » : ce sont des interprétations, pas des
  valeurs prouvées.
- `timing-analysis.md` l.167-171 propose un équivalent WAAPI sans ressort (`cubic-bezier(0.42,0,0.58,1)`
  500 ms) : c'est la bonne courbe, mais le ressort disparaît.

---

## Section 4 — Résumé exécutif

### Score de fidélité estimé

Barème : chacune des 7 animations chiffrées du binaire (lignes 1/2 fusionnées, 3 à 8) vaut 1 si
elle est présente avec la bonne durée, la bonne courbe et la bonne cible, 0,5 si l'un des trois
est faux, environ 0,25 si deux le sont, 0 si elle est absente.

| Périmètre | Détail | Score |
|---|---|---|
| **Application livrée** (`smart-scan/` + shell) | ressort 0 ; arc 0,4 ; rotation 0,1 ; transition 0,2 (seulement `page-in` sur les vues classiques) ; micro 0,3 ; 1,02 s 0 ; 0,77 s 0 | **≈ 15 %** |
| `src/legacy/` (non affiché) | ressort 0,25 ; arc 0,5 ; rotation 0,75 ; transition 0,1 (inopérante) ; micro 0,5 ; 1,02 s 0 ; 0,77 s 0 | **≈ 30 %** |

Score global retenu : **≈ 15 %**, car seul le premier périmètre est vu par l'utilisateur.
Rien n'a été mesuré à l'exécution : ces chiffres viennent de la lecture du code.

> Décision à prendre par CodeD-Roger avant toute correction : CLAUDE.md demande des animations
> « originales, sans cloner » (phases 2 à 5) et l'app suit maintenant la maquette CleanPeak-UI-01.
> Remonter vers 100 % de fidélité à CMM irait contre ce cap. Le plus utile est sans doute de
> reprendre la **grammaire temporelle** de CMM (0,25 / 0,389 / 0,49 / 0,5 s, EaseInEaseOut,
> ressort damping 16) dans les jetons, sans copier ses visuels.

### Top 5 des corrections P0

1. **Courbe EaseInEaseOut exacte.** Ajouter `caEaseInOut = cubicBezier(0.42, 0, 0.58, 1)` dans
   `src/motion-engine/easing.ts:126-132` (et un jeton CSS `--ease-ca` dans `src/styles/tokens.css`),
   puis remplacer `(0.65,0,0.35,1)` partout où il est censé reproduire CMM :
   `src/legacy/SmartScan.tsx:598`, `src/legacy/ModuleView.tsx:362`, `src/legacy/cmm.css:124-125, 400`.
   C'est le préalable des quatre suivantes.
2. **Transition de 0,49 s entre vues et entre états.** L'app n'en a aucune pour les vues plein
   cadre (`App.tsx:149`) et celle de `cmm/SmartScan.tsx:592-599` ne se déclenche jamais. Fondu
   enchaîné de 490 ms EaseInEaseOut au changement de route et entre repos, analyse et fin.
3. **Arc de progression en 0,389 s EaseInEaseOut par événement** à la place du ressort critique
   ω=9 (`progress.ts:33-51`), en gardant les invariants (jamais en arrière ni devant le réel).
   Visible à chaque palier de l'anneau (`SmartScanView.tsx:143-151`).
4. **Ressort d'entrée 0,5 s / damping 16.** Remplacer `springToCss({ stiffness: 256, damping: 16 })`
   (865 ms, 16 % de rebond) par un ressort Core Animation : raideur 100, masse 1, damping 16,
   temps passé par EaseInEaseOut, coupé à 500 ms, scale depuis 0, sans translateY
   (`cmm/SmartScan.tsx:32-35, 231-243` ; `ModuleView.tsx:22-25, 172-185`). Dans l'app livrée, il
   faut d'abord des items à animer.
5. **Rotation de 20 s sur la bonne couche.** Une couche décorative de l'anneau qui tourne en
   20 s linéaire. Les indicateurs d'attente et de cartes « en cours » restent assez rapides pour
   se lire (`smart-scan.css:237-245` à 1,4 s, `cmm.css:65-70` à 20 s qui paraît figé).

### Travail total estimé

| Catégorie | Nombre |
|---|---|
| Animations existantes à corriger (durée, courbe ou cible) | **9** : entrée des items (×2 fichiers), arc (×3 : `cmm/` ×2 + app), rotation (×3 cibles), transition 0,49 s (×2), micro-animations 0,25 s (~8 déclarations CSS) |
| Animations du binaire à ajouter | **7** : M1 (dans l'app), M4, M5, M6, M7 (après identification), M9 (sorties), M13 |
| Classes CMM non temporelles à ajouter (parallaxe, halo, survol agrandi, Dock) | **4** (M10, M11, M12, M14) |
| Animations en excès à supprimer (`cmm/`) | **5** (translateY d'entrée, rotation de l'icône du module, cartes fictives à 390 ms, `cmm-fadein`, `.cmm-nav-icon`) |
| Animations en excès à garder ou aligner (maquette, accessibilité) | ~15 (sections 3.b) |

Pour le seul périmètre livré, compter environ **12 interventions** : jetons de courbe et de
durée, transition de route, arc, rotation de fond, micro-animations, puis M5/M6 après mesure
vidéo. Il faut une session de mesure dynamique (vidéo de CMM, `tools/motion/analyse.py`) pour
établir les valeurs absentes du binaire statique : `initialAnimationDelay`, `transitionDuration:`,
keyPaths de la fabrique de 0,49 s, rôle des animations de 0,77 s et 1,02 s.
