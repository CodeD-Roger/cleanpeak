# projet-nettoyeur (nom provisoire)

> Nom temporaire : CodeD-Roger choisira le nom définitif plus tard (dossier + dépôt GitHub à renommer).

## Le projet

Alternative open source, gratuite et multiplateforme à CleanMyMac (MacPaw a arrêté CleanMyPC le
2025-04-22). Pas un énième nettoyeur de fichiers temporaires : rendre des opérations système
complexes accessibles et rassurantes, avec une identité visuelle propre (aucune reprise du
nom, des visuels ou du code de CleanMyMac).

## Décisions posées (2026-12-15)

- **Windows d'abord** (.exe / .msi), macOS (.dmg) et Linux (.deb / AppImage) en phase 2.
- Stack envisagée : **Tauri 2 + Rust** (moteur) + **React / TypeScript / Vite** (interface),
  build via GitHub Actions. Pas d'Electron (une app d'optimisation ne doit pas être gourmande).
- Dépôt **privé** au départ. Licence **Apache 2.0 proposée**, pas encore actée.
- Aucune télémétrie, aucune dépendance à une IA dans le logiciel final.
- **Aucune suppression irréversible en alpha** : tout nettoyage passe par une quarantaine restaurable.

## Modules visés

P0 : Smart Scan, Nettoyage, Stockage, Monitoring (CPU/RAM/disque/batterie), Applications,
Démarrage, Sécurité (état Defender / pare-feu), Récupération (historique, quarantaine).
P1 : Doublons, Confidentialité, Maintenance, Mises à jour logicielles, Space Explorer.
P2 : System Tray, animations premium, moteurs natifs macOS / Linux.

## État

- 2026-12-15 : dépôt créé, vide. Un « prompt maître » de spécifications existe côté CodeD-Roger
  mais n'est pas encore dans le dépôt.
