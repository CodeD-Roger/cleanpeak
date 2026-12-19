// Smart Care — hero modèle (équivalent Smart Scan côté modèle). Vague 2 fidélité modèle.
//
// Point d'entrée : `SmartCareView` monte les trois vues (intro / scanning / results) pilotées
// par un contrôleur pur (`createCareController`) câblé sur `startScan` du store de l'app.

export { SmartCareView } from "./SmartCareView";
export type { SmartCareViewProps } from "./SmartCareView";
export { createCareController } from "./controller";
export type { CareController, CareState, DriverOutcome, ScanDriver } from "./controller";
export { paintHero, sizeCanvas, HERO_DIAMETER } from "./hero";
export type { HeroPaint } from "./hero";
