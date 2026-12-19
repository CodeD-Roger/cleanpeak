// Junk Cleanup modèle — Vague 3 fidélité modèle.
//
// Point d'entrée : `CleanupView` monte les 3 phases (intro / scanning / results) et deux
// phases supplémentaires (cleaning / done) spécifiques au nettoyage. Le contrôleur pur
// `createCleanupController` est câblé sur `startScan` / `clean` du store existant.
//
// Branchement attendu (fait par l'orchestrateur en fin de vague) : importer `CleanupView`
// dans `src/app/App.tsx` et remplacer l'ancienne route « cleanup » (qui montait
// `src/modules/Cleanup.tsx`, conservé comme code mort).

export { CleanupView } from "./CleanupView";
export type { CleanupViewProps } from "./CleanupView";
export {
  createCleanupController,
  type CleanupController,
  type CleanupPhase,
  type ScanDriverOutcome,
  type ScanDriver,
  type CleanDriver,
} from "./controller";
export {
  CLEANUP_CATEGORIES,
  CLEANUP_GROUPS,
  groupForRule,
  groupsByCategory,
  isGroupAvailable,
  type CleanupCategory,
  type CleanupCategoryId,
  type CleanupGroup,
} from "./groups";
export { labelFor, LABELS_FR, LABELS_EN } from "./labels";
