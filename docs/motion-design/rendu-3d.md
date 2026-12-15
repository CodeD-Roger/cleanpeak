# Rendu 3D, shaders et particules pour CleanPeak — étude et décision

Contexte : interface Tauri, donc **WebView2 (Chromium) sous Windows** et **WKWebView (WebKit)
sous macOS**. Les deux exposent WebGL2 ; WebGPU est disponible dans WebView2 récent mais pas de
façon garantie dans WKWebView sur macOS 12.5–14. Cible : 60 i/s, aucune boucle au repos, mode
machine modeste, mouvement réduit.

## 1. Les options

| | WebGL2 brut | Three.js | WebGPU |
|---|---|---|---|
| Poids ajouté | 0 (≈ 15 Ko de notre code) | ≈ 150–180 Ko min+gzip pour un sous-ensemble utile | 0 (API native) |
| Disponibilité | WebView2 ✓, WebKit macOS 12.5+ ✓ | idem (au-dessus de WebGL2) | WebView2 ✓ ; WebKit seulement macOS 26+ / Safari 26 : **non garanti** |
| Matériaux | à écrire (GLSL) | `MeshPhysicalMaterial` (clearcoat, sheen, transmission, anisotropie), PMREM pour les reflets d'environnement | à écrire (WGSL) |
| Post-traitement | à écrire (FBO, flou, bloom) | `EffectComposer`, `UnrealBloomPass`, `pmndrs/postprocessing` | à écrire, mais compute shaders |
| Particules | `gl.POINTS` + CPU, ou feedback de transformation | `Points`, `InstancedMesh` | compute : millions de particules |
| Contrôle de la boucle | total (notre `ticker`) | possible (`renderer.setAnimationLoop(null)` + rendu à la demande) | total |
| Chargement de modèles | non | glTF, Draco, KTX2 | non |

## 2. Ce que Three.js apporterait vraiment

- **Reflets d'environnement préfiltrés (PMREM)** : c'est le plus gros écart de qualité entre un
  rendu « amateur » et un rendu de catalogue. Un HDRI de studio flouté par rugosité donne aux
  matières brillantes leur crédibilité. Faisable à la main (cubemap + mipmaps filtrées) mais long.
- **`MeshPhysicalMaterial`** : clearcoat (vernis), sheen (velours), irisation, transmission
  (verre dépoli). Notre ardoise n'en a pas besoin ; un futur objet en verre si.
- **Post-traitement** : bloom physiquement plausible (seuil + flou mip-chain), profondeur de champ
  (bokeh), aberration chromatique légère, grain. La profondeur de champ est l'outil d'entrée mesuré
  sur la référence (objets flous → nets) : à prévoir pour d'autres animations.
- **glTF** : si un jour un objet est modélisé dans Blender plutôt que généré par code.

## 3. Décision pour l'animation n° 1

**WebGL2 brut.** Raisons :

1. La scène est un seul objet procédural (pavé chanfreiné) + une matière écrite à la main ; un
   moteur généraliste n'ajoute rien qu'on n'écrive en ~400 lignes, et la règle de la maison est
   « pas de dépendance de confort ».
2. Le contrôle exact de la boucle est indispensable : rendu seulement quand quelque chose bouge,
   horloge pilotée pour l'enregistrement image par image, niveaux de qualité.
3. Le reflet d'environnement est approximé analytiquement (« ciel d'atelier » : panneau diffus
   au-dessus, plus clair vers l'arrière) : suffisant pour une pierre satinée, pas pour du chrome.

**Quand passer à Three.js** : dès qu'une animation demande un des trois points suivants —
matière physique complexe (verre, vernis), reflets d'environnement HDRI, ou chaîne de
post-traitement (bloom réel, profondeur de champ). On l'importera alors **par module**
(`three/src/...` + tree-shaking), chargé seulement par la scène qui en a besoin.

**WebGPU** : pas avant que macOS minimal supporté l'expose dans WKWebView ; à reconsidérer pour
un système de particules massif (compute), avec repli WebGL2 obligatoire.

## 4. Techniques retenues (catalogue réutilisable)

| Technique | Où | Pourquoi |
|---|---|---|
| fBm de bruit de valeur, rotation entre octaves | matière | motif sans répétition visible, coût réglable (octaves selon le niveau) |
| Relief par gradient de surface (dérivées écran, Mikkelsen) | ardoise | relief sans 3 évaluations de bruit supplémentaires ; les dérivées doivent être hors branchement |
| GGX + Smith + Fresnel de Schlick | éclairage | le standard des moteurs PBR ; rugosité pilotable (craie mate → pierre satinée → humide) |
| Tonalité ACES + sortie sRGB + tramage triangulaire ±1/255 | sortie | supprime les bandes des fonds sombres (défaut n° 1 des dégradés sombres en 8 bits) |
| Alpha prémultiplié | ombre, grains | composition correcte des bords doux |
| Ombre de contact analytique (SDF de rectangle arrondi) | sol | profondeur immédiate, coût nul ; sa largeur traduit l'élévation |
| Grains en tableaux typés préalloués, PRNG déterministe | particules | zéro allocation par image ; enregistrements reproductibles |
| Lumière rasante mobile | front | c'est elle qui « révèle » la matière : principe d'éclairage de studio |
| Surcroît d'exposition bref (+9 %, retombée exponentielle) | fin | mesuré sur la référence (+8 %, ~650 ms) : la lumière dépasse puis se pose |

## 5. Pièges notés

- `loseContext()` au démontage tue le contexte du **même** canvas pour le remontage suivant
  (StrictMode monte deux fois) : libérer programmes/tampons un à un. Gérer `webglcontextlost`
  (`preventDefault`) et `webglcontextrestored` (reconstruction) : un reset du pilote GPU arrive
  sous Windows.
- `dFdx`/`dFdy` dans un `if` non uniforme : résultat indéfini (artefacts en damier sur certains GPU).
- Ce VPS n'a pas de GPU : le WebGL y est rendu par SwiftShader. Les enregistrements sont exacts en
  image (horloge pilotée) mais les mesures de vitesse n'y valent rien : à mesurer sur une vraie
  machine Windows (Intel UHD = plancher réaliste).
