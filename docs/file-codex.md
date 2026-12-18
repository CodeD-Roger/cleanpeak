# File d'attente des revues Codex

Un lot = une mission de revue ciblée (lecture seule). À cocher une fois la revue reçue ET analysée.

- [ ] Lot 1 — modules rebranchés et écrans de résultats : `src/modules/live/`, `src/modules/{Apps,Startup,Security,Storage}.tsx`
- [ ] Lot 2 — test de bout en bout : `tests/e2e/run.mjs`, `.github/workflows/ci.yml`
- [ ] Lot 3 — sécurité de la suppression (E12, E13, E16, E17, E20) : `crates/core/src/{safefs,journal,engine,quarantine}.rs`, `src-tauri/src/update.rs`
- [ ] Lot 4 — démarrage activable et caches de navigateurs : `crates/platform/src/{startup,system}.rs`, `crates/core/src/{rules,scan,engine}.rs`, `src/modules/Startup.tsx`
- [ ] Lot 5 — désinstallateur étape 1 : `crates/platform/src/uninstall.rs`, `src/modules/Apps.tsx`
- [ ] Lot 6 — analyse Microsoft Defender : `crates/platform/src/defender.rs`, `src/modules/Security.tsx`
- [ ] Lot 7 — doublons et Corbeille pour fichiers personnels : `crates/core/src/personal.rs`, `Engine::recycle_personal`, `personal_trash` (src-tauri), `src/modules/Duplicates.tsx`, `src/modules/live/trash.tsx`
- [ ] Lot 8 — restes d'applications : `crates/core/src/leftovers.rs`, `Engine::{find_leftovers,clean_leftovers,execute}`, `app_uninstall` / `leftovers_clean` (src-tauri), `src/modules/Leftovers.tsx`
- [ ] Lot 9 — Entretien intelligent sur 5 modules : `src/smart-care/extras.ts`, `SmartCareView.tsx`
- [ ] Lot 10 — Corbeille et journaux dans Nettoyage : `crates/platform/src/recycle.rs`, `recycle_bin_*` (`src-tauri/src/lib.rs`), `src/modules/cleanup-cmm5/RecycleBin.tsx`, règles `*_logs`
- [ ] Lot 11 — Raccourcis et registre des restes : `crates/core/src/leftovers.rs` (`find_shortcuts`, `find_keys`), `crates/platform/src/registry.rs`, `shortcuts.rs`, `leftovers_clean`

- Animations vidéo + Protection Moonlock (18/12) : relu par Codex, corrigé. À relire ensuite : scénarios ClamAV de
  `tests/e2e/run.mjs` après leur premier passage en CI, focus clavier de `src/cmm5/Swap.tsx`.
