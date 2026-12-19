// Applications — module modèle §5 (fusion Uninstaller + Updater + Leftovers).
// Vague 3 fidélité modèle.
//
// Point d'entrée : `ApplicationsView` monte intro / scanning / results / unavailable pilotés
// par un contrôleur pur (`createApplicationsController`). Un pilote (`ScanDriver`) peut être
// injecté par props ; sans pilote la vue reste en mode preview et le CTA est désactivé.

export { ApplicationsView } from "./ApplicationsView";
export type { ApplicationsViewProps } from "./ApplicationsView";
export { createApplicationsController } from "./controller";
export type {
  ApplicationsController,
  ApplicationsState,
  DriverOutcome,
  ScanDriver,
} from "./controller";
