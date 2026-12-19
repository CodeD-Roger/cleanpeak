# Specs UI complètes — CleanMyMac 5 (+ legacy CleanMyMac X)

> Phase 6 — Tâche 3. Dépôt `projet-nettoyeur`, `reproduction-fidelite`.
> Agent Opus 5.5, 2026-12-16. Lecture seule sur
> `~/atelier/projet-nettoyeur/cmm-analysis/CleanMyMac_5.app/`. Accord de
> recherche MacPaw / EnixLab du 2026-12-15 — décompilation autorisée.

---

## Avertissement — ce qu'on sait, ce qu'on ne sait pas

**Pas de NIB pour les vues principales.** CleanMyMac 5 n'embarque **aucun** XIB/NIB
pour ses propres écrans : tout est construit par code (SwiftUI + AppKit avec SnapKit).
Les 38 fichiers `*.nib` du bundle appartiennent à des dépendances tierces
(Sparkle, MacPawAccount, AppAuth, GTM, GoogleAPI, SwiftyDropbox, AnalyticsService) ;
aucun ne décrit une vue de l'app. Vérifié par :

```
find CleanMyMac_5.app -name "*.nib" \
    ! -path "*Sparkle*" ! -path "*MacPawAccount*" ! -path "*AppAuth*" \
    ! -path "*GTM*" ! -path "*Google*" ! -path "*Swifty*" \
    ! -path "*LoginItems*" ! -path "*AnalyticsService*"
# → 0 résultat
```

**Deux produits, deux arborescences.** Le fichier `ui-specs.md` existant documente
**CleanMyMac X 4.15.15** (15 modules séparés : SystemJunk, MailAttachments, PhotoJunk,
TrashBins, LAOF, Malware, Privacy, Maintenance, Optimization, Uninstaller, Updater,
Extensions, FileManager, Shredder + SmartScan). Le bundle analysé ici est
**CleanMyMac 5.6.1** qui a **fusionné** cette liste en **10 modules** (voir § 3).
Les deux séries de specs sont présentées côte à côte quand c'est utile.

**Sources utilisées.**
- 46 fichiers `en.lproj/Localizable.strings` parsés (UTF-16, un par framework/bundle) :
  script `parse_strings.py` + `dump_all.py` dans
  `/tmp/claude-1000/s/748144811520/scratchpad/tache3/`.
- Noms de classes ObjC/Swift extraits par `strings -a <framework-binary>` (règle du
  préfixe `_TtC<len><module>` + helpers), 168 classes dans MainAppUI, ~600 au total
  sur les frameworks majeurs : `scratchpad/tache3/framework-classes.txt`.
- Catalogues `Assets.car` déjà décodés dans
  `~/atelier/projet-nettoyeur/cmm-analysis/exports/assets/` (36 bundles,
  carfile-json + images extraites + `manifest.json`).
- `ui-specs.md` existant (dimensions et couleurs CMM X), `timing-analysis.md`
  (timings d'animation ARM64), `architecture-summary.md` (découpage frameworks).

**Ce qui n'est pas mesurable.** Les dimensions exactes (frames, padding, margins),
les tailles de police en points, et l'auto-layout fin : **non récupérables** depuis
un binaire strippé construit sans XIB. On ne peut donner que :
1. ce que l'existant `ui-specs.md` a déjà mesuré sur CMM X (frames codés en dur
   dans les classes Window) ;
2. les textes affichés (via `.strings`) ;
3. la hiérarchie de vues (via les noms de classes Swift) ;
4. les icônes et parties graphiques (via `.car`).

Ce qui est écrit « non déterminé — vue SwiftUI/AppKit programmatique » signifie :
*mesurable seulement par capture d'écran ou instrumentation runtime sur macOS*,
pas par analyse statique sur Linux.

---

## 1. Fenêtre principale et chrome

### 1.1 Fenêtre — MainWindow (CMM 5)

Classes Swift (framework `MainAppUI`) :

| Rôle | Classe |
|---|---|
| Fenêtre racine | `_TtC9MainAppUIMainWindow` (hérite `NSWindow`) |
| Variante arrondie | `_TtC9MainAppUIRoundedWindow` |
| Contrôleur | `_TtC9MainAppUIMainWindowController` |
| Conteneur de vues | `_TtC9MainAppUIMainWindowContainerView` |
| Contrôleur conteneur | `_TtC9MainAppUIMainWindowContainerViewController` |
| Overlay | `_TtC9MainAppUIMainWindowContainerOverlayPresenter` |
| Accessory de barre de titre | `_TtC9MainAppUITitleBarAccessoryView` (private) |

#### Dimensions

| Propriété | Valeur |
|---|---|
| Frame fenêtre | **non déterminé** — vue SwiftUI/AppKit programmatique (constantes dans le code machine, non visibles par `strings`) |
| Minimum / maximum | non déterminé |
| Masque de coins | `RoundedWindow` → coins arrondis via masque CALayer |
| Barre de titre | NSWindow natif, accessory custom (TitleBarAccessoryView) |

Note : l'alerte `ScreenResolutionAlert_*` (voir `MainApp.txt`) parle de « switch to full
screen » : l'app a donc une taille minimum au-dessous de laquelle elle recommande le
plein écran. Valeur du seuil : non récupérable.

Source : `_TtC9MainAppUI` dans `Frameworks/MainAppUI.framework/Versions/A/MainAppUI` ;
alerte dans `Contents/Resources/en.lproj/Localizable.strings`.

### 1.2 Fenêtre liste des modules — ModulesListWindow (CMM X, legacy)

**Depuis `ui-specs.md` existant** — valide pour CMM X 4.15.15 uniquement. CMM 5 n'a
plus de fenêtre liste séparée, la sidebar vit dans la fenêtre principale.

| Propriété | Valeur |
|---|---|
| Frame fenêtre | `{{196, 240}, {185, 335}}` → 185 × 335 px |
| Vue interne (sidebar) | `{{21, 21}, {143, 293}}` → offset (21, 21), 143 × 293 px |
| Conteneur | `_TtC8CMMUIKit16HoveredScaleView` sur `_TtC8CMMUIKit17RoundedShadowView` |

Source NIB : non — frame codé dans la classe Swift `_TtC10CleanMyMac17ModulesListWindow`
(voir `ui-specs.md` § 1 pour la trace d'extraction).

### 1.3 Barre de navigation — NavigationBarView (CMM 5)

| Rôle | Classe |
|---|---|
| Vue | `_TtC9MainAppUINavigationBarView` |
| Contrôleur | `_TtC9MainAppUINavigationBarViewController` |
| ViewModel | `_TtC9MainAppUINavigationBarViewModel` |
| Animateur zone traîne | `_TtC9MainAppUITrailingAreaCollapseAnimator` |

**Hiérarchie** (déduite du nom) : zone leading (titre du module actif ?) + zone
trailing collapsible (actions contextuelles, bouton principal « Scan/Run »,
bouton Settings, Notification Center). L'animateur `TrailingAreaCollapseAnimator`
suggère une transition fermée/ouverte pilotée quand la largeur de fenêtre change.

#### Dimensions
- Hauteur : non déterminée
- Mesurable sur capture après rebranchement runtime

Source : classes Swift, non texte.

### 1.4 Canvas — effet de fond

Classes : `_TtC9MainAppUICanvasView`, `_TtC9MainAppUICanvasViewController`,
`_TtC9MainAppUICanvasViewModel`.

Vue d'arrière-plan animée (les « auréoles » colorées qui changent par module :
`BackgroundGlowColor_*` dans les assets `fw-AssistantModule`, 6 teintes de
`start → critical → requiresAttention → fair → good → excellent`).

Assets associés : `DeviceGlow_Start`, `DeviceGlow_critical`, `DeviceGlow_fair`,
`DeviceGlow_good`, `DeviceGlow_excellent`, `DeviceGlow_requiresAttention`
dans `fw-AssistantModule`.

---

## 2. Sidebar — Navigation modules

### 2.1 CMM X — 15 modules (depuis `ui-specs.md` § 2)

Les 15 entrées, leurs clés internes et leurs icônes CAR sont documentées dans
`ui-specs.md` § 2.2 (table conservée telle quelle). Groupes :
`GroupName_Protection` / `GroupName_Speed` / `GroupName_Files`. Classe de la
fenêtre : `_TtC10CleanMyMac17ModulesListWindow`, frame **185 × 335 px**,
vue interne **143 × 293 px**.

### 2.2 CMM 5 — 10 modules (nouvelle arborescence)

Modules déduits des frameworks `*Module.framework` et de leur
`Localizable.strings` (clé `module_name` quand présente).

| Ordre | Nom affiché (`module_name`) | Framework | ViewController principal | Icône CAR (asset) |
|---|---|---|---|---|
| 1 | Smart Care | `SmartCareModule` | non publique (classes privées) | `fw-SmartCareModule/Sidebar_ModuleIcon_Active` |
| 2 | Cleanup | `JunkCleanupModule` | JunkCleanupViewControllerFactory | `fw-JunkCleanupModule/Sidebar_ModuleIcon_Active` |
| 3 | Applications | `ApplicationsModule` | ApplicationsViewControllerFactory | `fw-ApplicationsModule/Sidebar_ModuleIcon_Active` |
| 4 | My Clutter | `OrganizeModule` | OrganizeViewControllerFactory | `fw-OrganizeModule/Sidebar_ModuleIcon_Active` |
| 5 | Protection | `ProtectionModule` | ProtectionIntroViewController | `fw-ProtectionModule/Sidebar_ModuleIcon_Active` |
| 6 | Performance | `PerformanceModule` | PerformanceViewControllerFactory | `fw-PerformanceModule/Sidebar_ModuleIcon_Active` |
| 7 | Space Lens | `SpaceLensModule` | non publique | `fw-SpaceLensModule/Sidebar_ModuleIcon_Active` |
| 8 | Cloud Cleanup | `CloudStorageModule` | non publique | `fw-CloudStorageModule/Sidebar_ModuleIcon_Active` |
| 9 | My Tools | `ToolboxModule` | non publique | `fw-ToolboxModule/Sidebar_ModuleIcon_Active` |
| 10 | Assistant | `AssistantModule` | non publique | `fw-AssistantModule/` (plusieurs variantes) |

Variantes d'icône par module (manifest.json des frameworks) : `Active=On, HCM=Off`,
`Active=Off, HCM=Off`, et parfois `Active=On, HCM=On` (High Contrast Mode).

### 2.3 SidebarView — hiérarchie des classes

| Rôle | Classe |
|---|---|
| Vue | `_TtC9MainAppUISidebarView` |
| Contrôleur | `_TtC9MainAppUISidebarViewController` |
| ViewModel | `_TtC9MainAppUISidebarViewModel` |
| DataSource | `_TtC9MainAppUISidebarViewDataSource` |
| Adaptateur table | `_TtC9MainAppUISidebarTableDataAdapter` |
| Row view | `_TtC9MainAppUISidebarTableRowView` |
| Cell view (table) | `_TtC9MainAppUISidebarTableCellView` |
| Cell view model | `_TtC9MainAppUISidebarTableCellViewModel` |
| Cell view (item) | `_TtC9MainAppUISidebarCellView` |
| Fond de cellule | `_TtC9MainAppUISidebarCellViewBackground` |
| Item modèle | `_TtC9MainAppUISidebarItem` |
| Badge "New" | `_TtC9MainAppUINewLabelView`, `_TtC9MainAppUISidebarNewLabelView` |
| Badge état scan | `_TtC9MainAppUISidebarBadgeView` |

### 2.4 Dimensions

| Propriété | Valeur |
|---|---|
| Largeur sidebar | **non déterminé** — SwiftUI/AppKit programmatique |
| Hauteur ligne | non déterminé |
| Icône module (Active=On) | **46 × 40 px** @1x (depuis rendition CAR fw-MainAppUI, Scale=1, Dimension 1=1) — à confirmer sur capture |
| Badge "Done" (fw-MainAppUI/sidebar_badge_done) | non déterminé — asset présent |

Note : la sidebar de CMM X (143 px internes, fenêtre 185 px) ne correspond
**pas** à la sidebar de CMM 5 qui vit dans la fenêtre principale. L'implémentation
actuelle de CleanPeak (185 px) suit la mesure CMM X, pas CMM 5.

### 2.5 Accessibilité
- `VoiceOver_Sidebar` = **"Sidebar"** (clé commune, cf. `ui-specs.md` § 14).

Source : classes Swift (binaire MainAppUI). Sections 2.2 à 2.4 : non couvertes
par NIB.

---

## 3. Smart Care — module central (CMM 5, équivalent Smart Scan)

Framework `SmartCareModule`. Successeur fonctionnel du Smart Scan de CMM X.

### 3.1 Intro

| Clé | Texte affiché |
|---|---|
| `intro_title` | "Welcome to CleanMyMac" |
| `intro_screen_title` | "Smart Care" |
| `intro_subtitle` | "Start with a quick and extensive scan of your Mac." |
| `intro_screen_subtitle` | "Quick maintenance that takes care of the essentials." |
| `intro_category_quick_scan` | "Quick Scan" |
| `intro_category_security_check` | "Security Check" |
| `intro_category_system_tuneup` | "System Tune-up" |
| `ubiquitous_button_scan` | "Scan" |
| `ubiquitous_button_scan_stop` | "Stop" |
| `ubiquitous_button_run` | "Run" |
| `ubiquitous_button_run_stop` | "Stop" |

### 3.2 Dimensions
Non déterminées (programmatique). Dimensions existantes dans `ui-specs.md` § 3
(bouton 362 × 44) valent pour **SmartScan de CMM X**, pas directement pour
Smart Care de CMM 5 ; probable report d'ordre de grandeur mais à vérifier.

### 3.3 Progression
Cf. `ui-specs.md` § 4 (CMM X SmartScan — cercle 280 × 280 à (305, 222),
items 62 × 19, font `.AppleSystemUIFontMedium`). CMM 5 réutilise très
probablement les mêmes composants `CMProgressIndicator` (voir
`timing-analysis.md` : `CABasicAnimation("strokeEnd")` 0.389 s EaseInEaseOut).

### 3.4 Résultats

| Clé | Texte |
|---|---|
| `scan_results_title` | "Your tasks are ready to run. Look what we found:" |
| `card_scan_skipped_subtitle` | "stopped" |
| `junkCleanup_scan_result_itemsValueTitle` | "%@ of Junk to Clean" |
| `junkCleanup_scan_result_notFound` | "No Junk Found" |
| `applications_scan_result_itemsValueTitle` | "%@ Updates to Install" |
| `applications_scan_result_module_title` | "Vital Updates" |
| `applications_scan_result_notFound` | "No Updates to Install" |
| `applications_scan_result_no_connection` | "No Internet Connection" |
| `myClutter_laof_scan_result_itemsValueTitle` | "%@ large files to remove" |
| `myClutter_laof_scan_result_module_title` | "Large Files" |
| `myClutter_laof_scan_result_notFound` | "No large files to Remove" |
| `local_notification_scan_complete_title` | "Scan completed!" |
| `local_notification_clean_complete_title` | "Cleanup complete!" |

### 3.5 Hiérarchie (classes SmartCare — framework stripé)

Classes non visibles dans les symboles publics (SmartCareModule est stripé comme
le reste). Déductions depuis `SmartCareModule.framework` :
- Intro → ScanProgress → ScanResults → RunProgress → RunComplete (motif commun à tous
  les modules, cf. `architecture-summary.md`).
- Résultats : tuiles par domaine (Junk, Applications, MyClutter, Performance,
  Protection) avec titre dynamique `%@` + sous-titre `notFound`.

### 3.6 Assets

- `fw-SmartCareModule/ModuleIcon` (grande icône)
- `fw-SmartCareModule/Sidebar_ModuleIcon_Active` / `_Inactive`
- `fw-SmartCareModule/all-good` — état « tout va bien »
- `fw-SmartCareModule/byMacPaw`, `fw-SmartCareModule/MoonlockLogo` — badges partenaire
- `fw-SmartCareModule/checkmark`, `checkmark-mixed`, `error` — indicateurs de tuile
- `fw-SmartCareModule/intro-category-quick-scan`, `-security-check`, `-system-tuneup`

Source : `SmartCareModule.framework/Versions/A/Resources/en.lproj/Localizable.strings`
(149 clés) et `exports/assets/images/fw-SmartCareModule/`.

---

## 4. Junk Cleanup — nettoyage des fichiers système

Framework `JunkCleanupModule`. `module_name` = **"Cleanup"**.
Remplace les modules CMM X : SystemJunk, Mail Attachments, Trash Bins.

### 4.1 Intro

| Clé | Texte |
|---|---|
| `intro_screen_title` | "Junk Cleanup" |
| `intro_screen_subtitle` | "Clean your system to achieve maximum performance and reclaim more free space." |
| `intro_subtitle` | "Clean your system to achieve maximum performance\nand reclaim free space." |
| `intro_category_system_junk` | "System Junk" |
| `intro_category_mail_attachments` | "Mail Attachments" |
| `intro_category_trash_bins` | "Trash Bins" |

### 4.2 Progression

| Clé | Texte |
|---|---|
| `scan_progress_title` | "Looking for junk..." |
| `scan_progress_subtitle` | "Looking for junk and unneeded files." |

### 4.3 Résultats

| Clé | Texte |
|---|---|
| `scan_results_header_title` | "There are %@ of junk files on your Mac." |
| `scan_results_open_data_manager_button` | "Review All Junk" |
| `scan_results_nothing_found_title` | "Your Mac is pure!" |
| `scan_results_nothing_found_subtitle` | "There's nothing to be cleaned from your system." |

### 4.4 Groupes System Junk (12 groupes)

Chacun a un titre (`*_group_title`) et une description (`*_group_description`) :

| Clé groupe | Titre affiché |
|---|---|
| `system_junk_deleted_users` | "Deleted Users" |
| `system_junk_broken_login_items` | "Broken Login Items" |
| `system_junk_broken_preferences` | "Broken Preferences" |
| `system_junk_document_versions` | "Document Versions" |
| `system_junk_language_files` | "Language Files" |
| `system_junk_iOS_backup` | "iOS Device Backups" |
| `system_junk_user_cache` | "User Cache Files" |
| `system_junk_system_cache` | "System Cache Files" |
| `system_junk_user_logs` | "User Log Files" |
| `system_junk_system_logs` | "System Log Files" |
| `system_junk_xcode_junk` | "Xcode Junk" |
| `system_junk_universal_binaries` | "Universal Binaries" |
| `system_junk_xcode_caches` (sous-titre) | "Xcode Caches" |
| `system_junk_xcode_device_logs` (sous-titre) | "iOS Device Logs" |

### 4.5 Groupes Mail Attachments

| Clé | Titre |
|---|---|
| `mail_attachments_mail` | "Mail" |
| `mail_attachments_mail_downloads` | "Mail Downloads" |

### 4.6 Groupes Trash Bins

| Clé | Titre |
|---|---|
| `trash_bins_mail_trash` | "Mail Trashes" |
| `trash_bins_root_volume_trash` | "System Trash" (depuis description) |
| `trash_bins_mounted_trash` | "Mounted Trash Bins" |

### 4.7 Tuiles d'action (SmartCare)

| Clé | Texte |
|---|---|
| `tiles_action_review` | "Review" |
| `tiles_action_clean` | "Clean" |
| `tiles_system_junk_normal_title` | "%@ of System Junk Found" |
| `tiles_system_junk_completed_title` | "%@ of System Junk Removed" |

### 4.8 Hiérarchie de classes (JunkCleanupModule)

Principales (préfixe `_TtC17JunkCleanupModule`) :
- `JunkCleanupModuleCoordinator`
- `MailAttachmentsFlowCoordinator`, `SystemJunkFlowCoordinator`, `TrashBinsFlowCoordinator`
- `JunkCleanupIntroViewModelFactory`
- `JunkCleanupScanProgressViewModel`, `JunkCleanupCleanProgressViewModel`
- `JunkCleanupDataManagerViewModelFactory` (vue « Review All Junk »)
- `JunkCleanupScanningModelFactory`
- `JunkCleanupViewControllerFactory`

### 4.9 Dimensions
Non déterminées (programmatique).

### 4.10 Assets

Icônes de catégorie (`exports/assets/images/fw-JunkCleanupModule/`) :
`system-junk_category`, `system-junk_category_big`, et un asset par groupe
(`system-junk_user-cache`, `system-junk_system-cache`, `system-junk_user-logs`,
etc.). Même structure pour `mail-attachments_*` et `trash_bins_*`.

Icônes de sidebar : `Sidebar_ModuleIcon_Active` (Module="Junk Cleanup"),
`Sidebar_ModuleIcon_Inactive`. Icône désactivée : `JunkCleanup_Disabled`.

Source : `Frameworks/JunkCleanupModule.framework/.../Localizable.strings`
(125 clés).

---

## 5. Applications — gestion des apps

Framework `ApplicationsModule`. `module_name` = **"Applications"**.
Remplace les modules CMM X : Uninstaller, Updater, Applications.

### 5.1 Intro

| Clé | Texte |
|---|---|
| `intro_screen_title` | "Applications" |
| `intro_subtitle` | "Take control of your applications. Uninstall, update\nor remove old application leftovers." |
| `intro_category_app_uninstaller` | "App Uninstaller" |
| `intro_category_app_updater` | "App Updater" |
| `intro_category_file_leftovers` | "File Leftovers" |

### 5.2 Résultats

| Clé | Texte |
|---|---|
| `scan_results_open_data_manager_button` | "Manage My Applications" |
| `scan_results_nothing_found_title` | "Not a single app found on this Mac." |
| `scan_results_nothing_found_subtitle` | "You may want to go ahead and install some software." |

### 5.3 Groupes

| Clé | Titre |
|---|---|
| `installers_group_title` | "Unused DMG Files" |
| `smart_care_updater_group_title` | "Vital Updates" |

### 5.4 Hiérarchie de classes (ApplicationsModule)

- `AllAppsFlowCoordinator`, `LeftoversFlowCoordinator`, `UninstallAppFlowCoordinator`,
  `UnusedAppsFlowCoordinator`, `UpdateAppsFlowCoordinator`
- `ApplicationsScanResultsViewController` → `ApplicationScanResultsViewModel`
- `ApplicationUpdateViewController`
- `ImagesSliderViewController` (+ `ImageSliderItemView` — source :
  `.../Modules/ApplicationsModule/Common/Sources/UI/ImagesSliderViewController/`,
  visible dans un chemin de build Azure Pipelines)
- `ApplicationsIntroViewModelFactory`
- `ApplicationsCleanProgressViewModel`
- `ApplicationsDataManagerViewModelFactory`

### 5.5 Dimensions
Non déterminées (programmatique).

### 5.6 Assets
`exports/assets/images/fw-ApplicationsModule/` :
`app-leftovers_category`, `app-leftovers_leftovers`, `app-leftovers_installers-dmg-files`,
`uninstaller_category`, `updater_category`, `updater_app_version_comparison`,
`application-res-cookies`, `application-res-login-items`,
`intro-category-app-leftovers`, `intro-category-uninstaller`, `intro-category-updater`,
`no_image` (fallback).

Source : `Frameworks/ApplicationsModule.framework/.../Localizable.strings` (179 clés).

---

## 6. My Clutter — organisation des fichiers

Framework `OrganizeModule`. `module_name` = **"My Clutter"**.
Remplace les modules CMM X : LAOF (Large & Old Files), File Manager, Photo Junk.

### 6.1 Intro

| Clé | Texte |
|---|---|
| `intro_screen_title` | "My Clutter" |
| `intro_subtitle` | "Sort through your storage to delete your unneeded files and bring the mess down to the minimum." |
| `intro_category_downloads` | "Downloads" |
| `intro_category_duplicates` | "Duplicates" |
| `intro_category_large_files` | "Large Files" |
| `intro_category_similar_images` | "Similar Images" |

### 6.2 Progression

| Clé | Texte |
|---|---|
| `scan_title` | "Digging through…" |
| `scan_subtitle` | "Looking for duplicates and potentially unneeded files." |
| `scan_downloads_title` | "Scanning downloads…" |
| `scan_downloads_subtitle` | "Checking downloaded files you may no longer need." |
| `scan_largeAndOld_subtitle` | "Looking for large and unused files on your Mac." |
| `scan_similarImages_subtitle` | "Looking for similar photos across your library." |

### 6.3 Résultats

| Clé | Texte |
|---|---|
| `scan_results_open_data_manager_button` | "Review All Files" |
| `scan_results_nothing_found_title` | "How did you keep it this tidy?" |
| `scan_results_nothing_found_subtitle` | "There is no clutter to be found." |

### 6.4 Media Gallery — composant transverse

Vue de prévisualisation des fichiers (utilisée par Downloads/Duplicates/Large Files/
Similar Images) :

| Rôle | Classe |
|---|---|
| Navigation | `MediaGalleryNavigationViewController` |
| Metadata | `MediaGalleryMetadataViewController` |
| Preview | `MediaGalleryPreviewViewController` + `Delegate` |
| Sélection | `MediaGallerySelectControlViewController` |
| Parent | `MediaGalleryViewController` |

### 6.5 Groupes Downloads
`downloads_chrome_group_title` = "Google Chrome Downloads" ;
`downloads_safari_group_title` = "Safari Downloads" ;
`downloads_slack_group_title` = "Slack Downloads".

### 6.6 Hiérarchie de classes (OrganizeModule)
- `OrganizeModuleCoordinator`
- `DownloadsFlowCoordinator`, `DuplicateFinderFlowCoordinator`,
  `LargeAndOldFilesFlowCoordinator`
- `OrganizeCategoriesViewController`, `OrganizeGroupsViewController`
- `OrganizeIntroViewControllerFactory`, `OrganizeViewControllerFactory`
- `UnlockFeaturesOverlayViewController` (gating licence)

### 6.7 Dimensions
Non déterminées (programmatique).

### 6.8 Assets
`fw-OrganizeModule/` : `downloads_category`, `duplicates_category`,
`large-old-files_category`, `similar-files_category`, `best-in-group`,
`photo-junk_category` (legacy), `warning_default`, `warning_hover`,
`Photos_PathControl_Icon`, `MyClutter_Disabled`.

Source : `Frameworks/OrganizeModule.framework/.../Localizable.strings` (153 clés).

---

## 7. Protection — sécurité et vie privée

Framework `ProtectionModule`. `module_name` = **"Protection"**.
Remplace les modules CMM X : Malware Removal, Privacy.

### 7.1 Intro

| Clé | Texte |
|---|---|
| `intro_screen_title` | "Protection" |
| `intro_subtitle` | "Check your Mac for all kinds of threats and vulnerabilities." |
| `intro_subtitle_moonlock` | "Stay in control of your privacy and app permissions." |
| `intro_category_malware_removal` | "Malware Removal" |
| `intro_category_privacy_check` | "Privacy Check" |
| `intro_category_application_permissions` | "Application Permissions" |
| `intro_malware_settings_button_title` | "Configure Scan" |

### 7.2 Progression

| Clé | Texte |
|---|---|
| `scan_title` | "Looking for threats..." |
| `scan_subtitle` | "Looking for malware, privacy issues and open vulnerabilities." |
| `scan_subtitle_moonlock` | "Looking for privacy issues and open vulnerabilities." |

### 7.3 Résultats

| Clé | Texte |
|---|---|
| `scan_results_bg_scan_header_title` | "Looking for threats...\nFeel free to adjust privacy items anytime." |
| `scan_results_no_threats_header_title` | "No threats found.\nFeel free to adjust your privacy items." |
| `scan_results_no_threats_open_data_manager_button` | "Manage Privacy Items" |
| `scan_results_threats_found_open_data_manager_button` | "Review Found Threats" |
| `scan_results_nothing_found_title` | "Your Mac is safe from threats." |
| `scan_results_nothing_found_subtitle` | "CleanMyMac did not find any malware items or open vulnerabilities." |

### 7.4 Hiérarchie de classes (ProtectionModule)

- `ProtectionIntroViewController` + `ProtectionIntroViewModel` +
  `ProtectionIntroViewModelFactory`
- `ApplicationPermissionsFlowCoordinator`, `MalwareFinderFlowCoordinator`,
  `PrivacyItemsFlowCoordinator`, `ReviewMalwareFlowCoordinator`
- `ProtectionScanResultsViewController` → `MoonlockCrossPromoScanResultsViewController`
  (surcouche quand Moonlock installé)
- `MalwareCleanupCompleteViewController`,
  `MalwareCleanupCompleteFooterViewController`
- `MoonlockCrossPromoCleanupCompleteViewController`,
  `MoonlockDescriptionViewController` (promo Moonlock)
- `FooterBottomInsetWrapperViewController`
- `ProtectionManagerViewModelFactory`

### 7.5 Dimensions
Non déterminées (programmatique).

### 7.6 Types de malware (SharedResources)

16 catégories, chacune avec titre + description (clé `Malware_Info_Type_*`) :
Adware, Backdoor, Botnet, Dropper, Exploit, Installer, KeyLogger, Miner, Other, PUA,
Ransomware, Riskware, Rootkit, Spyware (+ 2 autres visibles dans les strings).

### 7.7 Assets

`fw-ProtectionModule/` :
- Catégorie malware/vulnérabilité : `apps-permissions_category`, `apps-permissions_*`
  (14 permissions : accessibility, automation, camera, desktop-folder, documents-folder,
  downloads-folder, full-disk-access, input-monitoring, location-services, microphone,
  et autres)
- Moonlock : `MoonlockAppIcon`, `MoonlockTilePromo`,
  `MoonlockCleanupCompletePromoCloseButton`
- `Protection_Disabled`, `Protection_Icon_BackgroundBlur`, `Tile_Checkmark`

Source : `Frameworks/ProtectionModule.framework/.../Localizable.strings` (180 clés) +
`SharedResources.framework/.../Localizable.strings` (Malware_Info_Type_*).

---

## 8. Performance — maintenance système

Framework `PerformanceModule`. `module_name` = **"Performance"**.
Remplace les modules CMM X : Maintenance, Optimization.

### 8.1 Intro

| Clé | Texte |
|---|---|
| `intro_screen_title` | "Performance" |
| `intro_subtitle` | "Run recommended maintenance tasks to optimize \nyour Mac's performance." |
| `intro_category_background_items` | "Background Items" |
| `intro_category_login_items` | "Login Items" |
| `intro_category_maintenance_tasks` | "Maintenance Tasks" |

### 8.2 Résultats

| Clé | Texte |
|---|---|
| `scan_results_header_title` | "Apply curated recommendations\nor run performance tasks manually." |
| `scan_results_open_data_manager_button` | "View All Tasks" |
| `scan_results_nothing_found_title` | "There are no recommended tasks." |
| `scan_results_nothing_found_subtitle` | "Your Mac is in great shape." |

### 8.3 Maintenance Tasks (assets révélant la liste)

`fw-PerformanceModule/maintenance-tasks_*` :
- `flush-DNS-cache` (Flush DNS Cache)
- `free-up-ram` (Free Up RAM)
- `purgeable-space` (Free Purgeable Space)
- `reindex-spotlight` (Reindex Spotlight)
- `repair-disk-permission` (Repair Disk Permissions)
- `run-maintenance-scripts` (Run Maintenance Scripts)
- `speed-up-mail` (Speed Up Mail)
- `time-machine` (Time Machine Snapshots)

### 8.4 Hiérarchie de classes (PerformanceModule)
- `BackgroundItemsFlowCoordinator`, `LoginItemsFlowCoordinator`,
  `MaintenanceTasksFlowCoordinator`
- `FreePurgeableSpaceFlowCoordinator`, `TimeMachineSnapshotFlowCoordinator`
- `BackgroundItemsScannerConfig`, `LoginItemsScannerConfig`,
  `MaintenanceTasksScannerConfig`, `TimeMachineSnapshotScannerConfig` (classes privées)
- `BackgroundItemsOperationFactory`, `LoginItemsOperationFactory`,
  `MaintenanceTaskOperationFactory`
- `PerformanceScanProgressViewModel`
- `MaintenanceTaskErrorHandler`, `MaintenanceTaskRunnerErrorHandler`

### 8.5 Dimensions
Non déterminées (programmatique).

### 8.6 Assets
`fw-PerformanceModule/` : `launch-agents_category`, `login-items_category`,
`maintenance-tasks_category`, + un asset par tâche de maintenance (ci-dessus),
`Performance_Disabled`.

Source : `Frameworks/PerformanceModule.framework/.../Localizable.strings` (98 clés).

---

## 9. Space Lens — visualisation du stockage

Framework `SpaceLensModule` (+ UI dans `SpaceLensUI`). `module_name` = **"Space Lens"**.
Fonctionnalité **nouvelle** par rapport à CMM X.

### 9.1 Intro

| Clé | Texte |
|---|---|
| `intro_screen_title` | "Space Lens" |
| `intro_subtitle` | "Visualize what's taking up the most disk space and clean up your storage quickly." |
| `intro_category_hidden_files_uncovered` | "Hidden Files Uncovered" |
| `intro_category_large_folders_overview` | "Large Folders Overview" |
| `intro_category_visual_storage_map` | "Visual Storage Map" |

### 9.2 Progression

| Clé | Texte |
|---|---|
| `scan_progress_title` | "Visualizing your storage space..." |

### 9.3 Indicateur de stockage (SpaceLensUI)

| Clé | Texte |
|---|---|
| `space_lens_indicator_size` | "%@ of %@ used" |
| `space_lens_indicator_tooltip_free` | "Free" |
| `space_lens_indicator_tooltip_purgeable` | "Purgeable" |
| `space_lens_indicator_tooltip_used` | "Used" |
| `space_lens_indicator_tooltip_used_size` | "%@ Used" |
| `space_lens_indicator_tooltip_selected` | "Selected" |
| `space_lens_indicator_tooltip_part_of_total` | "%@ of %@" |

### 9.4 Review

| Clé | Texte |
|---|---|
| `space_lens_review_items_list_title` | "Review Items Before Removal" |
| `space_lens_review_items_list_remove_button_title` | "Remove" |
| `space_lens_list_info_essential_item` | "This is an essential system item and it cannot be deleted." |
| `space_lens_system_folder_info_checkbox_text` | "This folder is required for the system to operate. It's not recommended to remove system folders" |

### 9.5 Dimensions
Non déterminées. Vue probablement composée de :
- Bubble chart (`space_lens_bubbles_section_other_item_title` = "Other items")
- Liste (`space_lens_list_section_other_item_title`)
- Panneau d'info sur item sélectionné (tooltip)

### 9.6 Assets
`fw-SpaceLensModule/` : `cloud_status_cloud_icon`, `intro-category-explore-storage`,
`intro-category-reveal-hidden-files`, `intro-category-review-large-folders`,
`space-lens-purgeable`, `SpaceLens_Disabled`.

Source : `SpaceLensModule.framework` (33 clés) + `SpaceLensUI.framework` (19 clés).

---

## 10. Cloud Cleanup — nettoyage des drives cloud

Framework `CloudStorageModule` (+ UI dans `CloudStorageUI`). `module_name` = **"Cloud Cleanup"**.
Fonctionnalité **nouvelle** par rapport à CMM X.

### 10.1 Intro

| Clé | Texte |
|---|---|
| `intro_subtitle` | "Tidy up your cloud files to save space and keep your storage in check." |
| (pas de `intro_screen_title` — titre tiré de `module_name`) | "Cloud Cleanup" |

### 10.2 Services supportés (d'après les clés d'erreur)
- **Dropbox** (connexion « linked »)
- **Google Drive** (connexion « linked » ou via **desktop app** « local »)
- **OneDrive** (idem : linked / local)
- **Apple iCloud** (via System Settings)

### 10.3 Résultats

| Clé | Texte |
|---|---|
| `scan_results_summary_title` | "%@ Cloud Files Found" |
| `scan_results_title` | "%@ %@ Files Found" |
| `scan_results_used_space_title` | "%@ used" |
| `scan_results_summary_button_title` | "Review All Files" |
| `scan_results_summary_cloud_storage_name` | "Cloud Storage" |
| `scan_results_cloud_storage_not_connected_title` | "Not Connected" |
| `scan_results_nothing_found_title` | "How did you keep it this tidy?" |
| `scan_results_nothing_found_subtitle` | "Looks like there are no cloud files to show." |
| `scan_results_tile_header_title` | "Recommended Picks" |

### 10.4 Dimensions
Non déterminées. La vue combine un indicateur (barre segmentée free/used/selected),
une liste de drives connectés, et des tuiles de « Recommended Picks ».

### 10.5 Assets
`fw-CloudStorageModule/` : icônes par service en 16/20/52 px
(`apple_cloud_icon_16/20/52`, `dropbox_cloud_icon_*`, `google_drive_icon_*`,
`onedrive` non vérifié ici), `cloud_icon`, `cloud_icon_hover`, `clouds_security_icon`,
`CloudStorage_Disabled`.

Source : `CloudStorageModule.framework` (268 clés) + `CloudStorageUI.framework` (7 clés).

---

## 11. My Tools — boîte à outils (CMM 5, nouveau)

Framework `ToolboxModule`. `module_name` = **"My Tools"**.
Fonctionnalité **nouvelle** par rapport à CMM X.

### 11.1 Intro

| Clé | Texte |
|---|---|
| `module_name` | "My Tools" |
| `intro_subtitle` | "Quick tools for focused tasks — clean up, protect, and maintain your Mac in just a few clicks." |
| `intro_search_placeholder` | "Search..." |
| `tools_section_header_favorites` | "Favorites" |
| `tools_section_header_others` | "Other Tools" |
| `tools_section_header_results_found` | "%@ results found" |

### 11.2 Interactions

| Clé | Texte |
|---|---|
| `tool_box_start_scan` | "Scan" |
| `last_scan_today` | "Last Scan: Today" |
| `favorite_save` | "Save" |
| `favorite_saved` | "Saved" |
| `emty_search_message` | "No tools match your search.\nTry a different keyword." *(faute de frappe `emty` dans l'app)* |

### 11.3 Alerte « Go back »

| Clé | Texte |
|---|---|
| `alert_back_message_text` | "Go back to My Tools?" |
| `alert_back_informative_text` | "Your scan results and selections won't be saved." |
| `alert_back_confirm_button` | "OK" |
| `alert_back_cancel_button` | "Cancel" |

### 11.4 Dimensions
Non déterminées. Liste scrollable en deux sections (Favorites / Other Tools)
+ barre de recherche.

### 11.5 Assets
`fw-ToolboxModule/` : `arrow_down`, `empty_search`, `favorite`, `favorite_fill`,
`favorite_pressed`, `favorite_fill_pressed`.

Source : `ToolboxModule.framework` (15 clés).

---

## 12. Assistant — tableau de bord santé (CMM 5, nouveau)

Framework `AssistantModule` (+ UI dans `AssistantUI`). Vue de type « popover »
(cf. classes `MacStatePopover*`) accessible depuis la barre de navigation.

### 12.1 Titre et état global

| Clé | Texte |
|---|---|
| `Assistant_Module_Title` | "Assistant" |
| `MacStatePopover_title` | "Mac Health:" |

### 12.2 États de santé (5 niveaux)

| Clé | Texte |
|---|---|
| `MacState_Description_Excellent` | "Your Mac is doing great. Run regular maintenance to keep it this way." |
| `MacState_Description_Good` | "Your Mac is in good shape. Run some maintenance to make it perform even better." |
| `MacState_Description_Normal` | "Your Mac is OK, but some maintenance activities are recommended to avoid performance degradation." |
| `MacState_Description_RequiresAttention` | "Your Mac is not doing well. Run some maintenance to bring it back into shape." |
| `MacState_Description_Critical` | "We strongly recommend to take action and bring your Mac back to normal." |

Variantes `MacStatePopover_Description_*` plus concises dans la popover.

### 12.3 Recommandations (30+ types, préfixe `HealthRecommendation_*`)

Chacune a `_Title`, `_Subtitle`, `_Action`. Exemples :
- `HealthRecommendation_JunkCleanupModule_Title` = "Get rid of junk files"
- `HealthRecommendation_PerformanceModule_Title` = "Run regular maintenance"
- `HealthRecommendation_MalwareDetected_Title` = "React to found threats!"
- `HealthRecommendation_FullDiskAccessNotGranted_Title` = "Allow Full Disk Access"
- `HealthRecommendation_CriticalBatteryHealth_Title` = "Critical battery health"
- `HealthRecommendation_OutOfDiskSpace_Title` = "You are low on disk space"

### 12.4 Dashboard

| Clé | Texte |
|---|---|
| `dashboard_recommendations_empty_title` | "You're all good!" |
| `dashboard_recommendations_empty_subtitle` | "There are no recommendations for today." |
| `dashboard_button_view_all` | "View All" |
| `dashboard_button_hide_all` | "Hide All" |
| `dashboard_size_indicator_popover_free` | "Free" |

### 12.5 Assets (glow colors par état)
`fw-AssistantModule/` : 6 `BackgroundGlowColor_*` et 6 `DeviceGlow_*`
pour l'anneau de fond (états : `start`, `excellent`, `good`, `fair`,
`requiresAttention`, `critical`) + `GlowMask_iMac`, `GlowMask_macBook`,
`Generic device – <état>`.

### 12.6 Dimensions
Non déterminées. Popover + bouton d'ancrage dans la navigation bar.

Source : `AssistantModule.framework` (40 clés) + `AssistantUI.framework` (99 clés).

---

## 13. Statistics Dashboard

Framework `StatisticsDashboard`. Fenêtre indépendante.

### 13.1 Structure

Trois catégories :

| Clé | Titre |
|---|---|
| `StatisticsDashboard_GeneralTitle` | "My Activity" |
| `StatisticsDashboard_LocalStorage_Title` | "Local Storage Cleaned" |
| `StatisticsDashboard_Clouds_Title` | "Cloud Cleaned" |
| `StatisticsDashboard_Protection_Title` *(inféré)* | "Protection" |
| `StatisticsDashboard_TimeSaved_*` *(groupe)* | Temps gagné |

### 13.2 Catégories Local Storage

| Clé | Texte |
|---|---|
| `StatisticsDashboard_LocalStorage_Category_Applications` | "Applications" |
| `StatisticsDashboard_LocalStorage_Category_SystemJunk` | "System Junk" |
| `StatisticsDashboard_LocalStorage_Category_PersonalFiles` | "Personal Files" |

### 13.3 Indicateur mensuel

| Clé | Texte |
|---|---|
| `StatisticsDashboard_DeltaDescription` | "%@ this month" |
| `StatisticsDashboard_DeltaTooltip` | "Monthly change" |
| `StatisticsDashboard_GeneralFromDate` | "From %@" |

### 13.4 États vides et gating

Clés `*_TitleEmpty`, `*_TitleBasicOneTime`, `*_TitleUnlisenced` (sic),
`*_TitleNotConnected`, `*_ActionEmpty`, `*_ActionUnlisenced`, `*_ActionNotConnected`
pour chaque catégorie.

### 13.5 Dimensions
Non déterminées.

Source : `StatisticsDashboard.framework/.../Localizable.strings` (65 clés).

---

## 14. Settings — réglages

Bundle `Features_Settings.bundle`. Ouverts par `menu_item_services_preferences`
= "Preferences...". Classes privées (framework stripé).

### 14.1 Onglets racine

| Clé | Titre |
|---|---|
| `Settings_General_Title` | "General" |
| `Settings_Protection_Title` | "Protection" |
| `Settings_Scanning_Title` | "Scanning" |
| `Settings_Notifications_Title` | "Notifications" |
| `Settings_IgnoreList_Title` | "Ignore List" |

### 14.2 General — sections

| Section | Titre |
|---|---|
| `Settings_General_Section_General_Title` | "General" |
| `Settings_General_Section_Updates_Title` | "Updates" |
| `Settings_General_Section_Disk_Access_Title` | "Full Disk Access" |
| `Settings_General_Section_Analytics_Title` | "Analytics" |

### 14.3 General — champs clés

| Clé | Texte |
|---|---|
| `Settings_General_Section_General_Keep_Icon_In_Dock` | "Keep icon in Dock when CleanMyMac is not open" |
| `Settings_General_Section_General_PlaySound` | "Play sounds for main CleanMyMac actions" |
| `Settings_General_Section_General_ReduceMotion` | "Reduce Motion:" |
| `Settings_General_Section_General_ReduceMotion_Enabled` | "Enabled" |
| `Settings_General_Section_General_ReduceMotion_Disabled` | "Disabled" |
| `Settings_General_Section_General_ReduceMotion_System` | "System" |
| `Settings_General_Section_General_Enable_Smart_Insights` | "Enable Smart Insights" |
| `Settings_General_Section_General_Enable_Finder_Integration` | "Enable Finder integration" |
| `Settings_General_Section_General_Enable_Custom_Themes` | "Enable custom themes on special occasions" |
| `Settings_General_Section_General_ShowAssistantRecommendations` | "Show Assistant recommendations" |
| `Settings_General_Section_Updates_Update_Automatically` | "Automatically keep CleanMyMac up to date" |

### 14.4 Protection — Malware settings

| Clé | Texte |
|---|---|
| `Settings_Enable_Malware_Monitor_Title` | "Enable Malware Monitor" |
| `Settings_Enable_Malware_Background_Scan_Title` | "Look for threats in the background" |
| `Settings_Disabled_Malware_Background_Scan_Title` | (alerte quand désactivé) |

### 14.5 Scanning — options

| Clé | Texte |
|---|---|
| `Settings_Archives_Malware_Scan_Title` | "Scan archives" |
| `Settings_DMG_Scan_Title` | "Scan DMG disk images" |
| `Settings_Email_Malware_Scan_Title` | "Scan email attachments" |
| `Settings_External_Drives_Malware_Scan_Title` | "Scan USB drives" |

### 14.6 Ignore List — sections par type

| Clé | Titre |
|---|---|
| `Settings_IgnoreList_Section_Downloads` | "Downloads" |
| `Settings_IgnoreList_Section_Duplicates` | "Duplicates" |
| `Settings_IgnoreList_Section_Large_and_old_Files` | "Large & Old Files" |
| `Settings_IgnoreList_Section_Mail_Attachments` | "Mail Attachments" |
| *(d'autres types listés dans `ItemDescription_*`)* | Applications, BrokenAgent, BrokenApplicationsUpdates, BrokenLoginItem, BrokenPrefereces (sic), CacheGroup, DeletedUsers, DerivedData, DocumentVersions, Downloads |

### 14.7 Dimensions
Non déterminées.

Source : `Features_Settings.bundle/.../Localizable.strings` (160 clés).

---

## 15. About & Acknowledgments (CMM 5)

Classes `_TtC9MainAppUIAboutView*` et `_TtC9MainAppUIAcknowledgmentsView*`
(framework MainAppUI).

### 15.1 About

| Clé | Texte |
|---|---|
| `About_Version` | "Version %@" |
| `About_AllRightsReserved` | "All Rights Reserved." |
| `About_EveryHumanBeingAndCats` | "Every human and cat being of MacPaw" |
| `About_ThanksText` | "Special thanks to %@" |

**Sections d'équipe** (`About_Section_*`) : "Engineering", "Design", "Marketing",
"Data Science", "UX and Technical Writing", "Organization", "Customer Support",
"Product Management", "Team Leadership".

Classes : `AboutView`, `AboutViewController`, `AboutViewModel`,
`CreditsStringBuilder`, `CreditsViewModel`, `GeneralAboutViewModel`.

### 15.2 Stand With Ukraine

| Clé | Texte |
|---|---|
| `About_StandWithUkraine_Title` | "Stand with Ukraine" |
| `About_StandWithUkraine_Description` | "Donate to help us defend peace in Ukraine and protect the universal democratic values." |
| `About_StandWithUkraine_LearnMore` | "Learn More..." |
| `About_StandWithUkraine_Donate` | "Donate" |

Classes : `StandWithUkraineView`, `StandWithUkraineViewModel`.

### 15.3 Acknowledgments

Clé : `menu_item_help_acknowledgments_window_title` = "Acknowledgments".
Liste alimentée par le fichier `Resources/acknowledgment-list.plist`.
Classes : `AcknowledgmentsView`, `AcknowledgmentsViewController`,
`AcknowledgmentsViewModel`.

### 15.4 Dimensions
Non déterminées.

### 15.5 Assets (fw-MainAppUI)
`CMM wordmark`, `Crafted by MacPaw`, `cmmIcon`, `flag`, `back-button-circle`,
`back-button-light`, `back-button-light-semi-transparent`, `sidebar_badge_done`.

Source : `MainAppUI.framework/.../Localizable.strings` (17 clés) + classes.

---

## 16. Notification Center

Framework `NotificationsUI`. Panneau glissable (`_Panel_*` dans les clés).

### 16.1 Textes

| Clé | Texte |
|---|---|
| `NotificationCenter_Panel_Title` | "Notification Center" |
| `NotificationCenter_Panel_UnreadSection_Title` | "Unread" |
| `NotificationCenter_Panel_ReadSection_Title` | "Read" |
| `NotificationCenter_Panel_Empty_Title` | "Nothing here yet" |
| `NotificationCenter_Panel_Empty_Subtitle` | "Messages and updates will appear as they arrive." |
| `NotificationCenter_Panel_UnreadSection_Empty_Title` | "You're all caught up" |
| `NotificationCenter_Panel_UnreadSection_Empty_Subtitle` | "No new messages right now." |

### 16.2 Timestamps compacts

| Clé | Format |
|---|---|
| `NotificationCenter_Card_Timestamp_Today` | "Today" |
| `NotificationCenter_Card_Timestamp_Yesterday` | "Yesterday" |
| `NotificationCenter_Card_Timestamp_Day_abbreviation` | "%@d" |
| `NotificationCenter_Card_Timestamp_Week_abbreviation` | "%@w" |
| `NotificationCenter_Card_Timestamp_Month_abbreviation` | "%@mo" |
| `NotificationCenter_Card_Timestamp_Year_abbreviation` | "%@y" |
| `NotificationCenter_Card_Timestamp_Generic` | "%@ ago" |

### 16.3 Dimensions
Non déterminées.

Source : `NotificationsUI.framework/.../Localizable.strings` (14 clés).

---

## 17. Popover et menu — Popover, PopoverCoordinator

Classes (framework MainAppUI) :

| Rôle | Classe |
|---|---|
| Coordinator | `_TtC9MainAppUIPopoverCoordinator` |
| Overlay | `_TtC9MainAppUIPopoverOverlayView` |
| Shadows | `_TtC9MainAppUIPopoverShadowsView` |
| Vue | `_TtC9MainAppUIPopoverView` |
| Tooltip | `_TtC9MainAppUITooltipLabelContentView` |

Pas de texte dédié ; les popovers sont des conteneurs réutilisables. La shadow
view suggère un halo doux autour du popover (dropshadow custom).

---

## 18. Alertes modales (patterns transverses)

Pattern commun (clés `alert_*_message_text` / `_informative_text` /
`_confirm_button` / `_cancel_button`), défini dans `MainApp` et `ModuleCore`.

### 18.1 Fermeture pendant scan / clean

| Clé | Texte |
|---|---|
| `alert_close_app_while_scanning_message_text` | "Do you want to quit CleanMyMac before the current scan finishes?" |
| `alert_close_app_while_scanning_informative_text` | "Quitting the application will interrupt the scan and all the results will be lost." |
| `alert_close_app_while_scanning_confirm` | "Quit Anyway" |
| `alert_close_app_while_scanning_cancel` | "Continue Running" |
| `alert_close_app_while_cleaning_*` | (variante pour cleanup en cours) |

### 18.2 Retour en arrière (perte de sélection)

| Clé | Texte |
|---|---|
| `alert_back_message_text` | "Are you sure you want to go back and reset your selection?" |
| `alert_back_informative_text` | "Your item selection changes will be lost if you go back to the main view." |
| `alert_back_confirm_button` | "Go Back" |
| `alert_back_cancel_button` | "Cancel" |

### 18.3 Conflit de scan (deux modules)

| Clé | Texte |
|---|---|
| `alert_flow_conflict_message_text` | "A scan is already in progress in another module." |
| `alert_flow_conflict_informative_text` | "Would you like to abort it?" |
| `alert_flow_conflict_confirm_button` | "Abort Current Scan" |
| `alert_flow_conflict_cancel_button` | "Cancel" |

### 18.4 License / résolution d'écran

| Clé | Texte |
|---|---|
| `LicensePlanChangedAlert_Title` | "License Updated" |
| `LicensePlanChangedAlert_RestartButton` | "Restart Now" |
| `LicensePlanChangedAlert_Quit` | "Quit App" |
| `ScreenResolutionAlert_Title` | "Recommended: switch to full screen" |
| `ScreenResolutionAlert_ContinueButton` | "Got it" |
| `ScreenResolutionAlert_ContactSupportButton` | "Contact Our Support" |

Source : `MainApp` + `ModuleCore` + `ToolboxModule` + `SmartCareModule`.

---

## 19. Boutons communs — ubiquitous_button et BackButton

Depuis `ModuleCore.framework` + `SmartCareModule.framework` + `JunkCleanupModule.framework` :

| Clé | Texte |
|---|---|
| `ubiquitous_button_run` | "Run" |
| `ubiquitous_button_Scan` | "Scan" |
| `ubiquitous_button_scan_stop` | "Stop" |
| `ubiquitous_button_stop` | "Stop" |
| `navigation_back_button_common` | "Back" |

Legacy CMM X (`ui-specs.md` § 12) : `ButtonTitle_Run`, `_Scan`, `_Clean`, `_Remove`,
`_Stop`, `_View`, `_OK`, `_Cancel`, `_SelectAll`, `_DeselectAll`,
`BackButtonTitle_Back` = "Back", `BackButtonTitle_BackToResults` = "Back to Summary".

### 19.1 Dimensions
Non déterminées sur CMM 5. Pour référence CMM X : bouton SmartScan intro
**362 × 44 px** (`ui-specs.md` § 3).

---

## 20. Indicateurs de progression

### 20.1 CircularProgressIndicator (SharedUI)

Asset : `fw-SharedUI/CircularProgressIndicatorIndeterminate`.
Rotation infinie, rythme 20 s (cf. `timing-analysis.md` : `CABasicAnimation(rotation)`
`toValue=2π`, repeatCount=`FLT_MAX`).

### 20.2 Cercle de progression déterminé (SmartScan)

Cf. `ui-specs.md` § 6 : frame **280 × 280** à (305, 222), arc `strokeEnd` sur
**0.389 s EaseInEaseOut** par événement, courbe `caEaseInOut`
= `cubic-bezier(0.42, 0, 0.58, 1)` (équivalent au mot-clé `ease-in-out` CSS).

### 20.3 LoaderTemplate et autres

Asset : `fw-SharedUI/LoaderTemplate`. Usage : barre horizontale indéterminée
(détails non récupérables).

### 20.4 Dimensions (CMM X LoadingProgressIndicatorView)

Cf. `ui-specs.md` § 9 : label **63 × 16 px**, texte "Loading…", couleurs
`#9A9A9A` / `#AAAAAA` / `#B1B7BE` / `#BEC4CA` (NSRGB).

---

## 21. Barre d'onglets navigateur de fichiers / Review

Classes réutilisées (ModuleUI) :
- `CleanupCompleteFailed`, `CleanupCompleteFailedViewLog`
- `CleanupIndicatorDone`, `CleanupIndicatorFailed`, `CleanupIndicatorWaiting`
  (3 états d'icônes de tuile de résultat)
- `chevron`, `chevron-expanded`, `chevron-expanded-hovered`,
  `chevron-expanded-selected`, `chevron-hovered`, `chevron-selected`
  (rotation du chevron dans les listes expandables)

Smart Tips (surcouche AI dans les résultats) :
- `smart-tip-default`, `smart-tip-hover`, `smart-tip-selected`

Source : `exports/assets/images/fw-ModuleUI/`.

---

## 22. Composants partagés — SharedUI

Assets `fw-SharedUI/` :

| Asset | Usage |
|---|---|
| `CheckmarkChecked`, `CheckmarkUnchecked` | cases à cocher |
| `ModalCloseButton_Dark_Normal/Hovered` | bouton fermer modale, mode sombre |
| `ModalCloseButton_Light_Normal/Hovered` | mode clair |
| `PathControlOpenButton` | ouvrir dans Finder |
| `cross`, `cross_light` | icône croix |
| `search`, `search_gray` | icône loupe |
| `LoaderTemplate` | loader générique |
| `CircularProgressIndicatorIndeterminate` | spinner |

Boutons retour : `fw-ModuleCore/back-button-pink`, `fw-MainAppUI/back-button-circle`,
`fw-MainAppUI/back-button-light`, `fw-MainAppUI/back-button-light-semi-transparent`.

États vides : `fw-ModuleCore/no-data`, `fw-ModuleCore/no-search-results`,
`fw-ToolboxModule/empty_search`.

---

## 23. Typographie (synthèse)

Depuis `ui-specs.md` § 10 (CMM X — classes `.AppleSystemUIFont` /
`.AppleSystemUIFontMedium`) : SF Pro Regular et SF Pro Medium. Attribut custom
`cmm_fontKerning` (Bool) active un kerning serré sur certains contrôleurs.

| Usage | Famille | Poids | Référence |
|---|---|---|---|
| Corps, labels | SF Pro | Regular | `.AppleSystemUIFont` |
| Emphase, titres | SF Pro | Medium | `.AppleSystemUIFontMedium` |

**Tailles en points : non déterminées** — jamais dans les strings, cachées dans
les constantes machine. Pour mémoire, le label "Loading…" fait 63 × 16 px
(`ui-specs.md` § 9) ce qui suggère une police ~12 pt macOS standard.

---

## 24. Couleurs (synthèse)

Depuis `ui-specs.md` § 11 (CMM X — mesures NSColor réelles) :

| Rôle | Espace | Valeur brute | Hex |
|---|---|---|---|
| Texte secondaire | NSWhite | 0.602715373 | `#9A9A9A` |
| Texte tertiaire | NSWhite + alpha 1 | 0.6666667 | `#AAAAAA` |
| Teinte douce | NSRGB | 0.6922/0.7184/0.7462 | `#B1B7BE` |
| Teinte claire | NSRGB | 0.7451/0.7686/0.7922 | `#BEC4CA` |
| Fond transparent | NSWhite | 1, alpha=0 | `transparent` |

**Palette par module (CMM 5, glow colors)** : extraites depuis `fw-AssistantModule`
pour les états de santé. Valeurs **non déterminées** (assets PNG, pas named colors) —
à sampler sur les images `BackgroundGlowColor_<etat>.png` dans
`exports/assets/images/fw-AssistantModule/`.

Mode sombre : chaque module a des rendus `HCM=Off` (High Contrast Mode off) et
parfois `HCM=On`, et chaque asset CAR expose `Theme Appearance` (clé de rendition
`type:7`, valeur 0 = clair, valeur `?` = sombre — à vérifier dans
`carfile-json/<module>/catalog.json`). Les PNG sont déjà séparés par variante
dans les sous-dossiers `exports/assets/images/`.

---

## 25. Icônes (synthèse CAR)

Format CoreUI (CAR), authoring tool Xcode 26.4, 619 renditions au total
(`exports/assets/cars-index.json`). Tailles et variantes typiques :
- `Size=100.png` = 1x
- `Size=100@2x.png` = 2x retina
- `Size=200.png` = 2x alternative
- Clés : `Module=<Nom>, Active=On|Off, HCM=Off|On`

Icônes sidebar : 46 × 40 px @1x pour l'état actif (rendition CAR
`fw-MainAppUI`, `Scale=1, Dimension 1=1, width=46, height=40`). À vérifier
par capture pour chaque module — la rendition n'est associée à aucun nom
d'asset dans le JSON fourni (clés numériques).

Icônes de catégorie (CMM X et CMM 5 partagent le motif) : source 512 × 512
avec effet `moduleIconParallaxImageView` (`ui-specs.md` § 2.3).

---

## 26. Timings d'animation (synthèse — voir `timing-analysis.md`)

| Animation | Durée | Courbe | Vue |
|---|---|---|---|
| Entrée item (scale 0→1, spring) | 0.500 s | EaseInEaseOut + damping 16.0 | tuiles SmartScan |
| Arc de progression `strokeEnd` | 0.389 s | EaseInEaseOut | cercle progression |
| Rotation spinner | 20 s × ∞ | linéaire | indéterminé |
| Transition entre modules (×4) | 0.490 s | EaseInEaseOut | sidebar → canvas |
| Micro-interactions (hover/press) | 0.250 s | EaseInEaseOut | boutons |
| Animation longue | 1.020 s | — | boucle de scan |
| Animation courte | 0.770 s | — | transition rapide |

Conclusion (déjà posée dans `timing-analysis.md`) : aucun shader Metal, aucune
courbe de Bézier custom. Tout est `caEaseInOut` (= `cubic-bezier(0.42, 0, 0.58, 1)`)
ou linéaire. La qualité tient aux springs et à la chorégraphie par délais.

---

## 27. Ce qui reste non récupérable en analyse statique

À mesurer par capture ou instrumentation runtime macOS :

1. **Dimensions exactes** des 10 modules CMM 5 (largeur sidebar, hauteur
   navigation bar, padding des cartes, offsets des indicateurs circulaires /
   bulles / barres horizontales).
2. **Tailles de police en points** (titres, sous-titres, corps, labels).
3. **Couleurs d'accent par module** (teintes des glows du canvas, teintes de
   sélection dans la sidebar) — les assets PNG existent (`exports/assets/images/`)
   mais ne sont pas des named colors.
4. **Contraintes d'auto-layout** (priorities de hugging / compression, constraints
   de fenêtre min/max).
5. **Détails de la popover Assistant** (dimensions, ancrage, flèche).
6. **Agencement exact du Statistics Dashboard** (nombre de colonnes, chart
   type).
7. **Timings non constants** (ex. animation de la *liste* d'items, fade de l'overlay
   d'activation licence `UnlockFeaturesOverlayViewController`).

Pour (1)/(2)/(3) : prendre des captures datées à résolutions 1440 × 900 et
1920 × 1200 (seuls deux cas réellement rencontrés en live), régler/CMD+Shift+4
pour mesurer au pixel, puis sampler les couleurs avec Digital Color Meter.

Pour (4)/(5)/(6) : lancer l'app dans un VM macOS (hors scope de cette tâche)
et utiliser Reveal / Xcode Debug View Hierarchy.

Pour (7) : enregistrer un écran 60 fps et passer l'enregistrement dans
`tools/motion/analyse.py` (déjà disponible dans ce dépôt, cf.
`CLAUDE.md` Phase 3).

---

## 28. Incohérences remarquées

1. **Sidebar 185 px.** L'implémentation actuelle CleanPeak (`src/app/Sidebar.tsx`
   + `shell.css`) se cale sur la mesure `ui-specs.md` § 1 (fenêtre
   `ModulesListWindow` CMM X : 185 × 335, vue interne 143 × 293). **Mais** :
   - Cette valeur vient de la *fenêtre liste flottante* de CMM X, pas de la
     sidebar actuelle de CMM 5 qui vit dans la fenêtre principale.
   - CMM 5 n'a plus de `ModulesListWindow` (classe absente du binaire CMM 5).
   - Si l'objectif de la Phase 6 est de reproduire **CMM 5**, cette mesure est
     à revérifier sur capture live. Si l'objectif reste CMM X, elle est correcte.

2. **15 modules vs 10.** La phase 2 (CMM X) a câblé 15 entrées de sidebar. CMM 5
   n'en expose que 10 (voir § 2.2). La cible de reproduction doit être choisie
   explicitement — l'actuel `src/app/Sidebar.tsx` suit la liste CMM X.

3. **Assets CMM X vs CMM 5.** Les 15 icônes extraites dans `src/legacy/icons/`
   (notées « à retirer » dans `CLAUDE.md`) correspondent aux modules CMM X.
   Pour CMM 5, les icônes sont dans 10 bundles `fw-<Module>Module/` : jeu
   différent (ex. `fw-OrganizeModule/MyClutter_Disabled` plutôt que
   `LAOFModuleIcon`).

4. **Groupes Protection/Speed/Files.** Clés `GroupName_*` encore présentes dans
   l'app (vérifier dans `ModuleCore.strings`) mais la nouvelle arborescence
   CMM 5 ne regroupe plus en Protection/Speed/Files : elle a des catégories
   `intro_category_*` par module. L'implémentation CleanPeak qui expose
   Protection/Speed/Files en sections de sidebar suit la convention CMM X.

5. **Icône parallax 512 px** (`ui-specs.md` § 2.3) — l'implémentation
   CleanPeak a extrait les icônes en 512 × 512 (OK) ; mais la rendition
   réellement affichée par CMM 5 est plus petite (≈ 24–28 px dans la sidebar
   sur CMM X, non mesurée sur CMM 5). Downscaler 512 → 24 produit du blur si
   on n'utilise pas les tailles natives — préférer `Size=100` (≈ 24 px @1x)
   ou `Size=200` (≈ 48 px @2x) depuis `exports/assets/images/`.

---

## Annexes

### A. Fichiers sources parsés

| Framework / bundle | Fichier Localizable.strings | # clés |
|---|---|---|
| MainApp (shell) | `Contents/Resources/en.lproj/Localizable.strings` | 90 |
| MainAppUI | `Frameworks/MainAppUI.framework/.../en.lproj/Localizable.strings` | 17 |
| ModuleCore | `Frameworks/ModuleCore.framework/.../en.lproj/Localizable.strings` | 152 |
| SharedResources | `Frameworks/SharedResources.framework/.../en.lproj/Localizable.strings` | 40 |
| ScanningCore | `Frameworks/ScanningCore.framework/.../en.lproj/Localizable.strings` | 1 |
| JunkCleanupModule | `Frameworks/JunkCleanupModule.framework/...` | 125 |
| ApplicationsModule | `Frameworks/ApplicationsModule.framework/...` | 179 |
| OrganizeModule | `Frameworks/OrganizeModule.framework/...` | 153 |
| ProtectionModule | `Frameworks/ProtectionModule.framework/...` | 180 |
| PerformanceModule | `Frameworks/PerformanceModule.framework/...` | 98 |
| SmartCareModule | `Frameworks/SmartCareModule.framework/...` | 149 |
| CloudStorageModule | `Frameworks/CloudStorageModule.framework/...` | 268 |
| CloudStorageUI | `Frameworks/CloudStorageUI.framework/...` | 7 |
| SpaceLensModule | `Frameworks/SpaceLensModule.framework/...` | 33 |
| SpaceLensUI | `Frameworks/SpaceLensUI.framework/...` | 19 |
| ToolboxModule | `Frameworks/ToolboxModule.framework/...` | 15 |
| AssistantModule | `Frameworks/AssistantModule.framework/...` | 40 |
| AssistantUI | `Frameworks/AssistantUI.framework/...` | 99 |
| StatisticsDashboard | `Frameworks/StatisticsDashboard.framework/...` | 65 |
| NotificationsUI | `Frameworks/NotificationsUI.framework/...` | 14 |
| TipsServiceUI | `Frameworks/TipsServiceUI.framework/...` | 14 |
| FMPFeedbackForm | `Frameworks/FMPFeedbackForm.framework/...` | 21 |
| ApplicationsTerminator | `Frameworks/ApplicationsTerminator.framework/...` | 7 |
| Features_Settings | `Resources/Features_Settings.bundle/...` | 160 |
| Features_IntroFlow | `Resources/Features_IntroFlow.bundle/...` | 10 |
| Features_CarouselFlow | `Resources/Features_CarouselFlow.bundle/...` | 57 |
| Features_EmailSubscription | `Resources/Features_EmailSubscription.bundle/...` | 10 |
| Features_PurchaseFlow | `Resources/Features_PurchaseFlow.bundle/...` | 106 |
| Features_RealTimeProtection | `Resources/Features_RealTimeProtection.bundle/...` | 5 |
| Features_FDAResolutionUIKit | `Resources/Features_FDAResolutionUIKit.bundle/...` | 11 |

Les dumps sont dans `/tmp/claude-1000/s/748144811520/scratchpad/tache3/strings/`
(un fichier texte par framework/bundle, `<nom>.txt`).

### B. NIBs et XIBs — résultat de la recherche

Tous les `*.nib` du bundle appartiennent à des dépendances tierces :
Sparkle (updater), MacPawAccount (licence), AppAuth (OAuth),
GTM (Google), GoogleAPIClientForREST, SwiftyDropbox, AnalyticsService.
**Aucune vue de l'app CMM 5 n'est stockée en NIB.**

### C. Script d'extraction

- `/tmp/claude-1000/s/748144811520/scratchpad/tache3/parse_strings.py` — parser
  autonome `.strings` UTF-16.
- `/tmp/claude-1000/s/748144811520/scratchpad/tache3/dump_all.py` — balaie le
  bundle entier et sort un `.txt` par framework dans `strings/`.
- `/tmp/claude-1000/s/748144811520/scratchpad/tache3/mainappui-classes.txt` —
  classes Swift de MainAppUI (168 noms).
- `/tmp/claude-1000/s/748144811520/scratchpad/tache3/framework-classes.txt` —
  classes Swift des modules majeurs.

Tous exécutés avec `/usr/bin/python3 -I` depuis le scratchpad (règle de
sécurité : jamais depuis le dossier du bundle).

### D. Analyses complémentaires non menées ici

Pour aller plus loin il faudrait :
- Décompiler `strings` des 126 frameworks un par un pour extraire les constantes
  numériques (dimensions codées dans le binaire).
- Sampler les couleurs de glow depuis les PNG de `fw-AssistantModule/BackgroundGlowColor_*`.
- Enregistrer l'app en runtime sur une VM macOS et mesurer sur la vidéo via
  `tools/motion/analyse.py`.

---

*Généré le 2026-12-16 — Phase 6 Tâche 3. Complète (ne remplace pas)
`docs/motion-design/ui-specs.md`.*
