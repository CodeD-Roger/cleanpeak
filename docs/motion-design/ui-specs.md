# Specs UI — CleanMyMac X 4.15.15 (reverse engineering statique)

> Source : NIBArchive (9 NIBs), CAR catalog (619 assets), ObjC metadata (113 730 lignes),
> localization strings (en.lproj). Accord MacPaw/EnixLab, 2026-12-15.

---

## 1. Fenêtre principale — ModulesListWindow

Classe Swift : `_TtC10CleanMyMac17ModulesListWindow`  
Contrôleur : `_TtC10CleanMyMac27ModulesListWindowController`

| Propriété | Valeur |
|---|---|
| Frame fenêtre | `{{196, 240}, {185, 335}}` → 185 × 335 px |
| Vue interne (sidebar) | `{{21, 21}, {143, 293}}` → offset (21, 21), 143 × 293 px |
| Conteneur | `_TtC8CMMUIKit16HoveredScaleView` sur `_TtC8CMMUIKit17RoundedShadowView` |
| Titre | `NSWindowTitle = false` (pas de barre titre) |
| Restauration | `NSWindowIsRestorable` présent |

La fenêtre est un panneau flottant 185 px de large. Elle n'a pas de barre de titre standard.

---

## 2. Sidebar — Navigation modules

### 2.1 Disposition

La sidebar fait **143 px** de large, centrée dans la fenêtre (marge de 21 px de chaque côté).  
Hauteur : **293 px** visible dans la vue.

### 2.2 Modules (ordre de la sidebar)

| Ordre | Nom affiché | Clé interne | Icône CAR |
|---|---|---|---|
| 1 | Smart Scan | SmartScan | SmartScanModuleIcon |
| — | *(séparateur)* | — | — |
| 2 | System Junk | SystemJunk | SystemJunkModuleIcon |
| 3 | Mail Attachments | Mail | MailAttachmentsModuleIcon |
| 4 | Photo Junk | Photos | PhotoJunkModuleIcon |
| 5 | Trash Bins | TrashBins | TrashBinsModuleIcon |
| 6 | Large & Old Files | LAOF | LAOFModuleIcon |
| — | *(séparateur groupe "Protection")* | — | — |
| 7 | Malware Removal | Malwares | MalwaresModuleIcon |
| 8 | Privacy | Privacy | PrivacyModuleIcon |
| — | *(séparateur groupe "Speed")* | — | — |
| 9 | Maintenance | Maintenance | MaintenanceModuleIcon |
| 10 | Optimization | Optimization | OptimizationModuleIcon |
| — | *(séparateur groupe "Files")* | — | — |
| 11 | Applications | Uninstaller | UninstallerModuleIcon |
| 12 | Updater | Updater | UpdaterModuleIcon |
| 13 | Extensions | Extensions | ExtensionsModuleIcon |
| 14 | File Manager | FileManager | FileManagerModuleIcon |
| 15 | Shredder | Shredder | ShredderModuleIcon |

Groupes (depuis `Localizable.strings`) :
- `"GroupName_Protection"` = **"Protection"**
- `"GroupName_Speed"` = **"Speed"**
- `"GroupName_Files"` = **"Files"**

### 2.3 Icônes

Format CAR (CoreUI). Taille standard : **512 × 512 px** (source), affichée ~24–28 px dans la sidebar.  
Vue ObjC : `moduleIconParallaxImageView` → effet de parallaxe sur chaque icône.

Propriété `moduleGlowColor` (NSColor) + `moduleGlowEnabled` (Bool) : chaque module expose une
couleur d'accent pour son halo de sélection.

---

## 3. Smart Scan — Intro

Contrôleur : `_TtC10CleanMyMac28SmartScanIntroViewController`

| Propriété | Valeur |
|---|---|
| Bouton principal | `{{49, 35}, {362, 44}}` → 362 × 44 px |
| Titre | "Welcome to CleanMyMac X" |
| Sous-titre | "Start with a nice and thorough scan of your Mac." |
| Label bouton | "Let's Get Started!" |
| Police bouton | `.AppleSystemUIFont` (SF Pro Regular) |
| Couleur bouton | `NSColorName = controlColor` (adaptive système) |
| Priorité de hugging | `{251, 750}` |

Attribut custom NIB : `cmm_fontKerning` → kerning personnalisé actif sur ce contrôleur.  
Couleur texte (NSWhite) : `0.602715373` → **#9A9A9A** (gris moyen adaptatif).  
Blanc opaque présent : `NSWhite=0.6666667, alpha=1` → **#AAAAAA**.

---

## 4. Smart Scan — Progression

Contrôleur : `_TtC10CleanMyMac31SmartScanProgressViewController`  
Vue collection : `_TtC10CleanMyMac36SmartScanProgressCollectionViewGroup` → `NSCollectionView`

| Propriété | Valeur |
|---|---|
| Frame vue principale | `{840, 382}` → 840 × 382 px |
| NSCollectionView origin | `{0, 0}` |
| ScrollView | `_TtC8CMMUIKit22UnscrollableScrollView` → scroll désactivé |
| Background | `NSColor NSWhite=1 alpha=0` → transparent |

Textes de progression (SmartScanModule.strings) :
- En attente : `"ScanProgress_WaitingText"` = **"Waiting..."**
- Titre : `"ScanProgress_DescriptionTitle"` = **"Looking at it..."**
- Sous-titre : `"ScanProgress_DescriptionSubtitle"` = **"Give me a moment. We all wish it was easy as pie."**

### 4.1 Éléments Smart Scan (cards)

Chaque item = `SmartScanItemViewController` : `{{-2, 16}, {62, 19}}` pour le label.  
Font : `.AppleSystemUIFontMedium` (SF Pro Medium).

| ID | Titre | Description | En cours | OK | Rien trouvé |
|---|---|---|---|---|---|
| Cleanup | "Cleanup" | "Removes unneeded junk" | "Looking for unneeded files..." | "Clean" | "No junk found" |
| Protection | "Protection by [partner]" | "Neutralizes potential threats" | "Determining potential threats..." | "Protected" | "No threats found" |
| Speed | "Speed" | "Increases system performance" | "Defining suitable tasks..." | "Optimized" | "No tasks to run" |
| Laof | "Large & Old Files" | "Helps you dump unneeded stuff" | "Looking for heavy old stuff..." | "Tidy" | "Nothing found" |

---

## 5. Smart Scan — Résultats brefs (BriefResults)

| Clé | Texte |
|---|---|
| `BriefResults_NothingToClean` | "Wow! You've got it all covered." |
| `BriefResults_DescriptionTitle` | "Alright, here's what I've found." |
| `BriefResults_DescriptionSubtitle` | "All of the tasks to keep your Mac clean, safe, and optimized are waiting. Run them all at once!" |
| `CleanupCompleteTitle_CleanupComplete` | "Cleanup complete" |
| `CleanupCompleteTitle_CleanedSuffix` | "Cleaned" |
| `SmartScanCleanupCompleteTitle_CheersFormat` | "Well done!" |
| `SmartScanCleanupCompleteSubtitle_CheersFormat` | "Your Mac is in great shape." |

Compteur valeurs : `"SmartScanItemCounterTitle_OK"` = **"OK"**, `"..._NotAvailable"` = **"N/A"**

---

## 6. Scan circulaire — ScanProgressViewController

Contrôleur : `_TtC10CleanMyMac26ScanProgressViewController`

| Propriété | Valeur |
|---|---|
| Frame cercle de progression | `{{305, 222}, {280, 280}}` → 280 × 280 px |
| Icône au centre | `SystemJunkModuleIcon`, source `{512, 512}`, type `NSImage` |
| Vue parallaxe icône | `_TtC8CMMUIKit17ParallaxImageView` |
| Outlet | `moduleIconParallaxImageView` |

Le cercle est positionné à (305, 222) dans la vue parente (zone contenu ~840 px de large → centré).

---

## 7. Grant Access — SmartScanGrantAccessViewController

| Propriété | Valeur |
|---|---|
| Frame vue | `{{10, 0}, {470, 250}}` → 470 × 250 px |
| Priority | `{750, 748}` |
| Outlet | `accessViewContainer` |

---

## 8. Résultats détaillés — DetailedScanResultsViewController

| Propriété | Valeur |
|---|---|
| Frame vue | `{371, 479}` → 371 × 479 px |
| Vue interne | `_TtC10CleanMyMac47DetailedScanResultsViewControllerMasterListView` |

---

## 9. Indicateurs de chargement

### LoadingProgressIndicatorView
Contrôleur : `_TtC10CleanMyMac28LoadingProgressIndicatorView`

| Propriété | Valeur |
|---|---|
| Label spinner | `{{42, 20}, {63, 16}}` → 63 × 16 px, texte "Loading…" |
| Police | `.AppleSystemUIFont` → `System` |
| Couleur label | `NSColorName = controlColor` |
| Couleur fond | NSWhite=`0.602715373` → **#9A9A9A** |
| Couleur secondaire | NSWhite=`0.6666667`, alpha=1 → **#AAAAAA** |
| NSRGB accent | `0.6922 0.7184 0.7462` → **#B1B7BE** |
| NSRGB accent clair | `0.7451 0.7686 0.7922`, alpha=1 → **#BEC4CA** |

Attribut custom : `cmm_hasDarkBackground` (Bool) → la vue adapte ses couleurs.

### ActivationProgressIndicatorView
Classe : `CMApplicationScanProgressIndicator` (NSProgressIndicator)

| Propriété | Valeur |
|---|---|
| Frame spinner | `{{20, 118}, {36, 36}}` → 36 × 36 px |
| Vue parente | `{750, 750}` |
| Animation | `startImmediately = true` |

---

## 10. Typographie

| Usage | Famille | Poids | Référence NIB |
|---|---|---|---|
| Corps, labels | SF Pro | Regular | `.AppleSystemUIFont` → `System` |
| Emphase, titres | SF Pro | Medium | `.AppleSystemUIFontMedium` |
| Kerning | Custom | — | `cmm_fontKerning` (attribut booléen) |

Pas de taille de police explicite dans les NIBs (tailles déduites des frames + timing).

---

## 11. Couleurs de référence

| Rôle | Espace | Valeur brute | Hex |
|---|---|---|---|
| Texte secondaire | NSWhite | 0.602715373 | `#9A9A9A` |
| Texte tertiaire | NSWhite + alpha=1 | 0.6666667 | `#AAAAAA` |
| Teinte douce | NSRGB | 0.6922/0.7184/0.7462 | `#B1B7BE` |
| Teinte claire | NSRGB | 0.7451/0.7686/0.7922 | `#BEC4CA` |
| Contrôle adaptif | System | controlColor | CSS: `AccentColor` / `ButtonFace` |
| Fond transparent | NSWhite | 1, alpha=0 | `transparent` |
| Fond adaptatif sombre | — | cmm_hasDarkBackground | mode sombre détecté |

---

## 12. Boutons principaux (Common)

| Clé | Label |
|---|---|
| `ButtonTitle_Run` | "Run" |
| `ButtonTitle_Scan` | "Scan" |
| `ButtonTitle_Clean` | "Clean" |
| `ButtonTitle_Remove` | "Remove" |
| `ButtonTitle_Stop` | "Stop" |
| `ButtonTitle_View` | "View" |
| `ButtonTitle_OK` | "OK" |
| `ButtonTitle_Cancel` | "Cancel" |
| `ButtonTitle_SelectAll` | "Select All" |
| `ButtonTitle_DeselectAll` | "Deselect All" |
| `BackButtonTitle_Back` | "Back" |
| `BackButtonTitle_BackToResults` | "Back to Summary" |

---

## 13. Timings d'animation (depuis timing-analysis.md)

| Animation | Durée | Courbe | Notes |
|---|---|---|---|
| Entrée item (scale) | 0.500 s | EaseInEaseOut + spring damping=16.0 | Apparition carte SmartScan |
| Progression arc | 0.389 s | EaseInEaseOut | Arc de progression circulaire |
| Spinner rotation | 20 s × ∞ | linéaire, repeatCount=FLT_MAX | Rotation continue |
| Transition factory (×4) | 0.490 s | EaseInEaseOut | Changements de module |
| Micro-animations (×2) | 0.250 s | EaseInEaseOut | Hover, press |
| Animation longue répétée | 1.020 s | — | Boucle de scan |
| Animation courte | 0.770 s | — | Transition rapide |

**Conclusion** : zéro shader Metal, zéro courbe de Bézier custom. Tout est EaseInEaseOut ou
linéaire. La "magie" vient des springs (damping=16) + de la chorégraphie par délais.

---

## 14. Accessibilité

| Clé | Valeur |
|---|---|
| `VoiceOver_Sidebar` | "Sidebar" |
| `BriefResults_Accessibility_ResultsArea` | "Problem areas" |
| `BriefResults_Accessibility_ResultsItem_Format` | "%@ area" |

---

*Généré le 2026-12-15 — Phase 1 complète.*
