# Audit des outils de rétro-ingénierie (Codex `gpt-6.3-astra`, 2026-12-15)

> Audit statique des dépôts, sans exécution. Décision : aucun outil installé ; la méthode de mesure vidéo est réimplémentée dans le dépôt privé de références.

Audit statique des README, manifestes, scripts et principaux fichiers d'implémentation. Aucune exécution. L'examen des dépendances transitives reste partiel.

## B.1 — morluto/rea

**[Révision c40ebb57](https://github.com/morluto/rea/tree/c40ebb5785fe28941905ac9d14d6b84482a15c78) · MIT · activité du 15 décembre 2026.**

REA est une plateforme CLI/MCP d'analyse et d'automatisation couvrant notamment les programmes natifs, applications Electron et sites web.

- **Installation** — `npx rea-agents setup` ou installateur Bash. Celui-ci consulte GitHub, installe globalement le paquet npm et lance éventuellement la configuration interactive.
- **Effets persistants** — sauvegarde et modification des configurations d'agents, installation de skills. Depuis les sources, `prepare` configure Husky et des hooks Git.
- **Dépendances** — nombreuses dépendances directes épinglées, dont Playwright Core, bibliothèques d'archives, analyseurs et composants natifs. L'installation recommandée peut résoudre une version plus récente.
- **Droits** — l'installation facultative de Hopper sous Linux prévoit téléchargement, vérification PGP, Xvfb et gestionnaire système via `pkexec`.
- **Risques élevés** — exécution de programmes, instrumentation, réseau, accès aux fichiers avec les droits de l'utilisateur. MCP HTTP facultatif sans authentification ni TLS. Les résultats peuvent contenir des informations confidentielles transmises au fournisseur du modèle. Le skill est une source d'instructions supplémentaire.

Sources : [README](https://github.com/morluto/rea) · [install.sh](https://github.com/morluto/rea/blob/main/install.sh) · [package.json](https://github.com/morluto/rea/blob/main/package.json) · [Installation Linux](https://github.com/morluto/rea/blob/main/src/application/LinuxHopper.ts) · [Sécurité](https://github.com/morluto/rea/blob/main/SECURITY.md) · [Hooks](https://github.com/morluto/rea/blob/main/scripts/prepare.mjs).

**Verdict** — Vidéos publiques : inutile. Future analyse autorisée : potentiellement utile pour Mach-O statique, mais surface de risque disproportionnée pour cette mission. **Ne pas installer actuellement.**

## B.2 — LaurieWired/GhidraMCP

**[Révision 1e980252](https://github.com/LaurieWired/GhidraMCP/tree/1e980252087b2479a21b9ca6d82d5829538651a7) · Apache-2.0 · version 2.0, octobre 2026.**

Extension Java et serveur Python exposant des fonctions de Ghidra à un agent MCP.

- **Installation** — Ghidra 12.1.4, Java 21, paquet Python via `uvx` ou `pip`, extension Java distribuée ou construite avec Gradle.
- **Linux sans GUI** — véritable mode headless via PyGhidra, explicitement documenté et testé en CI Ubuntu.
- **Dépendances** — `mcp>=1.30,<2`, `requests>=2.32,<3`, `pyghidra>=3.1`. Présence d'un `uv.lock`, mais les exemples d'installation Git ne figent pas la révision.
- **Réseau** — MCP stdio par défaut, HTTP facultatif. Le backend Java écoute en boucle locale, filtre Host et Origin. Aucune authentification applicative identifiée.
- **Risques** — modifications possibles du projet d'analyse, consommation mémoire, exécution du plugin et exposition des résultats au modèle. Aucune demande automatique de privilèges administrateur ni hook Git identifié. Les chaînes analysées peuvent contenir des instructions malveillantes.

Sources : [README](https://github.com/LaurieWired/GhidraMCP) · [Manifestes](https://github.com/LaurieWired/GhidraMCP/blob/main/pyproject.toml) · [Headless](https://github.com/LaurieWired/GhidraMCP/blob/main/src/ghidra_mcp/headless.py) · [Serveur Java](https://github.com/LaurieWired/GhidraMCP/blob/main/extension/src/main/java/com/lauriewired/ghidramcp/http/BackendHttpServer.java) · [CI](https://github.com/LaurieWired/GhidraMCP/blob/main/.github/workflows/build.yml).

**Verdict** — Vidéos : inutile. Future analyse statique autorisée : **le plus pertinent des trois pour ce serveur**. Ghidra dispose d'un [chargeur Mach-O](https://ghidra.re/ghidra_docs/api/ghidra/app/util/opinion/MachoLoader.html). L'observation dynamique d'une application macOS reste hors de portée du serveur Linux seul.

## B.3 — scriptscrypt/animation-reverse-engineering

**[Révision 062cf504](https://github.com/scriptscrypt/animation-reverse-engineering/tree/062cf5047b7c02c9c2e3c2cd7d85c70bdb410e49) · trois commits du 29 au 31 juillet 2026.**

Un skill Claude Code composé de guides Markdown et d'un script Bash.

- **Fonction réelle** — acquisition d'une vidéo, inspection des métadonnées, planches-contact, comparaison d'images, recommandations de reproduction avec Motion.
- **Commandes** — `cp`, `mkdir`, `curl`, `yt-dlp`, `ffprobe`, `ffmpeg`, `python3`, `tee`. Le skill suggère aussi l'installation des prérequis et des vérifications Playwright.
- **Réseau** — téléchargement lorsque la source est distante. Un fichier local peut être traité sans réseau.
- **Risques** — outils non épinglés, écrasement de fichiers, médias non fiables, arguments numériques insuffisamment validés, instructions du skill favorisant l'installation et le portage automatique. Aucun hook Git ou envoi automatique de résultats identifié dans le script.
- **Défauts techniques** — miniature forcée au carré, fréquence d'échantillonnage minimale inadaptée aux vidéos longues, formule temporelle erronée dans le message du script. Le guide indique correctement `temps = index / fps`.
- **Licence** — mention MIT dans le README, sans fichier LICENSE dédié retrouvé.

Sources : [README](https://github.com/scriptscrypt/animation-reverse-engineering) · [SKILL.md](https://github.com/scriptscrypt/animation-reverse-engineering/blob/main/SKILL.md) · [Script](https://github.com/scriptscrypt/animation-reverse-engineering/blob/main/scripts/dissect.sh) · [Méthode](https://github.com/scriptscrypt/animation-reverse-engineering/blob/main/references/dissection.md).

**Verdict** — Vidéos : méthodologie pertinente. Binaire : inutile. Je recommande de concevoir un protocole indépendant de mesure vidéo, sans installer ce skill globalement.

| Outil | Vidéos | Binaire autorisé | Risque | Décision |
|---|---|---|---|---|
| REA | Non | Possible | Élevé | Écarter |
| GhidraMCP | Non | Oui, statique | Élevé | Réserver |
| Animation RE | Oui | Non | Modéré | Retenir la méthode |
