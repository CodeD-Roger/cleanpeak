# ADR 0001 — Périmètre de nettoyage de l'alpha

Date : 2026-12-15. Statut : accepté (révisable après tests sur Windows réel).

## Contexte

Le mandat demande de commencer par « les fichiers temporaires anciens de l'utilisateur et quelques
caches applicatifs spécifiquement vérifiés et reconstructibles ». Le benchmark Codex
(`docs/benchmark.md`) recommande au contraire d'exclure `%TEMP%` générique, les dumps et les caches
DirectX en alpha, et de déléguer ces derniers aux outils natifs.

## Décision

Sept règles, toutes sous `%LOCALAPPDATA%` (y compris `%TEMP%`, refusé s'il pointe ailleurs) :

| Règle | Risque | Âge min. | Présélection |
|---|---|---|---|
| `user_temp` (`%TEMP%`, profondeur ≤ 6) | faible | 7 j | oui |
| `d3d_shader_cache`, `nvidia_shader_cache`, `nvidia_gl_cache`, `amd_shader_cache` | faible | 14 j | oui |
| `user_crash_dumps` (`*.dmp` uniquement) | moyen | 14 j | **non** |
| `wer_report_archive` | moyen | 30 j | **non** |

Pourquoi garder `%TEMP%` : l'Assistant de stockage de Windows supprime lui-même « les fichiers
temporaires que les applications n'utilisent pas ». Le risque d'une installation en cours est
couvert par l'âge minimum (7 jours) et par l'ouverture en **accès exclusif** au moment du
déplacement : un fichier ouvert par un autre processus est ignoré (`locked`).

Pourquoi garder les caches de shaders et les rapports d'erreurs : le Nettoyage de disque de
Windows les propose nativement ; ils sont reconstruits (shaders) ou purement diagnostiques (WER).

Pourquoi c'est acceptable en alpha : rien n'est supprimé. Tout part en quarantaine restaurable.

Écartés en alpha (suivant Codex) : caches navigateurs (P1, navigateur fermé obligatoire),
miniatures, `Prefetch`, `SoftwareDistribution`, tout `%APPDATA%`, `Packages\*`, OneDrive.
