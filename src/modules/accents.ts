// Jetons d'accent par module — Phase 6, Tâche 7 (reproduction fidèle CleanMyMac X 4.15.15).
// Chaque route réelle de l'app est appariée à l'un des 15 modules de CMM X : la couleur
// `moduleGlowColor` (halo du menu, utilisée pour les boutons/accents dans la page) et l'icône
// PNG 512×512 extraite d'Assets.car (src/cmm/icons/). Les routes sans équivalent CMM X
// (surveillance de Windows, par exemple) tombent sur l'accent menthe par défaut de CleanPeak.
// Source : ui-specs.md §2.2 et §11, cmm/modules.tsx.

import { MODULE_ICONS } from "../cmm/icons";
import type { Route } from "../app/store";
import type { ModuleId } from "../modules-3d/modules";

/** Accent CMM X (`moduleGlowColor`) par route réelle de CleanPeak. Un `null` = pas de teinte
 *  propre, l'accent menthe du design-system CleanPeak reste en place. */
export const ACCENTS: Partial<Record<Route, string>> = {
  // Cleanup ↔ System Junk (icône SystemJunkModuleIcon, bleu 4B9EF5).
  cleanup: "#4B9EF5",
  // Storage ↔ Large & Old Files (LAOFModuleIcon, orange foncé FF6B35).
  storage: "#FF6B35",
  // Apps ↔ Uninstaller (UninstallerModuleIcon, orange FF9500).
  apps: "#FF9500",
  // Startup ↔ Optimization (OptimizationModuleIcon, cyan foncé 30B0C7).
  startup: "#30B0C7",
  // Security ↔ Malware Removal (MalwaresModuleIcon, rouge FF3B30).
  security: "#FF3B30",
  // Recovery ↔ Trash Bins / Shredder (TrashBinsModuleIcon, rouge FF3B30 ; on prend la teinte Trash).
  recovery: "#FF3B30",
  // Surveillance : pas d'équivalent CMM X, accent par défaut.
  monitor: undefined,
  // Settings : pas de teinte propre, laisse l'accent par défaut.
  settings: undefined,
};

/** Icône PNG CMM X (ou undefined si la route n'a pas d'équivalent). */
export const ROUTE_ICONS: Partial<Record<Route, string>> = {
  cleanup: MODULE_ICONS["system-junk"],
  storage: MODULE_ICONS.laof,
  apps: MODULE_ICONS.apps,
  startup: MODULE_ICONS.optimization,
  security: MODULE_ICONS.malware,
  recovery: MODULE_ICONS.trash,
};

/** Accent CMM X par module 3D (aligné sur `src/app/Sidebar.tsx`). */
export const M3D_ACCENTS: Record<ModuleId, string> = {
  attachments: "#5AC8FA",
  trash: "#FF3B30",
  threats: "#FF3B30",
  privacy: "#5856D6",
  maintenance: "#34C759",
  optimization: "#30B0C7",
};
