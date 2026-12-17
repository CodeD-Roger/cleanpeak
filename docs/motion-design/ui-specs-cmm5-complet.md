# Specs UI CMM 5.6.1 — reproduction fidèle (Vague 1)

> Vague 1 Fidélité CMM 5. Dépôt `projet-nettoyeur`, branche `fidelite-cmm5`.
> Agent Opus 5.5, 2026-12-17. Lecture seule sur
> `~/atelier/projet-nettoyeur/cmm-analysis/CleanMyMac_5.app/` (bundle ARM64 5.6.1).
> Accord de recherche MacPaw / EnixLab du 2026-12-15 — décompilation autorisée.
>
> Ce document complète `ui-specs-complet.md` (phase 6 tâche 3) en descendant
> module par module : **10 modules CMM 5**, pas 15. Les dimensions pixel exactes
> restent non récupérables (SwiftUI/AppKit programmatique, aucun NIB utile) ;
> ce qui est mesuré ici vient des `.strings` localisés fr/en, des classes Swift
> extraites par `strings -a`, des ressources (HEIF, PNG sidebar, Assets.car) et
> des mesures dynamiques `timings-dynamiques-cmm5.md`.
>
> Sources :
> - Extracteur `~/atelier/projet-nettoyeur/vague1-cmm5/scripts/extract_module_data.py`
>   → `modules.json` (strings fr/en, classes, hashes HEIF).
> - Icônes agrégées par `build_icons_cmm5.py`
>   → `~/atelier/projet-nettoyeur/cmm-analysis/exports/assets/icons-cmm5/`
>   + `exports/icons-cmm5-manifest.json` (SHA-256 par PNG/HEIF).
> - Classes : `strings -a` + regex `_TtC<len><module>` sur chaque binaire framework.

---

## Avertissement — ce qui est et n'est pas mesurable

Comme indiqué dans `ui-specs-complet.md`, **CMM 5.6.1 n'embarque aucun NIB
pour ses propres écrans** : toute mise en page est SwiftUI/AppKit programmatique.
Les dimensions exactes (frames, padding, marges, typo en pt) ne sont pas
récupérables en analyse statique sur Linux. Ce qui est présenté par module :

1. **Nom affiché fr + en** (depuis `Localizable.strings`, UTF-16).
2. **Icône source** (chemin bundle + chemin PNG extrait + SHA-256).
3. **Couleur d'accent** inférée depuis la named color du `.car` quand elle
   existe (voir `exports/colors.json`), sinon `non déterminée`.
4. **Classes principales** (3–8 par module), nom Swift démanglé partiellement.
5. **Vue intro** : texte et sous-titre, catégories listées, nom du bouton CTA.
6. **Vue scan** : type d'indicateur (circulaire déterminé/indéterminé, barre),
   texte affiché, timing mesuré quand une vidéo existe.
7. **Vue résultats** : layout générique (cartes, liste), textes, actions.
8. **Flux spécifique** : dépendances système (accès complet au disque, Mail,
   Moonlock pour Protection, comptes cloud pour CloudStorage, etc.).
9. **Renvoi** vers `timing-analysis.md` (statique ARM64) et
   `timings-dynamiques-cmm5.md` (mesures vidéo).

Convention : les textes cités sont **exacts**, caractères UTF-8 préservés ; les
`\n` dans les strings d'origine sont rendus par un saut de ligne.

---

## 0. Charpente CMM 5 — les 10 modules

L'ordre de sidebar réel de CMM 5 (observable sur captures et vidéos de référence)
regroupe les modules sans **titres de groupes** visibles (contrairement à CMM X
qui avait Protection / Speed / Files). Les frameworks sont nommés avec le suffixe
`Module` ou `UI` dans `Contents/Frameworks/`. Mapping complet :

| # | Slug interne | Nom fr | Nom en | Framework `.framework` | HEIF hero |
|---|---|---|---|---|---|
| 1 | `smart_care` | Entretien intelligent | Smart Care | SmartCareModule | Intro + Winter (hiver) |
| 2 | `junk_cleanup` | Nettoyage | Cleanup | JunkCleanupModule | Intro + ScanProgress |
| 3 | `protection` | Protection | Protection | ProtectionModule | Intro + ScanProgress |
| 4 | `performance` | Performances | Performance | PerformanceModule | Intro + ScanProgress |
| 5 | `applications` | Applications | Applications | ApplicationsModule | Intro + ScanProgress |
| 6 | `organize` | Mes fichiers inutiles | My Clutter | OrganizeModule | Intro + ScanProgress |
| 7 | `space_lens` | Télescope | Space Lens | SpaceLensModule | Intro + ScanProgress |
| 8 | `cloud_storage` | Nettoyage cloud | Cloud Cleanup | CloudStorageModule | Intro + ScanProgress |
| 9 | `toolbox` | Mes outils | My Tools | ToolboxModule | — (pas de hero) |
| 10 | `assistant` | Assistant | Assistant | AssistantModule | — (vue dashboard, pas scan) |

Taille des HEIF (octets) : la plupart ~420–590 Ko, **SmartCare_Intro = 1 111 707 o**
et **SmartCare_Intro_Winter = 2 868 031 o** : Smart Care est le seul module avec
deux variantes d'intro (saisonnière) et un hero bien plus lourd — confirme son
statut de module vitrine.

Observations transverses :

- **Assistant n'a pas d'icône sidebar extraite** : son `Sidebar_ModuleIcon_Active`
  est absent de `fw-AssistantModule`. Explication probable : la vue Assistant est
  ouverte depuis la barre d'outils (bouton compagnon) et non depuis la sidebar
  modules. À confirmer sur capture macOS réelle.
- **Toolbox n'a pas de HEIF hero** : son intro est une grille de tuils, pas une
  image héros animée (listing d'outils rapides).
- **Tous les modules** (sauf Assistant et Toolbox) ont deux HEIF nommées
  `<Module>_Intro.heif` et `<Module>_ScanProgress.heif` — ce sont les grandes
  images placées derrière la vue d'accueil et pendant l'analyse. Elles sont
  **statiques** (pas d'animation HEIC multi-frame observable à la décompression),
  animées côté SwiftUI par parallaxe + blur radial via `UbiquitousButtonUI`.
- Les textes **`intro_subtitle`** et **`intro_screen_subtitle`** sont parfois
  identiques, parfois différents : `intro_subtitle` = version courte (survol
  bouton / tuile sidebar), `intro_screen_subtitle` = version pleine vue.

---

## 1. Smart Care — « Entretien intelligent »

### 1.1 Identité
- **Framework** : `SmartCareModule.framework` (+ dépendance `AssistantUI` pour les cartes).
- **Nom fr** : `Entretien intelligent` (`module_name`).
- **Nom en** : `Smart Care` (`module_name`, `intro_screen_title`).
- **Rôle** : module vitrine et point d'entrée par défaut. Combine une analyse
  rapide multi-modules et des recommandations d'entretien.

### 1.2 Icône sidebar
- `exports/assets/icons-cmm5/smart_care/sidebar_active/Module-Smart_Care,_Active-On,_HCM-Off.png`
  + `@2x.png` (depuis `fw-SmartCareModule/Sidebar_ModuleIcon_Active/`).
- Variante inactive dans `sidebar_inactive/`.
- Pas de variante désactivée (Smart Care n'est jamais désactivé).
- Couleur d'accent : non isolée en named color propre, **cohérente avec l'accent
  système menthe/vert** observable sur les captures de la vidéo 03.

### 1.3 Classes Swift principales
```
SmartCareModule.SmartCareMainFlow         → coordinateur entrée du flux
SmartCareModule.SmartCareView             → vue racine SwiftUI
SmartCareModule.SmartCareAlerter          → gestion des alertes modales
SmartCareModule.RunActiveView             → vue « exécution en cours »
SmartCareModule.CardCommonView            → carte résultat générique
SmartCareModule.LAOFCardViewModel         → carte Large / Old / Orphan Files
SmartCareModule.SmartCareCheckbox         → case à cocher propre au module
SmartCareModule.SmartCareNotificationsFlow → sous-flux notifications
```

### 1.4 Vue intro
- **Titre affiché fr** : `Bienvenue dans CleanMyMac` (`intro_title`).
- **Titre écran fr** : `Entretien intelligent` (`intro_screen_title`).
- **Sous-titre fr court** : `Pour commencer, lancez une analyse rapide et complète de votre Mac.` (`intro_subtitle`).
- **Sous-titre fr long** : `L'entretien rapide qui s'occupe de l'essentiel.` (`intro_screen_subtitle`).
- **Catégories présentées** (`intro_category_*`) :
  - `intro_category_quick_scan` : « Analyse rapide » / « Quick Scan ».
  - `intro_category_system_tuneup` : « Optimisation du système » / « System Tune-up ».
  - `intro_category_security_check` : « Contrôle de sécurité » / « Security Check ».
- **Hero HEIF** : `SmartCare_Intro.heif` 1.1 Mio, variante hiver `SmartCare_Intro_Winter.heif` 2.8 Mio (basculée selon le mois côté runtime — voir `ScheduledContent` dans `MainAppUI`).
- **CTA** : `ubiquitous_button_scan` = « Analyser » / « Scan » (bouton métal CMM — voir §24 shaders).
- **CTA pendant scan** : `ubiquitous_button_scan_stop` = « Stop ».

### 1.5 Vue progression
- Indicateur circulaire déterminé — même classe que `CMProgressIndicator` identifiée dans `timing-analysis.md` (durée arc 389 ms EaseInEaseOut par événement).
- Texte progression : utilise les strings `scan_progress_*` du module courant pendant la phase couverte (ex. pendant la sous-analyse Cleanup, les strings Cleanup s'affichent). L'aggrégation Smart Care ne possède pas de `scan_progress_title` propre.
- Durée totale mesurée vidéo 03 : **~14 s** du bouton Analyser au premier résultat (voir `timings-dynamiques-cmm5.md` §1).

### 1.6 Vue résultats
- Titre : `Vos tâches sont prêtes. Voici ce que nous avons trouvé :` (`scan_results_title`).
- Cartes ventilées par sous-module :
  - `applications_scan_result_module_title` = « Mises à jour vitales » / « Vital Updates ».
  - `myClutter_scan_result_module_title` = « Téléchargements en double » / « Duplicate Downloads ».
  - `myClutter_laof_scan_result_module_title` = « Fichiers volumineux » / « Large Files ».
  - (d'autres `<module>_scan_result_module_title` existent dans les strings — inspection complète via `strings_fr` du JSON).
- Chaque carte a boutons :
  - `actionButtonReviewTitle` = « Examiner » / « Review ».
  - `actionButtonEnableTitle` = « Activer » / « Enable ».
- CTA pied : `ubiquitous_button_run` = « Exécuter » / « Run » ; variante stop `ubiquitous_button_run_stop` = « Stop ».
- Lien historique : `view_log_button_title` = « Afficher l'historique ».
- Reset : `start_over_button` = « Recommencer ».

### 1.7 Flux spécifique
- Smart Care orchestre des sous-analyses de **Junk Cleanup, My Clutter, Applications, Performance, Protection** (visible via les classes `<module>_scan_result_module_title`). C'est le seul module qui agrège d'autres modules.
- Smart Care peut ouvrir Moonlock (voir `SmartCareMainFlow` + strings dans `Protection`), demander les permissions FDA (`speed_up_mail_fda_popover_button` repris).
- Pas d'alerte « rien trouvé » spécifique : la liste des cartes est vide mais la vue reste la même.

### 1.8 Timing dynamique (depuis vidéo 03)
Voir `timings-dynamiques-cmm5.md` §1 : 9 segments de mouvement entre t=24.0 et t=38.0 s, dominante Bézier custom (fit RMSE 0.007–0.058), respirations à 500 ms et 667 ms, un `ressort k=150` identifié à l'entrée de la carte résultat principale (t=31.4 → +667 ms).

---

## 2. Junk Cleanup — « Nettoyage »

### 2.1 Identité
- **Framework** : `JunkCleanupModule.framework`.
- **Nom fr** : `Nettoyage` (`module_name`).
- **Nom en** : `Cleanup` (`module_name`).
- **Rôle** : scanner et supprimer fichiers système inutiles, pièces jointes Mail et corbeilles. **Successeur fusionné** des anciens modules CMM X SystemJunk + MailAttachments + TrashBins.

### 2.2 Icône sidebar
- `icons-cmm5/junk_cleanup/sidebar_active/Module-Junk_Cleanup,_Active-On,_HCM-Off.png` + `@2x`.
- Désactivée : `JunkCleanup_Disabled.png` + `@2x.png` — affichée quand FDA pas accordé.
- Accent : non isolé en named color (sidebar utilise la couleur globale « accent »).

### 2.3 Classes Swift principales
```
JunkCleanupModule.JunkCleanupRootNode          → racine arbre scan
JunkCleanupModule.JunkCleanupTileNode          → nœud tuile résultat
JunkCleanupModule.SystemJunkNodeMapper         → sous-scanner système
JunkCleanupModule.MailJunkNodeMapper           → sous-scanner Mail
JunkCleanupModule.TrashJunkNodeMapper          → sous-scanner corbeilles
JunkCleanupModule.XcodeJunkNodeMapper          → sous-scanner caches Xcode
JunkCleanupModule.JunkCleanupTilesMapper       → mapping tuile → UI
JunkCleanupModule.LanguagePreferences          → fichiers langues inutiles (sous-module)
```

### 2.4 Vue intro
- **Titre écran fr** : `Suppression des fichiers inutiles` (`intro_screen_title`).
- **Sous-titre long fr** : `Nettoyez votre système pour profiter de performances optimales et récupérer de l'espace disque.` (`intro_screen_subtitle`).
- **Catégories** :
  - `intro_category_system_junk` = « Fichiers système inutiles ».
  - `intro_category_mail_attachments` = « Pièces jointes Mail ».
  - `intro_category_trash_bins` = « Corbeilles ».
- **Hero HEIF** : `JunkCleanup_Intro.heif` 495 Kio.
- **CTA** : `ubiquitous_button_scan` (hérité commun).

### 2.5 Vue progression
- **Indicateur** : circulaire déterminé (même arc 389 ms EaseInEaseOut).
- **Hero HEIF pendant scan** : `JunkCleanup_ScanProgress.heif` 439 Kio.
- **Titre scan** : `Recherche de fichiers inutiles…` (`scan_progress_title`).
- **Flow custom par type scanné** :
  - Corbeilles : `custom_flow_trashBin_scan_progress_title` + `_subtitle` = « CleanMyMac recherche dans les corbeilles les éléments dont vous n'avez plus besoin. ».
  - System : `custom_flow_systemJunk_scan_progress_*` = « CleanMyMac recherche les fichiers redondants qui occupent de l'espace de stockage. ».
  - Mail : `custom_flow_mailAttachments_scan_progress_*` = « CleanMyMac recherche les pièces jointes téléchargées dont vous n'avez peut-être plus besoin. ».

### 2.6 Vue résultats
- **Titre** : `Votre Mac contient %@ de fichiers inutiles.` (`scan_results_header_title`).
- **CTA principal** : `Examiner tous les fichiers inutiles` (`scan_results_open_data_manager_button`).
- **État zéro** :
  - Titre : `Votre Mac est impeccable !` (`scan_results_nothing_found_title`).
  - Sous-titre : `Il n'y a rien à nettoyer dans votre système.`.
- **Groupes** dans le Data Manager (depuis `strings_fr` complet) :
  - `system_junk_category_title` = « Fichiers système inutiles » + description.
  - `system_junk_deleted_users_group_title` = « Utilisateurs supprimés ».
  - `system_junk_broken_login_items_group_title` = « Éléments d'ouverture endommagés ».
  - `system_junk_broken_preferences_group_title`, `system_junk_asl_logs_*`, `system_junk_downloads_logs_*`, `system_junk_document_versions_*`, `system_junk_ios_backup_*`.

### 2.7 Flux spécifique
- **Dépendance FDA** : certaines sous-analyses sont bloquées sans accès complet au disque. `all_tasks_disabled_alert_action_button_title` = « Accéder aux réglages ».
- **Confirmation iOS backup** : alerte double de type « Supprimer quand même » (`system_junk_ios_backup_latest_alert_confirm_button`) pour éviter de supprimer la sauvegarde la plus récente.
- **Dépendance Mail** : scan pièces jointes demande accès au dossier Mail (voir `MailAttachmentsDomain`).

### 2.8 Icônes de catégorie
`fw-JunkCleanupModule/` contient `intro-category-mail-attachments/`, `intro-category-system-junk/`, `intro-category-trash-bins/` (PNG @1x/@2x extraites), plus `system-junk_*` (icônes par groupe : deleted-users, broken-login-items, broken-preferences, asl-logs, downloads-logs, document-versions, ios-backup, etc.) — 37 ensembles d'assets au total (`manifest.json`).

---

## 3. Protection — « Protection »

### 3.1 Identité
- **Framework** : `ProtectionModule.framework`.
- **Nom fr/en** : `Protection` / `Protection`.
- **Rôle** : analyse de fichiers malveillants (Moonlock engine), contrôle de
  confidentialité (traces navigateurs, permissions app), détection des réseaux
  Wi-Fi mémorisés douteux. Fusion CMM X de MalwareRemoval + Privacy.

### 3.2 Icône sidebar
- `icons-cmm5/protection/sidebar_active/Module-Protection,_Active-On,_HCM-Off.png` + `@2x`.
- Désactivée : `Protection_Disabled.png` + `@2x`.

### 3.3 Classes Swift principales
```
ProtectionModule.ProtectionRootNode (implicite)
ProtectionModule.MalwareNodeMapper     → scan Moonlock
ProtectionModule.PrivacyNodeMapper     → privacy
ProtectionModule.ChromeNodeMapper      → scan Chrome
ProtectionModule.SafariNodeMapper      → scan Safari
ProtectionModule.FirefoxNodeMapper     → scan Firefox
ProtectionModule.NetworkNodeMapper     → réseaux Wi-Fi mémorisés
ProtectionModule.PrivacyTileNode       → tuile résultat privacy
```

### 3.4 Vue intro
- **Titre écran fr** : `Protection` (`intro_screen_title`).
- **Sous-titre fr** : `Analysez votre Mac pour détecter toutes sortes de menaces et de failles.` (`intro_subtitle`).
- **Variante Moonlock** : `intro_subtitle_moonlock` = `Gardez la maîtrise de votre vie privée et des autorisations accordées aux applications.` (affichée selon l'abonnement).
- **Bouton config** : `intro_malware_settings_button_title` = « Configurer l'analyse ».
- **Catégories** :
  - `intro_category_malware_removal` = « Suppression des fichiers malveillants ».
  - `intro_category_privacy_check` = « Contrôle de confidentialité ».
  - `intro_category_application_permissions` = « Autorisations des applications ».
- **Hero HEIF** : `Protection_Intro.heif` 465 Kio.

### 3.5 Vue progression
- **Indicateur** : circulaire déterminé, deux passes (malware puis privacy).
- **Hero HEIF** : `Protection_ScanProgress.heif` 398 Kio (le plus léger).
- **Header pendant scan** : `scan_results_bg_scan_header_title` = `Recherche de menaces…\nVous pouvez à tout moment ajuster les éléments confidentiels.` (le `\n` dans la string crée un saut de ligne dans la vue).

### 3.6 Vue résultats
- **État zéro titre** : `Votre Mac est protégé contre les menaces.`.
- **État zéro sous-titre** : `CleanMyMac n'a pas détecté d'élément malveillant ni de faille.`.
- **Menaces trouvées — CTA** : `scan_results_threats_found_open_data_manager_button` = « Voir les menaces détectées ».
- **Pas de menace, privacy à ajuster — CTA** : `scan_results_no_threats_open_data_manager_button` = « Gérer les éléments confidentiels ».
- **Header pas de menace** : `scan_results_no_threats_header_title` = `Aucune menace détectée.\nN'hésitez pas à ajuster vos éléments confidentiels.`.
- **Court header** : `scan_results_no_threats_short_header_title` = `N'hésitez pas à ajuster vos éléments confidentiels.`.

### 3.7 Actions et flux
- **Bouton malware stop** : `tile_malware_stop_scan_button` = « Arrêter ».
- **Ouvrir Moonlock** : `tile_malware_openMoonlock_button` = « Ouvrir Moonlock » (app compagnon MacPaw).
- **Tuile générique** : `tile_review_button` = « Examiner », `tile_remove_button` = « Supprimer ».
- **Permissions système** : `system_extension_item_cannot_be_removed_warning_button_title` = « Accéder aux réglages d'accès complet au disque » (permission FDA requise pour lire certaines extensions système).
- **Flux temps réel** : la protection peut tourner en arrière-plan (`CleanMyLiveBackground.framework`, voir `scan_results_bg_scan_header_title`).

### 3.8 Nombre de clés strings = 180 (le plus fourni avec CloudStorage). Riche en sous-cas :
scan en cours vs scan background vs scan en pause vs protection temps réel active ; voir le JSON `modules.json` pour l'arborescence complète.

---

## 4. Performance — « Performances »

### 4.1 Identité
- **Framework** : `PerformanceModule.framework`.
- **Nom fr/en** : `Performances` / `Performance`.
- **Rôle** : exécution de tâches de maintenance système (vidage DNS, réparation
  permissions, purge RAM…), gestion des éléments d'ouverture (login items) et
  des éléments d'arrière-plan (launch daemons). Fusion CMM X de Optimization +
  Maintenance + LoginItems.

### 4.2 Icône sidebar
- `icons-cmm5/performance/sidebar_active/Module-Performance,_Active-On,_HCM-Off.png` + `@2x`.
- Désactivée : `Performance_Disabled.png` + `@2x`.

### 4.3 Classes Swift principales
```
PerformanceModule.PerformanceRootNode
PerformanceModule.PerformanceTilesMapper
PerformanceModule.LoginItemsNodeMapper
PerformanceModule.LoginItemsTilesMapper
PerformanceModule.BackgroundItemsNodeMapper
PerformanceModule.PerformanceScannerFactory
PerformanceModule.LoginItemsFlowCoordinator
PerformanceModule.PerformanceModuleBuilder
```

### 4.4 Vue intro
- **Titre écran fr** : `Performances`.
- **Sous-titre fr** : `Exécutez les tâches d'entretien recommandées pour optimiser les performances de votre Mac.` (`intro_subtitle` — contient un saut de ligne dans la source : `optimiser\nles performances`).
- **Catégories** :
  - `intro_category_maintenance_tasks` = « Tâches d'entretien ».
  - `intro_category_login_items` = « Éléments d'ouverture ».
  - `intro_category_background_items` = « Éléments d'arrière-plan ».
- **Hero HEIF** : `Performance_Intro.heif` 543 Kio.

### 4.5 Vue progression
- **Indicateur** : circulaire déterminé (court, inventaire rapide des éléments).
- **Hero HEIF** : `Performance_ScanProgress.heif` 467 Kio.
- Pas de `scan_progress_title` dédié dans le module (hérite du commun).

### 4.6 Vue résultats
- **Header** : `Suivez nos recommandations\nou exécutez manuellement des tâches d'optimisation des performances.` (`scan_results_header_title`).
- **CTA principal** : `Voir toutes les tâches` (`scan_results_open_data_manager_button`).
- **État zéro** : `Aucune tâche recommandée.` + `Votre Mac est en pleine forme.`.
- **Tuile « exécuter »** : `tile_run_tasks_button` = « Exécuter les tâches ».
- **Mail FDA** : `speed_up_mail_fda_popover_button` = « Accorder l'accès » (optimisation Mail nécessite FDA).

### 4.7 Flux spécifique
- Les login items et background items s'activent ou se désactivent **sans suppression** (toggle).
- Les tâches d'entretien `tasks` (purge RAM, vidage DNS, etc.) sont exécutables individuellement ou en lot ; chaque tâche a un état `pending/running/done/error`.
- Dépendance SMAppService / BackgroundManager (OS 13+) pour les background items.

---

## 5. Applications — « Applications »

### 5.1 Identité
- **Framework** : `ApplicationsModule.framework`.
- **Nom fr/en** : `Applications` / `Applications`.
- **Rôle** : désinstallation d'apps, mise à jour (en passant par le système ou la
  source d'origine), nettoyage des résidus. Fusion CMM X de Uninstaller + Updater + Leftovers.

### 5.2 Icône sidebar
- `icons-cmm5/applications/sidebar_active/Module-Applications,_Active-On,_HCM-Off.png` + `@2x`.
- Désactivée : `Applications_Disabled.png` + `@2x`.

### 5.3 Classes Swift principales
```
ApplicationsModule.ApplicationsRootNode
ApplicationsModule.SelectionHandler
ApplicationsModule.SelectionCapability
ApplicationsModule.UpdaterTilesMapper
ApplicationsModule.LeftoversTilesMapper
ApplicationsModule.RemovalProgressProxy
ApplicationsModule.SystemUpdater
ApplicationsModule.ImageSliderItemView
```

### 5.4 Vue intro
- **Titre écran fr** : `Applications`.
- **Sous-titre fr long** : `Prenez le contrôle de vos applications : désinstallez-les, mettez-les à jour et supprimez les résidus d'applications précédemment désinstallées.` (`intro_screen_subtitle`).
- **Catégories** :
  - `intro_category_app_uninstaller` = « Désinstallateur d'applications ».
  - `intro_category_app_updater` = « Mise à jour des applications ».
  - `intro_category_file_leftovers` = « Résidus de fichiers ».
- **Hero HEIF** : `Applications_Intro.heif` 589 Kio.

### 5.5 Vue progression
- **Indicateur** : circulaire déterminé, phase courte (inventaire fichiers système).
- **Hero HEIF** : `Applications_ScanProgress.heif` 506 Kio.

### 5.6 Vue résultats
- **État zéro titre** : `Aucune application détectée sur ce Mac.`.
- **État zéro sous-titre** : `Il peut être judicieux d'installer des logiciels.` (ton humoristique, cohérent avec le reste de l'app).
- **CTA principal** : `Gérer mes applications` (`scan_results_open_data_manager_button`).
- **Boutons tuiles** :
  - `tile_review_button` = « Examiner ».
  - `tile_uninstall_button` = « Désinstaller ».
  - `tile_remove_button` = « Supprimer » (pour résidus).
  - `tile_update_button` = « Mettre à jour ».
  - `tile_system_update_update_button_title` = « Voir la mise à jour » (mise à jour macOS).

### 5.7 Flux spécifique
- **Popover de mise à jour** : `popover_system_update_button_title` = « Accéder aux Réglages Système » (MàJ macOS gérée par Réglages, pas par CMM).
- `popover_update_app_manually_button` = « Ouvrir » — ouvre l'app pour laisser son auto-update faire.
- Les apps gérées par App Store, Setapp ou Homebrew sont mises à jour via leur source (code dans `ApplicationsService`).

---

## 6. My Clutter — « Mes fichiers inutiles »

### 6.1 Identité
- **Framework** : `OrganizeModule.framework` (nom interne « Organize », différent du label marketing « My Clutter »).
- **Nom fr** : `Mes fichiers inutiles`.
- **Nom en** : `My Clutter`.
- **Rôle** : détecter et supprimer doublons, images similaires, fichiers volumineux, téléchargements oubliés.

### 6.2 Icône sidebar
- `icons-cmm5/organize/sidebar_active/Module-File_Organise,_Active-On,_HCM-Off.png` + `@2x` (notez le nom interne `File Organise`).
- Inactive similaire.
- **Pas de variante désactivée** dans l'extraction (jamais désactivé à ce qu'on sait).

### 6.3 Classes Swift principales
```
OrganizeModule.OrganizeRootNode
OrganizeModule.LAOFNodeMapper          → Large / Old / Orphan Files
OrganizeModule.DuplicatesTile
OrganizeModule.SimilarsTile            → images similaires
OrganizeModule.DownloadsTile
OrganizeModule.MediaGalleryView        → vue galerie média
OrganizeModule.SelectionAlerter
```

### 6.4 Vue intro
- **Titre écran fr** : `Mes fichiers inutiles`.
- **Sous-titre fr** : `Passez en revue vos fichiers et faites du tri en quelques clics.`.
- **Variante court** (`intro_subtitle`) : `Examinez votre espace de stockage pour supprimer les fichiers dont vous n'avez pas besoin et désencombrer votre disque.`.
- **Catégories** :
  - `intro_category_large_files` = « Fichiers volumineux ».
  - `intro_category_duplicates` = « Doublons ».
  - `intro_category_similar_images` = « Images similaires ».
  - `intro_category_downloads` = « Téléchargements ».
- **Hero HEIF** : `MyClutter_Intro.heif` 521 Kio.

### 6.5 Vue progression
- **Indicateur** : circulaire déterminé, **analyse longue** (lecture hash de nombreux fichiers).
- **Hero HEIF** : `MyClutter_ScanProgress.heif` 450 Kio.

### 6.6 Vue résultats
- **État zéro titre** : `Comment faites-vous pour entretenir si bien votre Mac ?` (ton personnel, même punchline utilisée par CloudStorage).
- **État zéro sous-titre** : `Aucun fichier inutile détecté.`.
- **CTA** : `Examiner tous les fichiers` (`scan_results_open_data_manager_button`).
- **Rescan partiel** : `partial_scan_result_rescan_button` = « Réanalyser ».
- **Flow clean complete** : `cleanup_complete_review_remaining_button_title` = « Examiner d'autres éléments ».
- **Déverrouillage fonctionnalités** : `tile_unlock_button` = « Débloquer les nouveautés » (abonnement).

### 6.7 Flux spécifique
- Vue galerie média (`MediaGalleryView`) pour prévisualiser doublons d'images.
- Sélection multi-fichiers avec `SelectionAlerter` qui avertit avant suppression massive.
- Analyse volumineux : seuil par défaut ~100 Mo (constante dans `LAOFNodeMapper`, non récupérable).

---

## 7. Space Lens — « Télescope »

### 7.1 Identité
- **Framework** : `SpaceLensModule.framework` (+ `SpaceLensUI.framework`).
- **Nom fr** : `Télescope` (localisation francisée du nom marketing « Space Lens »).
- **Nom en** : `Space Lens`.
- **Rôle** : visualisation du stockage (treemap/sunburst), repérage des gros dossiers, nettoyage ciblé.

### 7.2 Icône sidebar
- `icons-cmm5/space_lens/sidebar_active/Module-SpaceLens,_Active-On,_HCM-Off.png` + `@2x`.
- Désactivée : `SpaceLens_Disabled.png` + `@2x`.

### 7.3 Classes Swift principales
```
SpaceLensModule.SpaceLensRootNode
SpaceLensModule.SpaceLensItemNode
SpaceLensModule.SpaceLensNodeMapper
SpaceLensModule.SpaceLensFormatter
SpaceLensModule.SpaceLensKnowledgeBase    → base de connaissance fichiers connus
SpaceLensModule.SpaceLensCleanTaskInfo
SpaceLensModule.SpaceLensNodeCleaner
SpaceLensModule.VolumeModelProvider
```

### 7.4 Vue intro
- **Titre écran fr** : `Télescope`.
- **Sous-titre fr** : `Repérez quels éléments occupent le plus d'espace disque et nettoyez rapidement votre espace de stockage.`.
- **Catégories** :
  - `intro_category_visual_storage_map` = « Cartographie de votre stockage ».
  - `intro_category_hidden_files_uncovered` = « Détection des fichiers cachés ».
  - `intro_category_large_folders_overview` = « Vue d'ensemble des dossiers volumineux ».
- **Hero HEIF** : `SpaceLens_Intro.heif` 501 Kio.

### 7.5 Vue progression
- **Indicateur** : circulaire déterminé, phase longue (parcours filesystem complet).
- **Hero HEIF** : `SpaceLens_ScanProgress.heif` 428 Kio.
- **Titre scan** : `Visualisation de votre espace de stockage…` (`scan_progress_title`).

### 7.6 Vue résultats
- Pas d'écran « header » générique : le résultat **est** la visualisation. Les boutons disponibles :
  - `spacelens_results_review_button_title` = « Examiner et supprimer ».
  - `spacelens_results_remove_button_title` = « Supprimer ».
  - `spacelens_results_purgeable_space_tooltip_button_title` = « Libérer l'espace purgeable ».
  - `spacelens_results_nothing_found_start_over_button_title` = « Recommencer ».
- **Flow de fin de nettoyage** :
  - `cleanup_complete_done_button_title` = « OK ».
  - `cleanup_complete_review_remaining_button_title` = « Examiner d'autres éléments ».
  - `cleanup_complete_failure_try_again_button_title` = « Réessayer ».
- **Confirmation local/cloud** : `spacelens_cloud_local_alert_confirm_button` = « Continuer » (alerte quand on supprime un fichier local synchronisé à un cloud).

### 7.7 Flux spécifique
- **Visualisation** : probablement sunburst/treemap SwiftUI avec données `VolumeModelProvider` (framework contient `GradientTextLabel` et `SecureConnectionView` similaires à CloudStorage — réutilisation de composants).
- **Purgeable space** : accès à l'API `NSFileManager.volumePurgeableCapacity` pour nettoyer les snapshots APFS.
- **Knowledge base** : `SpaceLensKnowledgeBase` permet d'identifier les gros dossiers connus (ex. `~/Library/Caches`, `~/Downloads`) et de proposer un nettoyage ciblé.

---

## 8. Cloud Cleanup — « Nettoyage cloud »

### 8.1 Identité
- **Framework** : `CloudStorageModule.framework` (+ `CloudStorageUI`).
- **Nom fr** : `Nettoyage cloud`.
- **Nom en** : `Cloud Cleanup`.
- **Rôle** : connecter comptes Dropbox, Google Drive, OneDrive ; parcourir les fichiers cloud ; supprimer ou désynchroniser pour libérer espace local et/ou cloud.

### 8.2 Icône sidebar
- `icons-cmm5/cloud_storage/sidebar_active/Module-CloudManager,_Active-On,_HCM-Off.png` + `@2x` (nom interne `CloudManager`).
- Désactivée : `CloudCleanup_Disabled.png` + `@2x` (ou `CloudStorage_Disabled`, voir manifeste).

### 8.3 Classes Swift principales
```
CloudStorageModule.CloudStorageRootNode
CloudStorageModule.CloudStorageItem
CloudStorageModule.CloudLocalItemEvictor      → désynchro local
CloudStorageModule.CloudScannerFactory
CloudStorageModule.VolumeModelProvider
CloudStorageModule.SecureConnectionView
CloudStorageModule.GradientTextLabel
```
Classes réutilisées entre `CloudStorageModule` et `SpaceLensModule` : `VolumeModelProvider`, `GradientTextLabel` — probablement extraites dans un futur refactoring commun.

### 8.4 Vue intro
- **Sous-titre fr** : `Faites du ménage dans vos fichiers cloud pour libérer de l'espace et maîtriser votre stockage.`.
- **Variante en** : `Tidy up your cloud files to save space and keep your storage in check.`.
- **Pas de catégories listées** (`intro_category_*` absents) — l'intro liste les comptes cloud à connecter plutôt.
- **Hero HEIF** : `CloudStorage_Intro.heif` 554 Kio.

### 8.5 Vue progression
- **Indicateur** : circulaire déterminé, phase potentiellement longue (API réseau Dropbox/GDrive/OneDrive).
- **Hero HEIF** : `CloudStorage_ScanProgress.heif` 465 Kio.
- Pas de `scan_progress_title` dédié à CloudStorage (hérite).

### 8.6 Vue résultats
- **Header fr** : `%@ fichiers cloud détectés` (`scan_results_summary_title`).
- **Par type** : `scan_results_title` = `%@ de fichiers %@ détecté(s)` (deux params : taille, type).
- **CTA summary** : `scan_results_summary_button_title` = « Examiner tous les fichiers ».
- **État zéro titre** : `Comment faites-vous pour entretenir si bien votre Mac ?` (même punchline que My Clutter).
- **État zéro sous-titre** : `Il n'y a apparemment aucun fichier cloud à afficher.`.
- **Espace utilisé** : `scan_results_used_space_title` = `%@ utilisés` (par cloud).
- **Cloud non connecté** : `scan_results_cloud_storage_not_connected_title` = « Non connecté ».

### 8.7 Actions et flux
- **Ajouter un cloud** : `cloud_add_button_title` = « Ajouter un autre cloud ».
- **Connecter desktop app** : `cloud_add_local_account_button` = « Connecter à l'application pour ordinateur ».
- **Alerte contexte supprimer** : `info_button_remove_description` = `Si vous supprimez les fichiers sélectionnés, ils seront supprimés de votre stockage cloud et de %@.` (cloud + machine).
- **Alerte contexte désynchroniser** : `info_button_unsync_description` = `Si vous désynchronisez les fichiers sélectionnés, ils seront supprimés de %@, mais ils resteront conservés dans votre stockage cloud.`.
- **Confirmation trust** : `cloud_trust_modal_continue_button` = « Continuer ».
- **Enquête d'erreur** : `scan_alerter_error_survey_button_text` = « Donner des détails ».

### 8.8 Dépendances système
- OAuth : `AppAuth.framework`, `Features_PurchaseFlow.bundle` pour la gestion de la session.
- Dropbox : `SwiftyDropbox`.
- Google : `GTMSessionFetcher` + `GoogleAPIClientForREST_Drive`.
- OneDrive : via Microsoft Graph (impl. interne, pas de framework tiers visible).
- 275 strings = le plus gros vocabulaire des 10 modules (gestion d'erreurs très fine).

---

## 9. My Tools — « Mes outils »

### 9.1 Identité
- **Framework** : `ToolboxModule.framework`.
- **Nom fr** : `Mes outils`.
- **Nom en** : `My Tools`.
- **Rôle** : grille d'outils spécialisés (shredder, flush DNS, reset settings, etc.) accessibles directement sans analyse préalable.

### 9.2 Icône sidebar
- `icons-cmm5/toolbox/sidebar_active/Module-MyTools,_Active-On,_HCM-Off.png` + `@2x`.
- **Pas de HEIF hero** — la vue est une grille, pas un héros animé.
- **Pas de variante désactivée** (toujours accessible).

### 9.3 Classes Swift principales
```
ToolboxModule.ToolboxIntroView
ToolboxModule.ToolboxIntroViewModel
ToolboxModule.ToolboxIntroItemView       → tuile outil
ToolboxModule.ToolboxIntroHeaderView
ToolboxModule.ToolboxFlowProvider
ToolboxModule.ToolboxModuleBuilder
ToolboxModule.ToolboxModuleResources
ToolboxModule.ToolboxScanDependency
```

### 9.4 Vue intro
- **Sous-titre fr** : `Des outils ultra rapides et spécialisés : nettoyez, protégez et entretenez votre Mac en quelques clics.`.
- **Champ recherche** : `intro_search_placeholder` = « Rechercher… ».
- **Pas de CTA bouton** : chaque tuile outil est elle-même cliquable.
- **Nombre de strings** : **15 seulement** — minimal, le module est presque sans texte propre (le gros du texte vient de chaque sous-outil, hors module).

### 9.5 Vue scan
- **Il n'y a pas de scan global Toolbox.** Chaque outil a son propre flux.
- Pas de `scan_progress_*`, pas de `scan_results_*`.

### 9.6 Vue résultats
- Pas d'écran résultat agrégé — chaque outil produit son propre résultat dans son propre modal ou vue.

### 9.7 Flux spécifique
- **Alerte retour** : `alert_back_cancel_button` = « Annuler », `alert_back_confirm_button` = « OK » (si on quitte un outil en cours).
- Chaque tuile ouvre un outil dédié : Shredder, Flush DNS, Reset Settings, Repair Permissions, Large & Old Files (lien vers My Clutter), etc. Les outils eux-mêmes vivent dans d'autres frameworks (`ShredderDomain`, `MaintenanceService`, etc.).

---

## 10. Assistant — « Assistant »

### 10.1 Identité
- **Framework** : `AssistantModule.framework` (+ `AssistantUI`, `AssistantDomain`, `AssistantCore`).
- **Nom fr/en** : `Assistant` / `Assistant` (clé `Assistant_Module_Title`).
- **Rôle** : vue dashboard de santé du Mac avec représentation 3D du modèle de Mac détecté. Le seul module **sans scan dédié** — il observe l'état en continu.

### 10.2 Icône sidebar
- **Aucune icône sidebar** extraite du `fw-AssistantModule`. Explication probable : l'Assistant est ouvert via un bouton compagnon de la barre d'outils (comparable à l'icône d'un assistant IA), pas via la sidebar modules. À confirmer sur capture macOS.
- Les icônes extraites dans `fw-AssistantModule/` : `Generic device – Critical/Excellent/Fair/Good/Requires attention/Start`, `DeviceGlow_*`, `BackgroundGlowColor_*`, `GlowMask_iMac`, `GlowMask_macBook` — ce sont les **images de l'appareil** rendues au centre de la vue dashboard, avec un halo coloré selon l'état.
- `fw-AssistantUI/` contient les `HealthStatusCritical/Excellent/Fair/Good/Poor/Unknown` (icônes d'état).

### 10.3 Classes Swift principales
```
AssistantModule.DeviceGlowView           → vue avec halo autour de l'appareil
AssistantModule.IMacFactory              → fabrique rendu iMac
AssistantModule.MacBookFactory
AssistantModule.MacProFactory            → autres modèles Mac
AssistantModule.GemController            → contrôle de la « gemme » animée
AssistantModule.ClearWKWebView           → WebView utilisée par le chat
AssistantDomain.MacModelSimulatableViewController
```

### 10.4 Vue dashboard
- **Pas d'intro screen** au sens Smart Care / Junk Cleanup. Dashboard affiché directement.
- **États santé** (5 niveaux, voir strings) :
  - `MacState_Description_Critical` = `Nous vous recommandons vivement de prendre les mesures nécessaires et de rétablir le fonctionnement normal de votre Mac.`.
  - `MacState_Description_RequiresAttention` = `Votre Mac n'est pas en bonne forme. Exécutez des tâches d'entretien pour lui redonner un coup de fouet.`.
  - `MacState_Description_Normal` = `Votre Mac fonctionne relativement bien, mais nous vous recommandons d'effectuer certaines activités d'entretien pour éviter la dégradation des performances.`.
  - `MacState_Description_Good` = `Votre Mac est en forme. Exécutez les tâches d'entretien pour qu'il fonctionne encore mieux.`.
  - `MacState_Description_Excellent` = `Votre Mac se porte parfaitement bien. Entretenez-le régulièrement pour qu'il reste en forme.`.
- **Popover titre** : `MacStatePopover_title` = `État de santé de votre Mac :`.
- **Popover recommandations** (`MacStatePopover_*Recommendation`) : conseils spécifiques (drive health critique, batterie critique, FDA non accordé, menu CMM à activer, scan malware approfondi à lancer).

### 10.5 Boutons
- `dashboard_button_view_all` = « Tout afficher ».
- `dashboard_button_hide_all` = « Tout masquer ».

### 10.6 Flux spécifique
- **Animation gemme** : `GemController` pilote une gemme/pierre centrale qui change de couleur et pulse selon l'état santé.
- **Halo d'appareil** : `DeviceGlow_critical/excellent/fair/good/requiresAttention` sont des PNG radiaux appliqués derrière l'image de l'appareil.
- **Glow masks** : `GlowMask_iMac`, `GlowMask_macBook` masquent le halo à la silhouette de l'appareil réel détecté.
- **WebView** : `ClearWKWebView` est utilisée pour le mode conversation (chat IA/connaissance).

### 10.7 Remarque portage
L'Assistant CMM 5 est le module le plus « identité CleanMyMac » — rendu 3D du
Mac, gemme animée, halo coloré. Côté Windows, une transposition fidèle nécessite :
- un rendu de silhouette ordinateur portable/desktop équivalent ;
- un halo coloré par état (5 couleurs à extraire depuis `BackgroundGlowColor_*` dans `fw-AssistantModule/`) ;
- une animation gemme (à reverse via les frames des HEIF/PNG ou à inventer en équivalent).

---

## 11. Synthèse comparée CMM X 4.15.15 ↔ CMM 5.6.1

Le shell de l'app Tauri actuelle (`src/`) utilise **15 modules de CMM X** (voir
`ui-specs-complet.md` §3 et §4 du `rapport-fidelite.md`). CMM 5 **a fusionné** ces
15 modules en 10 :

| CMM X (15 modules) | CMM 5 (10 modules) |
|---|---|
| SystemJunk | → `Junk Cleanup` |
| MailAttachments | → `Junk Cleanup` |
| PhotoJunk | **supprimé** (couverture par My Clutter → Similar Images) |
| TrashBins | → `Junk Cleanup` |
| LAOF (Large & Old) | → `My Clutter` |
| Malware | → `Protection` |
| Privacy | → `Protection` |
| Maintenance | → `Performance` |
| Optimization | → `Performance` |
| Uninstaller | → `Applications` |
| Updater | → `Applications` |
| Extensions | **supprimé** (géré dans Toolbox) |
| FileManager | → `Space Lens` (visualisation) + `My Clutter` (tri) |
| Shredder | → `My Tools` (sous-outil) |
| SmartScan | → `Smart Care` (plus large, agrège d'autres modules) |

**Nouveautés CMM 5 absentes de CMM X** : `Assistant` (dashboard + gemme),
`Cloud Cleanup`, `My Tools` (toolbox unifiée), `Space Lens` (visualisation renforcée).

---

## 12. Shaders Metal (nouveauté Vague 1)

Voir le document dédié `shaders-cmm5.md`. En synthèse : **5 fonctions Metal
identifiées** dans `default.metallib` du bundle `CMM5UbiquitousButton` —
`radial_direction_blur`, `radial_spin_blur`, `compute_mask`, `vertex_main`,
`fragment_main`. L'ancienne note « aucun shader Metal » de `timing-analysis.md`
est **à corriger**. Le framework `UbiquitousButtonUI` utilise ces shaders pour le
flou radial et la rotation lumineuse du gros bouton CTA (celui qui apparaît sur
Smart Care / Junk Cleanup / Protection / Performance / Applications / My Clutter
/ Space Lens / Cloud Cleanup). `RiveRuntime.framework` (72 references Metal)
charge les animations `.riv` (ici : `TipsServiceUI/Resources/main.riv`,
seul .riv embarqué).

---

## 13. Reliquats non mesurables

- **Dimensions fenêtre et sidebar CMM 5** : non récupérables en analyse statique
  (SwiftUI, pas de NIB). À mesurer sur capture macOS réelle.
- **Taille de police en points** : non récupérable.
- **Durée exacte des HEIF Intro animées** : les fichiers HEIF semblent statiques
  à la lecture ; l'animation apparente provient d'un parallax SwiftUI appliqué
  côté runtime. À vérifier avec `heif-info --dump` sur macOS.
- **Spectre audio des sons** `Click-mouse-down.wav` / `Click-mouse-up.wav`
  (`UbiquitousButtonUI/Resources/`) : à inclure côté Windows pour le feedback
  haptique/sonore du bouton.
- **Animation de la gemme** (`GemController`) : procedural, timings non trouvables
  statiquement — à reverse sur runtime macOS.
