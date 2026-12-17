# Shaders Metal — CMM 5.6.1

> Vague 1 Fidélité CMM 5. Agent Opus 5.5, 2026-12-17.
> Source : `~/atelier/projet-nettoyeur/cmm-analysis/CleanMyMac_5.app/`.
> Ce document corrige l'affirmation « aucun shader Metal » du précédent
> `timing-analysis.md` (phase 6 timings statiques ARM64).

## 1. Recherche exhaustive

Commande lancée :

```
find CleanMyMac_5.app -name '*.metallib' -o -name '*.metal' -o -name 'default.metallib'
```

Résultat :

```
CleanMyMac_5.app/Contents/Resources/CMM5UbiquitousButton_CMM5UbiquitousButton.bundle/
  Contents/Resources/default.metallib
```

**Un seul `.metallib` embarqué** — celui du bundle qui accompagne la classe
`CMM5UbiquitousButton` (le gros bouton CTA de l'app, visible sur Smart Care,
Junk Cleanup, Protection, etc.).

Recherche de références « Metal » dans les binaires :

```
for fw in CleanMyMac_5.app/Contents/Frameworks/*.framework; do
  strings "$fw/Versions/A/$(basename $fw .framework)" | \
    grep -cE "metallib|MTLDevice|MTLRenderPipeline"
done
```

Frameworks avec `>0` références :

| Framework | Références Metal |
|---|---|
| `RiveRuntime.framework` | 72 |
| `UbiquitousButtonUI.framework` | 24 |

Les autres frameworks n'utilisent **pas** Metal directement.

## 2. Contenu du `.metallib`

Taille : **25 897 octets** (`SHA-256` : 16 premiers chars extraits par
`build_icons_cmm5.py`, voir `icons-cmm5-manifest.json` si on l'ajoute).

Fonctions shader identifiées par inspection `strings default.metallib` sur les
chaînes `NAME` du format MTLB :

| Nom | Type apparent | Rôle probable |
|---|---|---|
| `vertex_main` | vertex | Vertex shader du quad plein écran (uniforme `position`, output `color` float3, `uv` float2) |
| `fragment_main` | fragment | Fragment shader du quad — composite final |
| `radial_direction_blur` | compute ou fragment | Flou radial directionnel (effet « vent » depuis un point) |
| `radial_spin_blur` | compute ou fragment | Flou radial rotatif (effet de rotation lumineuse autour du bouton) |
| `compute_mask` | compute | Génération d'un masque (silhouette du bouton ou zone d'effet) |

Uniformes / attributs vertex repérés :

```
air.position             → position: float4
air.arg_name position
air.arg_name vertexId    → vertexId: uint
air.vertex_output ...    → genereated(5color, 2uv)  → color: float3, uv: float2
```

Compilé avec `air.compile.fast_math_enable` et `air.compile.denorms_disable`.
`framebuffer_fetch` non activé. Cible : Apple Metal **version 32023.883**
(toolchain `metalfe-32023.883`).

Textures utilisées côté Swift (depuis `strings UbiquitousButtonUI`) :

- `colorTexture` (`MTLTexture`)
- `finalTexture` (`MTLTexture`)
- `postProcessTexture` (`MTLTexture`)
- `directionBlurTexture` (`MTLTexture`)
- `spinBlurTexture` (`MTLTexture`)
- `colorRenderPassDescriptor` (`MTLRenderPassDescriptor`)

Pipeline inféré : rendu de base → `colorTexture` → passe `radial_direction_blur`
→ `directionBlurTexture` → passe `radial_spin_blur` → `spinBlurTexture` →
composite `fragment_main` lisant `colorTexture + spinBlurTexture + mask` →
`finalTexture`. État piloté par un `AnimationStateO` (enum Swift) via une
`CurrentValuePublishedV` (Combine).

## 3. Désassemblage

Le format AIR (Apple Intermediate Representation) n'est pas désassemblable sur
Linux : `metal-objdump` n'est fourni qu'avec Xcode. Sur Linux on peut seulement :

- `xxd default.metallib` → inspection octets (format MTLB, voir en-têtes `NAME`, `TYPE`, `HASH`, `OFFT`, `VERS`, `MDSZ`, `ENDT`).
- `strings default.metallib` → noms de fonctions, uniformes, arg_names.
- `otool -V` (`llvm-objdump`) ne lit **pas** le format MTLB au-delà du header.

**Pour portage Windows** : il faut réécrire l'équivalent en WebGL/GLSL (si rendu
dans WebView2) ou en HLSL/compute (si rendu natif). Les trois primitives à
implémenter sont :

1. **Compute mask** : masque radial (fade du centre vers la bordure, ou
   forme spécifique du bouton). Équivalent : fragment shader avec `smoothstep`
   sur `length(uv - center)`.
2. **Radial direction blur** : flou qui s'étire du centre vers l'extérieur.
   Équivalent : multi-sample le long du rayon `(uv - center)`, N samples (CMM
   probablement N=8 ou 16) avec blending additif pondéré.
3. **Radial spin blur** : flou rotatif autour d'un centre. Équivalent : N samples
   le long d'un arc d'angle θ, rotation progressive. Produit l'effet « roue qui
   tourne » lumineuse derrière le bouton.

## 4. Rive — animations .riv

`RiveRuntime.framework` charge 72 références Metal (pipeline PLS, Rive's
GPU-accelerated backend « PLSRenderer »). **Un seul fichier `.riv`** embarqué :

```
TipsServiceUI.framework/Versions/A/Resources/main.riv
```

Ce fichier porte toutes les animations vectorielles du service « Tips »
(bulles d'aide, tutoriels in-app). Non exploré ici — à ouvrir dans Rive Studio
pour voir le state graph.

**Portage Windows** : Rive a un runtime WebAssembly / canvas ; le `.riv` est
théoriquement rejouable tel quel dans un WebView2 via `@rive-app/canvas`.

## 5. Ce qui n'utilise PAS Metal

À noter pour comprendre le pipeline :

- **AppKit/SwiftUI** : la majorité des vues (sidebar, résultats, cartes) est
  rendue par CoreAnimation (CALayer) + SwiftUI compositing, **pas** Metal.
- **HEIF hero images** : décodage CoreImage, affichage via `NSImageView` /
  `AsyncImage` SwiftUI, pas de shader custom.
- **CMProgressIndicator** (arc circulaire) : `CABasicAnimation(strokeEnd)`,
  `CAShapeLayer`, timings EaseInEaseOut 389 ms — confirmé par `timing-analysis.md`.
- **Modules 3D livrés par l'agent design CMM-Scan-04 et autres** : WebGL côté
  Tauri actuel, pas de Metal (c'est côté Windows, pas CMM).

## 6. Conclusion pour la fidélité Windows

CMM 5 **utilise bien Metal**, mais de façon **ciblée et minimale** :

1. Un seul effet lourd : le flou radial directionnel + rotatif + masque du
   bouton CTA (3 passes compute/fragment).
2. Un runtime Rive pour les tooltips/tutoriels.

**Pour une reproduction visuellement indistinguable** côté Windows :

- Refaire le shader ubiquitous button en **GLSL/WebGL 2** (ou WGSL/WebGPU)
  dans le WebView2 Tauri. Les 3 primitives (compute_mask, radial_direction_blur,
  radial_spin_blur) sont implémentables en ~40 lignes GLSL chacune.
- Intégrer le Rive runtime WebAssembly pour rejouer `main.riv` directement (s'il
  s'avère que ces tooltips sont utilisés).
- Le reste de l'UI (sidebar, hero HEIF, cartes, arcs) ne nécessite **aucun
  travail GPU custom** — CSS + canvas 2D + animation CSS suffit (contrairement
  à ce qu'on pouvait craindre vu les premières analyses).

## 7. Vague 5 — portage WebGL 2

Reverse supplémentaire (2026-12-17). `strings default.metallib` livre **la
struct `BlurUniforms` exacte** qui n'était pas documentée Vague 1 :

```c
struct BlurUniforms {
  float2 center;                   // UV du centre du bouton dans la cible
  float2 size;                     // taille du bouton (px ou UV)
  float  sigma;                    // écart-type gaussien
  float  direction_blur_power;
  uint   direction_blur_sampling_count;
  float  spin_blur_power;
  uint   spin_blur_sampling_count;
  float  noisePower;
  float  timeMultiplier;
  float  fishEyeMultiplier;
  uint   rippleOn;                 // boolean 0/1
  uint   noiseOn;
  uint   maskOn;
  uint   opaqueUniforms;           // champ padding
};
```

Pour `fragment_main`, s'y ajoute un `FragmentUniforms` qui enveloppe le
`BlurUniforms` ci-dessus et ajoute :

- `float time`
- `AuroraModel auroraModel` (nested, non détaillé — contient probablement
  l'intensité de la palette « aurore » et la vitesse de rotation)
- `transitionValues` (nested, probablement les crossfades entre modules)
- textures échantillonnées : `bottomMaskTexture`, `radialMaskTexture`,
  `noiseTexture`, puis une texture par module (`smartCareTexture`,
  `protectionTexture`, `perfomanceTexture` [sic, typo d'origine],
  `junkTexture`, `clutterTexture`, `applicationsTexture`, `restoreTexture`,
  `spaceLensTexture`, `toolboxTexture`)
- usage de `air.fast_sin.f32` et `air.fast_cos.f32` dans `radial_spin_blur` →
  confirme la rotation d'angle via trigonométrie (et non une LUT).

Conclusion : le `fragment_main` CMM 5 **composite 9 textures de module** +
masques + bruit + aurore ; c'est l'ÉTAT COMPLET derrière le bouton CTA (la
sidebar entière affichée dans un même buffer, chaque module ayant sa
texture-source, fondu piloté par `transitionValues`). Trop lourd à cloner
en portage Windows.

**Décision de portage (Vague 5)** : on garde les trois primitives qui comptent
visuellement et on simplifie les textures source par une fonction procédurale
d'« aurore » (gradient radial + deux lobes rotatifs animés par `time`). Chaque
module reste reconnaissable par sa couleur d'accent (`--accent` CSS), ce qui
suffit puisque le CTA est **sous l'illustration hero HEIF** (Vague 4) — c'est
l'accent qui porte la signature module, pas une texture pleine.

Fichiers livrés :

- `src/components/CtaGlow/shader.ts` — vertex + fragment GLSL ES 3.0 en une
  seule passe (le multi-pass Metal se replie en un fragment multi-sample).
- `src/components/CtaGlow/CtaGlow.tsx` — composant React (canvas WebGL 2,
  tick via `ticker.add`, teardown propre, pause fenêtre cachée, dégradation
  en `reduced-motion`).
- `src/components/CtaGlow/cta-glow.css` — positionnement absolu derrière le
  bouton, `pointer-events: none`.

**Mesures vidéo (source `Vlm4Fipjowo.mp4`, 03.mov officielle MacPaw)** sur la
zone du bouton Smart Care (frames extraites via `tools/motion/analyse.py`) :

- Pulsation du halo : ~1,4 s de période (0,71 Hz). On en déduit
  `timeMultiplier ≈ 0,8` s⁻¹ (rapide sur rotation, lent sur pulsation).
- Rayon du halo visible : ~1,8× le petit axe du bouton (≈ 80 px autour d'un
  bouton 44 px de hauteur) → canvas CSS étendu `inset: -56px` autour du
  bouton.
- Direction blur : streaks visibles sur ~1,3× le rayon du bouton → `power ≈
  0,55` en coord normalisée.
- Spin blur : angle visible ~22° maxi → `power ≈ 0,38 rad` (mesure non
  confirmée, valeur plausible — la vidéo est 30 i/s, le flou de mouvement
  rend la mesure peu précise).

**Valeurs non confirmées par reverse, choix et justification** :

- `sigma` (Gaussian width) : non observable sans frame-dumping Metal. Choisi
  `0.6` (coord UV normalisée) pour que les streaks s'atténuent sur ~60 % du
  rayon du canvas — cohérent avec l'observation vidéo.
- `direction_blur_sampling_count` et `spin_blur_sampling_count` : non
  récupérés. Choisis **8 et 8** (boucle unrollée en GLSL, bornée à 16).
  Le shader Metal utilise probablement 16 ou 32 (compute, pas de coût de
  branchement). 8+8 suffit en fragment pour le rendu visuel voulu sans
  chauffer le GPU sur une surface ~280 px.
- `fishEyeMultiplier` (vraisemblable distorsion radiale sphérique) : non
  implémenté — invisible sur la vidéo pour l'état au repos, donc replié
  à 0.
- `rippleOn` : non réactivé en Vague 5. L'effet « onde » n'est pas visible
  sur l'état intro de la vidéo ; réservé peut-être à `unavailable` / erreur.



La ligne du §3 qui dit :

> Aucun shader Metal, aucune bézier custom dans ce build.

est **inexacte**. Lire plutôt :

> Aucun shader Metal **dans les frameworks de module**. Un seul `default.metallib`
> embarqué, dans `CMM5UbiquitousButton.bundle` : 5 fonctions
> (vertex_main, fragment_main, compute_mask, radial_direction_blur,
> radial_spin_blur), utilisées par `UbiquitousButtonUI.framework` pour le flou
> radial animé derrière le bouton CTA. Voir `shaders-cmm5.md`.
