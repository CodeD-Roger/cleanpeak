# CleanPeak (nom de travail)

Nettoyage, diagnostic et entretien d'ordinateur. Gratuit, open source (Apache-2.0),
sans compte, sans télémétrie. L'application se connecte à
Internet pour vérifier ses mises à jour et, à la demande, pour mettre à jour des applications (winget),
télécharger ClamAV ou une IA locale, et parler au fournisseur d'IA choisi dans l'Assistant.
Windows 11 d'abord ; macOS et Linux ensuite.

> **Alpha.** Par défaut, le nettoyage déplace les fichiers dans une quarantaine, d'où ils peuvent être
> restaurés ; l'espace n'est libéré qu'une fois la quarantaine vidée. La Corbeille et la suppression
> définitive se choisissent dans les Réglages.
> Le binaire n'est pas signé : Windows SmartScreen peut afficher un avertissement.

## Ce que fait la v0.1.0-alpha.1

| Module | État |
|---|---|
| Analyse globale (accueil) | Analyse en lecture seule, progression réelle, annulation, résultats par catégorie |
| Nettoyage | 7 règles déclaratives sous `%LOCALAPPDATA%` ; revue, sélection, confirmation ; déplacement vérifié en quarantaine (Windows uniquement) |
| Stockage | Arborescence agrégée, 200 plus gros fichiers, filtre, « afficher dans l'explorateur » ; lecture seule |
| Surveillance | CPU, mémoire, disques, batterie ; « non disponible » plutôt qu'un faux zéro |
| Applications | Inventaire du registre Uninstall (HKLM 64/32, HKCU) ; désinstallation via Paramètres Windows |
| Démarrage | Inventaire Run + dossiers Démarrage + état StartupApproved ; lecture seule |
| Sécurité | Centre de sécurité, Defender, pare-feu, en lecture seule (PowerShell à commandes fixes) |
| Récupération | Quarantaine transactionnelle, restauration sans écrasement, reprise après interruption, historique |

Le détail, les preuves et les limites sont dans [`docs/handoff.md`](docs/handoff.md).

## Développer

Prérequis : Node 22, Rust stable ; sous Windows, les outils de compilation MSVC et WebView2
(présent sur Windows 11). Voir les [prérequis Tauri](https://v2.tauri.app/start/prerequisites/).

```sh
npm ci
npm run tauri dev          # application de bureau (Windows / Linux avec webkit2gtk)
npm run dev                # interface seule dans un navigateur : mode démo, données fictives
npm test && npm run typecheck
cargo test -p cleanpeak-core -p cleanpeak-platform
npx tauri build --bundles nsis   # installateur Windows
```

## Architecture

- `crates/core` — moteur sans interface : règles, analyse, plan à usage unique, quarantaine, historique, stockage.
- `crates/platform` — adaptateurs système (Windows implémenté ; autres systèmes : « non pris en charge » explicite).
- `src-tauri` — IPC à permissions minimales. Aucune commande n'accepte de chemin venant de l'interface.
- `src` — interface React/TypeScript, i18n FR/EN, thèmes clair et sombre.

Voir `docs/adr/` pour les décisions et `SECURITY.md` pour le modèle de sûreté.
