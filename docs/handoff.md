# Passation — session du 2026-12-15

## 1. Identité de la livraison

| | |
|---|---|
| Nom de travail | **CleanPeak** (aucune vérification juridique du nom) |
| Dépôt | `CodeD-Roger/projet-nettoyeur` — **privé** — https://github.com/CodeD-Roger/projet-nettoyeur |
| Branche / commit | `main`, tag `v0.1.0-alpha.1` sur `01c7b23` |
| Installateur | `Ardoise_0.1.0-alpha.1_x64-setup.exe` (nom d’avant le renommage en CleanPeak) (2,3 Mo, NSIS, installation par utilisateur, sans droits admin) + `SHA256SUMS.txt` |
| SHA-256 | `7001a56662866b41d78b85395eb2ddd9a3dab7365db108d10642021370d9c16d` |
| Prerelease | https://github.com/CodeD-Roger/projet-nettoyeur/releases/tag/v0.1.0-alpha.1 (prerelease, dépôt privé) |
| Signature | **aucune** : SmartScreen avertira à l'installation |

## 2. État par module

Légende : **T** = fonctionnel et testé (tests automatisés, dont tests natifs sur runner Windows) ;
**I** = implémenté, compilé pour Windows, non testé en conditions réelles ; **P** = partiel ; **N** = non implémenté.

| Module | État | Preuves | Limites |
|---|---|---|---|
| Moteur d'analyse | **T** | 26 tests d'intégration (`crates/core/tests/engine.rs`) exécutés sous Linux **et** Windows en CI : âge, exclusions, liens/jonctions, liens physiques, accès refusé, annulation, racines détournées, `%TEMP%` atypique | Parcours par chemins (un dossier remplacé par une jonction **pendant** l'analyse peut être lu ; la mutation, elle, revérifie) |
| Nettoyage (quarantaine) | **T** (moteur) / **I** (dans l'app) | Plan à usage unique, identifiants falsifiés, plan expiré, fichier modifié/recréé, fichier verrouillé (test Windows), disparu, 2ᵉ instance | Aucun octet libéré tant que la purge n'existe pas (dit à l'écran) ; création des dossiers parents à la restauration par chemin (voir risques) |
| Récupération | **T** (moteur) / **I** (app) | Restauration sans écrasement, reprise après arrêt pendant nettoyage **et** pendant restauration, manifeste falsifié refusé et signalé | Pas de purge ; listes paginées par 300/500 |
| Historique | **T** | Entrées analyse/nettoyage/restauration/reprise, lignes corrompues comptées | — |
| Stockage | **T** (moteur) / **I** (app) | Agrégation, plus gros fichiers, liens ignorés | Pas de treemap (P1) ; tailles logiques ; liens physiques comptés plusieurs fois |
| Surveillance | **I** | Compile pour Windows ; CPU `None` au 1ᵉʳ échantillon | Mesure sysinfo jamais vérifiée sur un poste réel |
| Applications | **I** | Filtrage/conversion testés sur données neutres (Linux) | Lecture réelle du registre seulement exécutée en CI (pas d'assertion sur le contenu) |
| Démarrage | **I** | Décodage `StartupApproved` testé | Idem ; lecture seule, pas de désactivation (P1) |
| Sécurité | **I** | Parsing JSON PowerShell testé (objets/tableaux, booléens/entiers) | `productState` non documenté par Microsoft : convention communautaire, valeurs inconnues → « inconnu » |
| Interface | **I** | 11 tests Vitest (i18n FR/EN identiques, sélection par défaut, refus des mutations en démo, résumé sécurité) ; captures navigateur de l'accueil en mode démo | Pas de test de parcours Playwright ; pas de capture de l'app native |

## 3. Commandes

```sh
# Windows (Node 22, Rust stable, outils MSVC, WebView2)
npm ci
npm run tauri dev                  # application
npx tauri build --bundles nsis     # installateur
# Tests (Windows, Linux, macOS)
npm run typecheck && npm test
cargo test -p cleanpeak-core -p cleanpeak-platform
cargo clippy -p cleanpeak-core -p cleanpeak-platform --tests -- -D warnings
# Interface seule, mode démo (navigateur) : npm run dev  → http://127.0.0.1:5173
```

Linux/macOS : l'application compile (Tauri) mais le nettoyage, les inventaires et la sécurité y sont
**désactivés et signalés comme tels** ; seule la surveillance et le stockage y fonctionnent.

## 4. Résultats (run CI du tag `49551936430`, tout vert)

| Vérification | Résultat |
|---|---|
| Linux : `cargo fmt --check`, clippy `-D warnings`, typecheck TS | OK |
| Linux : `cargo test` | core 11 + 26 intégration, platform 26 → **63 réussis** |
| Linux : Vitest | **11 réussis** ; build Vite OK |
| Windows natif : `cargo test` | core 10 + 23 intégration (dont fichier verrouillé, jonction, racine détournée, 2ᵉ instance, manifeste falsifié, reprises), platform 20 → **53 réussis** |
| Windows : clippy application complète | OK |
| Windows : `tauri build --bundles nsis` | OK, 2,3 Mo |
| Test de fumée | installation silencieuse code 0 dans `%LOCALAPPDATA%\CleanPeak`, application vivante après 12 s, arrêtée |
| Prerelease | créée, 2 fichiers, empreinte ci-dessus |

Historique honnête : deux runs rouges en cours de route et corrigés : formatage, test XDG sous
Windows, inode réutilisé sur ext4, et 7 tests Windows cassés par un renommage relatif à `RootDirectory`.
Aucune vérification manuelle sur un vrai poste Windows.

## 5. Agents et modèles

| Agent | Modèle réellement utilisé | Rôle | Résultat |
|---|---|---|---|
| Claude principal | Opus 5.5 | Orchestration, moteur, IPC, interface, CI, intégration, corrections | — |
| Agent Claude « plateforme » (worktree isolé) | Opus 5.5 | `crates/platform` | 26 tests ; ~1 h 35 au lieu des ~35 min visées |
| Codex mission 1 | `gpt-6.3-astra` (vérifié dans `~/.codex/models_cache.json` et l'en-tête de session) | Benchmark, recherche web active | `docs/benchmark.md` |
| Codex mission 2 | `gpt-6.3-astra`, effort high, lecture seule | Revue indépendante | Verdict « ne pas livrer » : 4 critiques, 5 élevés |
| Codex mission 3 | idem | Vérification des corrections | 5 corrigés, 7 partiels, 1 test Windows cassé détecté |

Jamais plus de 3 agents actifs (orchestrateur + agent plateforme + Codex au plus).

### Constats Codex et suites

| Constat | Suite |
|---|---|
| C1 jonction intermédiaire dans une racine | Corrigé : chaque composant sous `%LOCALAPPDATA%` doit être un dossier ordinaire, racine canonique = sous-dossier attendu, erreurs ≠ absence → refus. Test ajouté. |
| C2 restauration hors racine | Corrigé : dossier de destination ouvert sans suivre de lien, vérifié sous la racine et **tenu sans partage de suppression** pendant le renommage ; renommage vers son chemin réel puis **contrôle a posteriori** du chemin final du fichier (via son handle) avec annulation si écart. Le renommage relatif à `RootDirectory` a été essayé puis abandonné : refusé par le wrapper Win32 (7 tests Windows en échec en CI). **Résiduel** : création des dossiers parents manquants par chemin (une course peut créer un dossier vide ailleurs, jamais y laisser le fichier). |
| C3 manifeste falsifiable | Corrigé : version, identifiant = dossier, numérotation, chemins, racine recalculée depuis la règle intégrée. **Résiduel** : pas de signature du manifeste (un processus local qui l'écrit peut changer la destination *dans* une racine autorisée). |
| C4 temporaires écrasables | Corrigé (`create_new`, nom aléatoire, renommage atomique). |
| E5 `%TEMP%` trop large | Corrigé (`%LOCALAPPDATA%\Temp` exactement). |
| E6 reprise qui perd des éléments | Corrigé : absence confirmée ≠ erreur ≠ fichier différent ; état `unresolved` réessayé et affiché. |
| E7 bilan faussé par un échec de journal | Corrigé : lot arrêté, avertissement remonté, historique « partiel » ; idem pour la restauration. |
| E8 restauration interrompue | Corrigé : état `restoring` journalisé avant renommage, reprise par identité. Test ajouté. |
| E9 concurrence / instances | Corrigé : verrou interprocessus, analyse refusée pendant une opération, préférences non écrites sans verrou. |
| 11 horodatage à la seconde | Corrigé — **et trouvé indépendamment par la CI** : sur ext4 un fichier recréé réutilisait le même inode. |
| 13 mesures trompeuses | Corrigé (« candidats », analyse partielle signalée). |
| 14 coût du manifeste | **Partiel** : sauvegarde tous les 200 éléments (constante ÷200, reste quadratique). Journal incrémental en P1. |
| 15 listes tronquées | Corrigé (pagination). |
| Unix `renameat` | `RENAME_NOREPLACE` sous Linux (code de test uniquement). |
| Contrat IPC | `CONTRACT_VERSION` passé à 2. |

## 6. Décisions, écarts, limites

- **Durée** : la session a dépassé les ~2 h visées (≈ 2 h 30) pour corriger les constats critiques
  de la revue plutôt que de livrer une version jugée non sûre.
- **Périmètre de nettoyage** : ADR 0001 — désaccord assumé avec le benchmark Codex sur `%TEMP%`,
  les caches de shaders et les rapports WER (gardés, avec âge minimum, accès exclusif, risque
  « moyen » non présélectionné pour les dumps et rapports).
- **Quarantaine plutôt que corbeille** : contrôlable, testable, restaurable ; mais **ne libère pas
  d'espace** en alpha. La purge (avec confirmation) est la première tâche P1.
- **Données** dans `%LOCALAPPDATA%\CleanPeakData`, distinct du dossier d'installation NSIS
  (`%LOCALAPPDATA%\CleanPeak`) pour qu'une désinstallation n'emporte jamais la quarantaine.
- **Pas de build Tauri local** : la machine de dev est un serveur Linux sans webkit2gtk (pas
  d'installation système). Les crates sont vérifiées pour `x86_64-pc-windows-msvc` en local ;
  l'application et l'installateur sont construits uniquement sur le runner Windows.
- **Aucun test sur un vrai poste Windows** : à faire côté humain (voir ci-dessous).
- Actions humaines nécessaires : installer l'alpha sur un Windows 11 de test (pas le poste principal),
  vérifier les inventaires, l'état de sécurité, un nettoyage puis une restauration ; décider du nom
  ; valider la licence Apache-2.0 et la future publication ; certificat de signature de code.

## 7. Feuille de route (prochaine session)

1. **Validation réelle** sur VM Windows 11 : parcours complet, captures de l'app native.
2. **Sûreté** : création des dossiers parents relative aux handles ; journal de quarantaine
   incrémental (append + consolidation) ; signature HMAC locale des manifestes ; énumération du
   parcours par handles ; purge de la quarantaine (confirmation, octets réellement libérés mesurés).
3. **Fonctions P1** : doublons (taille → hash partiel → hash complet → comparaison octet à octet),
   treemap du stockage, caches navigateurs (navigateur fermé obligatoire), mises à jour winget en
   lecture seule, désactivation réversible du démarrage, tests Playwright des parcours.
4. **Design premium** module par module : illustrations, micro-interactions, transitions de
   résultats, récapitulatif animé du nettoyage, mode compact ; audit d'accessibilité (contraste,
   lecteur d'écran, clavier).
5. **Portage** : adaptateurs macOS puis Linux réels (racines, corbeille, inventaires), matrice CI,
   `.dmg` / `.deb` / AppImage seulement quand les tests natifs passent ; signature et notarisation.
