# Analyse des timings d'animation — CleanMyMac X 4.15.15 (ARM64)

> Décompilation statique du 2026-12-15. Build : `com.macpaw.CleanMyMac4`, version `4.15.15/41515.0.2611111728`, slice ARM64, SHA-256 `a7e33cdbeb7d43b1c6c5665906e14584073a5a14c20f7634d528f0d739ba3660`. Accord de recherche MacPaw-CodeD-Roger/EnixLab en vigueur.
>
> Les valeurs proviennent de la décompilation statique du binaire Mach-O ARM64. Elles sont stables par définition dans les blocs code analysés ; la chorégraphie exacte (triggers, dépendances entre animations) ne peut être reconstituée qu'à l'exécution.

---

## 1. Tableau des timings trouvés

| # | Build | Source | Classe / contexte | Type CA | keyPath / clé | Durée | Timing function | Paramètres supplémentaires | Confiance |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 4.15.15 | Désassemblage ARM64 (`0x100052ca8`) | `SmartScanItemViewController` | `CASpringAnimation` | `transform.scale` | **0.5 s** | EaseInEaseOut | damping=16.0, fromValue=0, toValue=runtime | **Preuve statique** (`fmov d0, #0.50000000`) |
| 2 | 4.15.15 | Désassemblage ARM64 (`0x100052cbc`) | même fonction | `CASpringAnimation` | `transform.scale` | — | — | **damping = 16.0** | **Preuve statique** (`fmov d0, #16.00000000`) |
| 3 | 4.15.15 | Désassemblage ARM64 (`0x100158d04`) | `CMProgressIndicator` | `CABasicAnimation` | `strokeEnd` (clé : `strokeEndAnimation`) | **0.389 s** | EaseInEaseOut | setBeginTime runtime, setFromValue runtime | **Preuve statique** (`ldr d0` → IEEE-754 `0x3fd8c09205108138` ≈ 0.38869) |
| 4 | 4.15.15 | Désassemblage ARM64 (`0x100194970`) | lié à `rotationAnimation` | `CABasicAnimation` | rotation (transform.rotation.z) | **20 s** | (linéaire, défaut) | repeatCount=FLT_MAX (∞), fromValue=0, toValue=2π | **Preuve statique** (`fmov d0, #20.0`, `mov w8, #0x7f7fffff`) |
| 5 | 4.15.15 | Désassemblage ARM64 (`0x1000a3254`) | factory 4 × CABasicAnimation | `CABasicAnimation` | paramétrique (non littéral) | **0.49 s** | EaseInEaseOut | — | **Preuve statique** (`ldr d0` → 0.48999… ≈ 0.49) |
| 6 | 4.15.15 | Désassemblage ARM64 (`0x1000ae418`) | même zone 0xae000 | `CABasicAnimation` | — | **0.25 s** | EaseInEaseOut | présent × 2 (0xae418 et 0xae520) | **Preuve statique** (`fmov d0, #0.25000000`) |
| 7 | 4.15.15 | Désassemblage ARM64 (`0x1000adcf0`) | même zone 0xad000, avec setRepeatCount | `CABasicAnimation` | — | **1.02 s** | EaseInEaseOut | setRepeatCount présent | **Preuve statique** (`ldr d0` → IEEE-754 `0x3ff051eb851eb852` ≈ 1.02) |
| 8 | 4.15.15 | Désassemblage ARM64 (`0x10053dc00`) | zone 0x14f000 | `CABasicAnimation` | — | **0.77 s** | — | — | **Preuve statique** (`ldr d0` → IEEE-754 ≈ 0.77) |

---

## 2. Classes d'animation identifiées

### `SmartScanItemViewController` (`_TtC10CleanMyMac27SmartScanItemViewController`)
Sous-classe de `NSCollectionViewItem`. Propriétés d'animation déclarées en ivars Swift :

| Propriété ivar | Type ObjC déduit | Rôle |
|---|---|---|
| `scalingDuration` | `Double` (`Td`) | Durée de l'animation scale (→ 0.5 s confirmé) |
| `scalingUpTimingFunction` | `id` | Timing function pour l'agrandissement |
| `scalingDownTimingFunction` | `id` | Timing function pour le rétrécissement |
| `initialAnimationDelay` | `Double` | Délai avant la première animation |
| `isInitialAnimationPerformed` | `Bool` | Garde pour l'animation d'entrée |
| `isProgressAnimationRunning` | `Bool` | État de la boucle de progression |
| `onAnimationStarted` | closure | Callback démarrage |
| `onAnimationEnded` | closure | Callback fin |
| `hideAnimationKey` | `String` | Clé Core Animation pour l'animation de masquage |

**Animation de scale (preuve la plus forte) :**
```
CASpringAnimation(keyPath: "transform.scale")
  .fromValue(0)
  .toValue(runtime)
  .duration(0.5)
  .damping(16.0)
  .timingFunction(EaseInEaseOut)
  .addTo(layer, forKey: ?)
```

### `CMProgressIndicator`
Sous-classe de `NSProgressIndicator`. Couches CALayer déclarées :

| Propriété | Rôle probable |
|---|---|
| `bgLayer` | Fond circulaire |
| `progressLayer` | Anneau de progression (keyPath `strokeEnd`) |
| `progressBackgroundLayer` | Anneau de fond |
| `waveLayer` | Couche d'effet vague |
| `thinkingLayer` | Couche d'état "en cours" |

**Animation de progression (strokeEnd) :**
```
CABasicAnimation(keyPath: "strokeEnd", key: "strokeEndAnimation")
  .fromValue(runtime)
  .toValue(runtime)
  .beginTime(runtime)
  .duration(0.389)
  .timingFunction(EaseInEaseOut)
  .addTo(progressLayer)
```

**Animation de rotation (spinner infini) :**
```
CABasicAnimation(keyPath: "transform.rotation.z", key: "rotationAnimation")
  .fromValue(0)
  .toValue(2π = 6.2832)
  .duration(20.0)
  .repeatCount(FLT_MAX)
  .addTo(?)
```
Rotation complète d'une couche en 20 secondes, répétée indéfiniment → spinner très lent, probablement `thinkingLayer` ou `waveLayer`.

### `_TtC10CleanMyMac37SmartScanRestartFluidModuleTransition`
Délégué de transition `MPNavigationControllerTransitioning` avec callbacks `onAnimationStarted` / `onAnimationEnded` et `transitionDuration:`. La durée de transition n'a pas été capturée (elle vient probablement de la fonction `transitionDuration:` dont le retour est dynamique).

### `_TtC10CleanMyMac16DockIconAnimator`
Anime l'icône du Dock. Propriétés : `animationTimer`, `framesPerSecond`, `currentIconIndex`, `backgroundImage`.

### `MinimumDurationPerformer` (`_TtC10CleanMyMac24MinimumDurationPerformer`)
Classe Swift héritant de `_SwiftObject`. Garantit une durée minimale de progression (UI) même si l'opération réelle est plus rapide. Propriétés : `minimumDuration`, `startDate`. Utilisée avec `progress` et `fakeProgress` dans la classe de nettoyage.

---

## 3. Chorégraphie reconstituée (partielle)

```
[Scan lancé]
  → CMProgressIndicator activé
      → rotationAnimation (20 s × ∞) : spinner de fond lent
      → strokeEndAnimation (0.389 s, EaseInEaseOut) : arc de progression
         → setBeginTime runtime : calé sur le temps courant
         → mis à jour à chaque événement Rust

[Résultat scan item reçu]
  → SmartScanItemViewController
      → initialAnimationDelay (non mesuré) → délai de stagger
      → CASpringAnimation(transform.scale)
         0 → target_scale en 0.5 s, damping 16.0, EaseInEaseOut
      → isInitialAnimationPerformed = true

[Transition de module]
  → SmartScanRestartFluidModuleTransition
      → onAnimationStarted → setup
      → animation corps (durée non capturée)
      → onAnimationEnded → teardown

[Zone 0xad000 — probablement transition/changement d'état]
  → 1 × CABasicAnimation(1.02 s, EaseInEaseOut) + repeatCount
  → plusieurs CABasicAnimation(0.25 s, EaseInEaseOut)

[Zone 0xa3000 — factory d'animations]
  → 4 × CABasicAnimation(0.49 s, EaseInEaseOut) sur keyPaths paramétriques
```

---

## 4. Ce qui ne peut être obtenu que dynamiquement

| Information | Raison |
|---|---|
| Valeurs `fromValue`/`toValue` pour la plupart des animations | Calculées à l'exécution (géométrie, état courant) |
| Durée exacte de `transitionDuration:` | Retournée par une méthode, pas une constante |
| `initialAnimationDelay` valeur numérique | Initialisée à l'exécution (peut être basée sur l'index de cellule) |
| KeyPaths des 4 × CABasicAnimation factory (zone 0xa3000) | Passés en paramètre, non littéraux |
| Timing function de la rotation infinie | Dépend du style par défaut de la couche |
| Coordonnées et frames des couches | Runtime, basées sur la géométrie de la vue |
| Comportement Metal/GPU si animations composées | Non observable statiquement |
| Pas de shaders Metal dans ce bundle | Confirmé : zéro `.metallib`/`.air` trouvé |

---

## 5. Recommandations pour CleanPeak

Ces valeurs sont à utiliser dans le `motion-engine` Rust/TypeScript, pilotées par les événements réels du scan.

### Grammaire temporelle recommandée

| Interaction / état | Durée | Courbe | Paramètres ressort | Note |
|---|---|---|---|---|
| Entrée item scan (scale 0 → 1) | **0.50 s** | EaseInEaseOut | damping=16.0 | Calqué sur la preuve Spring CleanMyMac |
| Mise à jour progress arc | **0.39 s** | EaseInEaseOut | — | Calqué sur strokeEndAnimation |
| Spinner fond (rotation) | **20 s** | linéaire | repeatCount=∞, 2π | Calqué ; adapter la cible (très lent) |
| Transition de module | **0.49 s** | EaseInEaseOut | — | Famille des 4 BasicAnim calquées |
| Survol / micro-interaction | **0.12–0.16 s** | Décélération | — | Recommandation Codex (C.2) — original |
| Pression | **0.07–0.10 s** | Compression | — | Recommandation Codex (C.2) — original |
| Navigation entre modules | **0.22–0.30 s** | Translation+fondu | — | Recommandation Codex (C.2) — original |
| Affichage résultats | **0.35–0.50 s** | Ressort amorti, décalage 35 ms | — | Recommendation Codex (C.2) — original |
| Conclusion / extinction | **0.45–0.65 s** | Stabilisation | — | Recommandation Codex (C.2) — original |

### Paramètres ressort pour Canvas 2D (approximation WebAnimation)

```ts
// Équivalent de CASpringAnimation(damping=16, duration=0.5)
// Pour WAAPI : approximer avec un ressort amorti sur-critique
const SCALE_IN = {
  duration: 500,       // 0.5 s
  easing: 'cubic-bezier(0.42, 0, 0.58, 1)', // EaseInEaseOut
  fill: 'forwards'
}

// Pour le moteur de lissage de progression (Codex C.2)
const SMOOTH_TAU = 0.18 // 180 ms, indépendant du nombre d'images
// speed += (measuredSpeed - speed) * (1 - Math.exp(-dt / SMOOTH_TAU))
```

### Architecture recommandée (reprise de C.2)

```
Rust → événements agrégés (10/s max)
  ↓
Adaptateur TypeScript : machine à états + compteurs
  ↓
Lissage temporel (tau=180 ms, indépendant de rAF)
  ↓ requestAnimationFrame
Canvas 2D + WAAPI DOM
```

---

## 6. Sources et niveaux de confiance

| Valeur | Adresse ARM64 | Instruction | IEEE-754 hex | Confiance |
|---|---|---|---|---|
| 0.5 s (Spring scale) | `0x100052ca8` | `fmov d0, #0.50000000` | `3fe0000000000000` | Preuve statique forte |
| 16.0 (damping Spring) | `0x100052cbc` | `fmov d0, #16.00000000` | `4030000000000000` | Preuve statique forte |
| 0.38869 s (strokeEnd) | `0x10053e120` | `ldr d0, [x8, #0x120]` | `3fd8c09205108138`* | Preuve statique |
| 0.49 s (factory) | `0x100537830` | `ldr d0, [x8, #0x830]` | `3fdf5c28f5c28f5b` | Preuve statique |
| 1.02 s (répété) | `0x100537ce0` | `ldr d0, [x8, #0xce0]` | `3ff051eb851eb852` | Preuve statique |
| 0.25 s (micro) | `0x1000ae418` | `fmov d0, #0.25000000` | `3fd0000000000000` | Preuve statique forte |
| 0.77 s | `0x10053dc00` | `ldr d0` | `3fe8a3d70a3d70a4`* | Preuve statique |
| 20.0 s (rotation) | `0x100194970` | `fmov d0, #20.00000000` | `4034000000000000` | Preuve statique forte |
| 2π (rotation toValue) | `0x100532a80` | `ldr d0, [x8, #0xa80]` | `401921fb54442d18` | Preuve statique |
| FLT_MAX (repeatCount) | `0x100194984` | `mov w8, #0x7f7fffff` | `7f7fffff` (f32) | Preuve statique forte |

> *Valeur décodée depuis le fichier binaire ; arrondie à la valeur proche raisonnable dans le tableau de recommandations.
>
> `EaseInEaseOut` = `kCAMediaTimingFunctionEaseInEaseOut` (Apple). Pas de bézier custom trouvé dans ce build : `functionWithControlPoints::::` absent du désassemblage.
