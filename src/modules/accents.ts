// Jetons d'accent par module — Vague 2 fidélité CMM 5.6.1.
// Chaque route réelle de l'app est appariée à l'un des 9 modules CMM 5 visibles dans la
// sidebar (Assistant exclu, cf. ui-specs-cmm5-complet.md §10.2). La couleur d'accent est la
// dominante extraite par sondage pixel du PNG `sidebar_active@2x.png` du bundle CMM 5.6.1
// (hors noir/blanc/gris) ; elle est exposée à la vue en variable CSS `--accent` pour teinter
// boutons, barres et pastilles. Les routes sans équivalent CMM 5 (Surveillance, Réglages)
// tombent sur l'accent par défaut.

import type { Route } from "../app/store";
import type { ModuleId } from "../modules-3d/modules";

/**
 * Accent CMM 5 par route réelle de CleanMyMac Windows.
 * Sources (sondage dominant hors gris, `src/cmm/icons-cmm5/*.png`) :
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
  // Monitor : pas d'équivalent CMM 5, laisse l'accent par défaut.
  monitor: undefined,
  // Recovery (quarantaine) : pas d'équivalent CMM 5 direct ; accent par défaut.
  recovery: undefined,
  // Settings : pas d'accent propre.
  settings: undefined,
};

/** Icône PNG CMM 5 par route réelle (utilisée par `PageHead` des modules Windows). */
// Les PNG sont importés statiquement pour que Vite résolve les URL en build.
import iconCleanup from "../cmm/icons-cmm5/junk_cleanup.png";
import iconStorage from "../cmm/icons-cmm5/organize.png";
import iconApps from "../cmm/icons-cmm5/applications.png";
import iconStartup from "../cmm/icons-cmm5/performance.png";
import iconSecurity from "../cmm/icons-cmm5/protection.png";
import iconSmartCare from "../cmm/icons-cmm5/smart_care.png";
export const ROUTE_ICONS: Partial<Record<Route, string>> = {
  cleanup: iconCleanup,
  storage: iconStorage,
  apps: iconApps,
  startup: iconStartup,
  security: iconSecurity,
  // Recovery (quarantaine) : pas d'équivalent CMM 5, pris en charge par My Tools / toolbox
  //   côté CMM 5 ; en attendant, on réutilise l'icône Smart Care comme placeholder neutre.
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
