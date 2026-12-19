// Jetons d'accent par module — Vague 2 fidélité modèle.
// Chaque route réelle de l'app est appariée à l'un des 9 modules modèle visibles dans la
// sidebar (Assistant exclu, cf. ui-specs-v5-complet.md §10.2). La couleur d'accent est la
// dominante extraite par sondage pixel du PNG `sidebar_active@2x.png` du bundle modèle
// (hors noir/blanc/gris) ; elle est exposée à la vue en variable CSS `--accent` pour teinter
// boutons, barres et pastilles. Les routes sans équivalent modèle (Surveillance, Réglages)
// tombent sur l'accent par défaut.

import type { Route } from "../app/store";
import type { ModuleId } from "../modules-3d/modules";

/**
 * Accent modèle par route réelle de CleanPeak Windows.
 * Sources (sondage dominant hors gris, `src/legacy/icons-peak/*.png`) :
 *   junk_cleanup #6CFC6C vert     — route `cleanup`
 *   protection   #FC3C84 rose vif — route `security`
 *   performance  #FCCC6C or       — route `startup` (login/background items)
 *   applications #6CB4FC bleu     — route `apps`
 *   organize     #6CE4FC cyan     — route `storage` (LAOF / doublons)
 *   smart_care   #FC6CE4 magenta  — route `home` (Smart Care, agent D)
 */
export const ACCENTS: Partial<Record<Route, string>> = {
  cleanup: "#6CFC6C",
  security: "#FC3C84",
  startup: "#FCCC6C",
  apps: "#6CB4FC",
  storage: "#6CE4FC",
  // Monitor : pas d'équivalent modèle, laisse l'accent par défaut.
  monitor: undefined,
  // Recovery (quarantaine) : pas d'équivalent modèle direct ; accent par défaut.
  recovery: undefined,
  // Settings : pas d'accent propre.
  settings: undefined,
};

/** Icône PNG modèle par route réelle (utilisée par `PageHead` des modules Windows). */
// Les PNG sont importés statiquement pour que Vite résolve les URL en build.
import iconCleanup from "../legacy/icons-peak/junk_cleanup.png";
import iconStorage from "../legacy/icons-peak/organize.png";
import iconApps from "../legacy/icons-peak/applications.png";
import iconStartup from "../legacy/icons-peak/performance.png";
import iconSecurity from "../legacy/icons-peak/protection.png";
import iconSmartCare from "../legacy/icons-peak/smart_care.png";
export const ROUTE_ICONS: Partial<Record<Route, string>> = {
  cleanup: iconCleanup,
  storage: iconStorage,
  apps: iconApps,
  startup: iconStartup,
  security: iconSecurity,
  // Recovery (quarantaine) : pas d'équivalent modèle, pris en charge par My Tools / toolbox
  //   côté modèle ; en attendant, on réutilise l'icône Smart Care comme placeholder neutre.
  recovery: iconSmartCare,
};

/** Accent par module 3D (aperçus en volume — conservé Phase 5, inchangé par la Vague 2). */
export const M3D_ACCENTS: Record<ModuleId, string> = {
  attachments: "#5AC8FA",
  trash: "#FF3B30",
  threats: "#FF3B30",
  privacy: "#5856D6",
  maintenance: "#34C759",
  optimization: "#30B0C7",
};
