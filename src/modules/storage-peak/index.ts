// Storage / My Clutter — module modèle §6 (Organize).
// Vague 6 fidélité modèle.
//
// Point d'entrée : `StorageView` monte intro / scanning / results / unavailable pilotés
// par un contrôleur pur (`createStorageController`). Un pilote (`ScanDriver`) peut être
// injecté par props ; sans pilote la vue reste en mode preview et le CTA est désactivé.

export { StorageView } from "./StorageView";
export type { StorageViewProps } from "./StorageView";
export { createStorageController, CLUTTER_CATEGORIES } from "./controller";
export type {
  StorageController,
  StorageState,
  DriverOutcome,
  ScanDriver,
  ClutterCategoryId,
} from "./controller";
