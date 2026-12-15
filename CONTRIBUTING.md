# Contribuer

- Un changement de moteur s'accompagne de tests (`crates/core/tests/`) dans des dossiers temporaires,
  jamais sur des données réelles.
- Une règle de nettoyage nouvelle : racine précise sous un dossier connu, âge minimum, risque
  justifié, libellés FR et EN, et une entrée dans un ADR.
- Avant d'envoyer : `npm run typecheck && npm test && cargo fmt --all --check &&
  cargo clippy -p ardoise-core -p ardoise-platform --tests -- -D warnings && cargo test -p ardoise-core -p ardoise-platform`.
- Les textes de l'interface passent par `src/i18n/fr.ts` et `src/i18n/en.ts` (mêmes clés, testé).
