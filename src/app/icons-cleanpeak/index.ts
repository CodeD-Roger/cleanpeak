// Icônes CleanPeak originales — duotone craie + cuivre, grille 24 px.
// Direction visuelle « ardoise qu'on essuie » (docs/identite-cleanpeak.md §6).
// Exercice 2.2 : nouveau jeu destiné à remplacer src/cmm/icons/ (PNG 512
// extraites de CleanMyMac X). **Pas encore branché dans Sidebar.tsx** — la
// bascule interviendra après validation visuelle par CodeD-Roger.
//
// Les icônes utilisent currentColor pour l'encre (craie en dark, encre en
// light) et var(--cp-cuivre-500) pour l'accent. Cuivre ~15–30 % de la silhouette.

import smartScan from "./smart-scan.svg?url";
import fichiersSysteme from "./fichiers-systeme.svg?url";
import piecesJointes from "./pieces-jointes.svg?url";
import photosInutiles from "./photos-inutiles.svg?url";
import corbeilles from "./corbeilles.svg?url";
import fichiersVolumineux from "./fichiers-volumineux.svg?url";
import detectionMenaces from "./detection-menaces.svg?url";
import confidentialite from "./confidentialite.svg?url";
import maintenance from "./maintenance.svg?url";
import optimisation from "./optimisation.svg?url";
import desinstallation from "./desinstallation.svg?url";
import misesAJour from "./mises-a-jour.svg?url";
import extensions from "./extensions.svg?url";
import doublons from "./doublons.svg?url";
import broyeur from "./broyeur.svg?url";
// Marque et pied de menu — exercice 2.7 (branding). Même langage duotone 24 px.
import logo from "./logo.svg?url";
import quarantaine from "./quarantaine.svg?url";
import surveillance from "./surveillance.svg?url";
import securiteWindows from "./securite-windows.svg?url";
import reglages from "./reglages.svg?url";
import demarrage from "./demarrage.svg?url";

/** Clé = `key` i18n (menu.*) du Sidebar ; valeur = URL de l'asset SVG. */
export const CLEANPEAK_ICONS = {
  "menu.smartScan": smartScan,
  "menu.systemFiles": fichiersSysteme,
  "menu.attachments": piecesJointes,
  "menu.photos": photosInutiles,
  "menu.trash": corbeilles,
  "menu.largeFiles": fichiersVolumineux,
  "menu.threats": detectionMenaces,
  "menu.privacy": confidentialite,
  "menu.maintenance": maintenance,
  "menu.optimization": optimisation,
  "menu.uninstall": desinstallation,
  "menu.updates": misesAJour,
  "menu.extensions": extensions,
  "menu.duplicates": doublons,
  "menu.shredder": broyeur,
} as const;

export type CleanPeakIconKey = keyof typeof CLEANPEAK_ICONS;

export {
  smartScan,
  fichiersSysteme,
  piecesJointes,
  photosInutiles,
  corbeilles,
  fichiersVolumineux,
  detectionMenaces,
  confidentialite,
  maintenance,
  optimisation,
  desinstallation,
  misesAJour,
  extensions,
  doublons,
  broyeur,
  logo,
  quarantaine,
  surveillance,
  securiteWindows,
  reglages,
  demarrage,
};
