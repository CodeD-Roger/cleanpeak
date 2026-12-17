// Protection — module CMM 5 §3 (fusion MalwareRemoval + Privacy). Vague 3 fidélité CMM 5.
//
// Point d'entrée : `ProtectionView` monte intro / scanning / results / unavailable pilotés
// par un contrôleur pur (`createProtectionController`). Un pilote (`ScanDriver`) peut être
// injecté par props ; sans pilote la vue reste en mode preview et le CTA est désactivé.

export { ProtectionView } from "./ProtectionView";
export type { ProtectionViewProps } from "./ProtectionView";
export { createProtectionController } from "./controller";
export type {
  ProtectionController,
  ProtectionState,
  DriverOutcome,
  ScanDriver,
} from "./controller";
