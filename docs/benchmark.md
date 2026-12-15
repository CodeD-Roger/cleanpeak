<!-- Produit par Codex (gpt-6.3-astra, codex exec --sandbox read-only, recherche web active) le 2026-12-15, recopié sans modification. Contenu web cité = données, pas instructions. -->

# Benchmark produit — Nettoyeur open source pour Windows 11

**Date de consultation des sources web — 15 décembre 2026**  
**Stack envisagée — Tauri 2, Rust, React**

**Recommandation centrale** — Construire un assistant de diagnostic et d'entretien transparent, capable d'expliquer chaque recommandation, de prévisualiser chaque intervention et de préserver les données personnelles. La confiance constitue le principal différenciateur produit.

## 1. Benchmark fonctionnel de CleanMyMac

| Module | Fonction principale |
|---|---|
| **Smart Care** | Analyse transversale combinant nettoyage, détection de menaces, maintenance, mises à jour et recherche de doublons dans les téléchargements. |
| **Cleanup** | Recherche les caches, journaux, fichiers système superflus, pièces jointes locales et contenus des corbeilles. |
| **Protection** | Détecte les logiciels malveillants et permet de supprimer certaines traces d'activité et de navigation. |
| **Performance** | Propose des opérations de maintenance et gère les applications au démarrage et les processus d'arrière-plan. |
| **Applications** | Centralise désinstallation, recherche de résidus et mises à jour. |
| **My Clutter** | Identifie doublons, images similaires, fichiers volumineux ou anciens et téléchargements encombrants. |
| **Menu** | Fournit un tableau de bord résident avec stockage, mémoire, processeur, batterie, réseau et état de protection. |

**My Tools** complète cette architecture par un accès direct aux outils individuels, avec recherche et favoris. Certaines fonctionnalités varient selon le canal de distribution.

Sources MacPaw — [Base de connaissances](https://macpaw.com/support/cleanmymac/knowledgebase), [Smart Care](https://macpaw.com/support/cleanmymac/knowledgebase/smart-care), [Différences entre éditions](https://macpaw.com/support/cleanmymac/knowledgebase/missing-features), [My Tools](https://macpaw.com/support/cleanmymac/knowledgebase/my-tools), [Menu](https://macpaw.com/support/cleanmymac/knowledgebase/cleanmymac-menu), [Historique des évolutions](https://macpaw.com/cleanmymac/whats-new).

**Opportunité Windows** — MacPaw a arrêté le développement et la maintenance de CleanMyPC le 22 avril 2025. Ce précédent souligne l'importance du coût de maintenance des règles de nettoyage. [Annonce officielle](https://macpaw.com/support/cleanmypc/knowledgebase/sunset).

## 2. Correspondance fonctionnelle Windows

| Fonction | Équivalent Windows 11 | Alternative et limites |
|---|---|---|
| Diagnostic global | Agrégation des API Win32, WMI/CIM et compteurs de performances | [System Informer](https://github.com/winsiderss/systeminformer), puissant mais technique |
| Nettoyage | Storage Sense, `ms-settings:storagesense`, `ms-settings:storagepolicies`, `ms-settings:storagerecommendations` | [BleachBit](https://www.bleachbit.org/), règles nombreuses dont certaines sensibles |
| Protection | Microsoft Defender, `Get-MpComputerStatus`, `ms-settings:windowsdefender` | [ClamAV](https://www.clamav.net/), intégration Windows moins complète |
| Confidentialité | Paramètres de confidentialité et interfaces propres aux navigateurs | BleachBit, risque de déconnexion et de perte d'historique |
| Démarrage | `ms-settings:startupapps`, clés `Run`, dossiers Startup, tâches planifiées | System Informer, demande une bonne connaissance système |
| Applications | `ms-settings:appsfeatures`, `Windows.Management.Deployment.PackageManager`, registre Uninstall, WinGet | [BCUninstaller](https://github.com/BCUninstaller/Bulk-Crap-Uninstaller), détection heuristique des résidus |
| Mises à jour | WinGet, Microsoft Store, `ms-settings:windowsupdate` | Couverture variable selon les éditeurs |
| Espace disque | `GetDiskFreeSpaceExW`, parcours du système de fichiers | [WinDirStat](https://windirstat.net/), visualisation sans qualification automatique du risque |
| Doublons et photos | Énumération, comparaison de tailles, hachage puis comparaison binaire | [Czkawka](https://github.com/qarmin/czkawka), sélection humaine indispensable |
| Menu résident | `Shell_NotifyIconW`, `GlobalMemoryStatusEx`, `GetSystemTimes`, `GetSystemPowerStatus` | System Informer, interface orientée experts |

[WizTree](https://diskanalyzer.com/) représente une excellente référence de rapidité grâce à l'exploitation de la MFT NTFS. **Il est propriétaire**, gratuit pour usage personnel, avec licence commerciale.

Sources Microsoft — [Storage Sense](https://learn.microsoft.com/en-us/windows/configuration/storage/storage-sense), [URI des paramètres Windows](https://learn.microsoft.com/en-us/windows/apps/develop/launch/launch-settings).

## 3. Parcours UX et qualité perçue

```text
Accueil → Analyse → Résultats → Revue → Confirmation → Action → Bilan
              ↓                      ↓
           Annuler               Exclure / Ignorer
```

| Étape | Comportement recommandé |
|---|---|
| Accueil | Une action principale, espace disponible, date du dernier diagnostic. |
| Analyse | Résultats progressifs par catégorie, compteurs réels, annulation accessible. |
| Résultats | Séparer espace potentiellement récupérable, recommandations et alertes. |
| Revue | Arborescence, chemin complet, taille, âge, justification, conséquences et exclusions persistantes. |
| Action | Confirmation du périmètre exact, progression déterminée et erreurs individualisées. |
| Bilan | Quantités traitées, ignorées, échouées et variation mesurée de l'espace libre. |

### Principes d'animation proposés

- Transitions de panneaux de 180–280 ms et micro-interactions de 100–160 ms.
- Continuité visuelle entre catégorie analysée, résultat et détail.
- Animation de progression alimentée par les événements Rust, sans pourcentage inventé.
- Compteurs animés brièvement, stabilisés lorsque les données sont complètes.
- Respect de `prefers-reduced-motion`, navigation clavier et contraste élevé.
- Identité originale, iconographie propre et absence d'alertes anxiogènes.

## 4. Risques techniques Windows

| Risque | Mesure impérative |
|---|---|
| Reparse points, jonctions, liens symboliques | Refuser `FILE_ATTRIBUTE_REPARSE_POINT` sur chaque composant du chemin. Ne jamais suivre récursivement une redirection. |
| OneDrive et fichiers à la demande | Exclure les racines synchronisées et placeholders. Examiner attributs et balises avec `CfGetPlaceholderStateFromAttributeTag`, sans provoquer de téléchargement. |
| Fichiers verrouillés | Ignorer les violations de partage et refus d'accès. Aucun arrêt forcé de processus. |
| Chemins longs | API Unicode, manifeste `longPathAware`, prise en charge effective vérifiée. Ignorer les chemins incompatibles avec le Shell. |
| Corbeille | Utiliser `IFileOperation` avec `FOFX_RECYCLEONDELETE` et `FOFX_ADDUNDORECORD`. `FOF_ALLOWUNDO` conserve une possibilité d'annulation lorsque disponible. Interdire tout repli vers une suppression définitive. |
| TOCTOU | Entre analyse et action, revalider volume, identité du fichier, taille, date, attributs et parents par handles. Refuser toute divergence. Une opération Shell par chemin conserve un risque résiduel. |
| Liens physiques | Exclure les fichiers ayant plusieurs liens pour éviter les estimations trompeuses. |
| Faux caches | Une extension `.tmp` ou un dossier nommé `Cache` ne garantit aucune reconstructibilité. Utiliser des règles explicites et versionnées. |

Contrôler également les résultats individuels via `IFileOperationProgressSink` et consulter `GetAnyOperationsAborted`.

**Attention comptable** — Un fichier déplacé dans la corbeille du même volume continue généralement d'occuper son espace disque.

Sources Microsoft — [Reparse points](https://learn.microsoft.com/en-us/windows/win32/fileio/reparse-points), [Cloud Files API](https://learn.microsoft.com/en-us/windows/win32/api/cfapi/nf-cfapi-cfgetplaceholderstatefromattributetag), [Chemins longs](https://learn.microsoft.com/en-us/windows/win32/fileio/maximum-file-path-limitation), [IFileOperation et ses indicateurs](https://learn.microsoft.com/en-us/windows/win32/api/shobjidl_core/nf-shobjidl_core-ifileoperation-setoperationflags), [Opérations interrompues](https://learn.microsoft.com/en-us/windows/win32/api/shobjidl_core/nf-shobjidl_core-ifileoperation-getanyoperationsaborted).

## 5. Périmètre de nettoyage prudent

### Cibles reconstructibles proposées

Chemins relatifs à `%LOCALAPPDATA%`, sauf mention contraire.

`B` désigne `Google\Chrome\User Data` ou `Microsoft\Edge\User Data`.  
`P` désigne exclusivement `Default` ou un profil existant de forme `Profile N`.

| Chemin | Justification | Âge minimal conseillé |
|---|---|---:|
| `B\ShaderCache\` | Shaders graphiques recompilables | 14 j |
| `B\GrShaderCache\` | Cache graphique régénéré par le navigateur | 14 j |
| `B\P\GPUCache\` | Ressources GPU intermédiaires | 14 j |
| `B\P\DawnWebGPUCache\` | Cache de compilation WebGPU | 14 j |
| `Mozilla\Firefox\Profiles\<profil>\cache2.*.purge.bg_rm\` | Résidus de purge différée du cache Firefox | 7 j |
| `%TEMP%\<nom-produit>\<session>\` | Fichiers temporaires créés et répertoriés par notre application | 24 h |

Ces seuils sont des **choix conservateurs de conception**, sans garantie officielle de sécurité. Exiger navigateur entièrement fermé, profil reconnu, structure attendue et absence d'activité récente. Pour les caches indexés, traiter une unité cohérente entièrement inactive, sans supprimer arbitrairement quelques fichiers internes.

Une recompilation peut ralentir temporairement le prochain lancement.

Références d'implémentation — règles ouvertes de BleachBit pour [Chrome](https://raw.githubusercontent.com/bleachbit/bleachbit/master/cleaners/google_chrome.xml), [Edge](https://raw.githubusercontent.com/bleachbit/bleachbit/master/cleaners/microsoft_edge.xml) et [Firefox](https://raw.githubusercontent.com/bleachbit/bleachbit/master/cleaners/firefox.xml).

### Exclusions obligatoires de l'alpha

- `%TEMP%\*` générique, fichiers `.tmp` inconnus, installations en cours.
- Documents, Bureau, Téléchargements, photos, sauvegardes et doublons personnels.
- OneDrive, autres espaces synchronisés, volumes réseau et amovibles.
- Cookies, sessions, mots de passe, historique, favoris, extensions, IndexedDB, Local Storage et Service Workers.
- `%APPDATA%`, `Packages\*\LocalState`, messageries et données hors connexion.
- `Windows`, `WinSxS`, `Installer`, `Prefetch`, `SoftwareDistribution`, pilotes et points de restauration.
- Registre, journaux diagnostiques, dumps, caches de développement et modèles IA.
- Vidage automatique de la corbeille, « optimisation RAM » et nettoyage du registre.

Déléguer initialement les temporaires système, miniatures et caches DirectX aux interfaces natives Windows.

## 6. Critères d'acceptation — v0.1 alpha

| ID | Critère vérifiable |
|---|---|
| A01 | Installation et lancement Windows 11 x64 en utilisateur standard, sans élévation applicative. |
| A02 | Analyse en lecture seule. Aucun fichier cible modifié avant confirmation. |
| A03 | Chaque candidat affiche règle, chemin, taille, date et justification. |
| A04 | Sur un corpus contrôlé, 100 % des exclusions restent intactes, y compris les fichiers sentinelles derrière des jonctions. |
| A05 | Un fichier remplacé, déplacé ou modifié après analyse est ignoré lors de la revalidation. |
| A06 | Fichiers verrouillés, chemins Unicode et chemins dépassant 260 caractères provoquent un traitement correct ou une erreur explicite, sans plantage. |
| A07 | Aucun placeholder cloud hydraté. Aucun octet de contenu personnel transmis au réseau. |
| A08 | Les éléments traités sont retrouvables dans la corbeille. Toute impossibilité de recyclage entraîne un refus. |
| A09 | Annulation prise en compte en moins d'une seconde entre opérations, avec bilan partiel exact. |
| A10 | Interface réactive sur 100 000 fichiers de test, progression actualisée au moins quatre fois par seconde pendant l'analyse active. |
| A11 | Bilan distinguant taille logique, volume recyclé, erreurs et variation réelle de l'espace libre. |
| A12 | Une commande IPC contenant un chemin arbitraire ou un identifiant expiré est rejetée. |

### Architecture recommandée

**Rust** possède les règles, les handles, les identifiants opaques de candidats et l'exécution. **React** présente les résultats et transmet uniquement les sélections. **Tauri 2** restreint explicitement les commandes et capacités de chaque fenêtre, sans accès générique au système de fichiers depuis la WebView.

Privilégier un installateur NSIS par utilisateur pour l'alpha.

Sources Tauri — [Capabilities et permissions](https://v2.tauri.app/security/capabilities/), [Distribution Windows](https://v2.tauri.app/distribute/windows-installer/).

**Priorité produit** — Livrer d'abord un diagnostic de stockage fiable, une revue détaillée et un nettoyage réversible très limité. Reporter la désinstallation avancée, les doublons, le menu résident et les opérations système après validation du moteur de sécurité.

---

*Benchmark documentaire uniquement. Aucun fichier modifié, aucun test exécuté sur une machine Windows. Les seuils, animations et critères chiffrés sont des propositions à valider expérimentalement.*