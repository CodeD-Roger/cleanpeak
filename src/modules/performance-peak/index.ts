// Performance — module modèle §4 (fusion Optimization + Maintenance + LoginItems).
// Vague 3 fidélité modèle.
//
// Point d'entrée : `PerformanceView` monte intro / scanning / results / unavailable pilotés
// par un contrôleur pur (`createPerformanceController`). Un pilote (`ScanDriver`) peut être
// injecté par props ; sans pilote la vue reste en mode preview et le CTA principal est désactivé.

export { PerformanceView } from "./PerformanceView";
export type { PerformanceViewProps } from "./PerformanceView";
export { createPerformanceController, PERF_CATEGORIES } from "./controller";
export type {
  PerformanceController,
  PerformanceState,
  PerfCategoryId,
  DriverOutcome,
  ScanDriver,
} from "./controller";
