# Consignes pour les agents (Codex, Claude…)

Lire `CLAUDE.md` (état, décisions) et `SECURITY.md` (invariants) avant toute modification.
- Ne jamais lancer de nettoyage réel sur la machine hôte : tests en dossiers temporaires uniquement.
- Ne jamais ajouter de commande IPC qui accepte un chemin de fichier venant de l'interface.
- Toute nouvelle commande Tauri : la déclarer dans `src-tauri/build.rs` et l'autoriser dans
  `src-tauri/capabilities/default.json`.
- Pas de dépendance sous licence incompatible avec Apache-2.0.
