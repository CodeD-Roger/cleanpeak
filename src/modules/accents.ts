// Jetons d'accent par module — Exercice 2 Phase 6 (identité « ardoise »).
//
// Chaque route réelle de l'app reçoit une teinte de la palette terre du manifeste
// (docs/identite-cleanpeak.md §2.5 — cuivre, lagon, malachite, soufre, rouille). On abandonne
// les couleurs iOS héritées de la reproduction CMM X (bleu #4B9EF5, orange #FF9500…) :
// elles juraient avec ardoise + cuivre, et le manifeste n'autorise pas de palette parallèle.
//
// Logique du mapping (piste b du prompt, « états terre ») :
//   - cuivre    = action principale (nettoyage, smart scan)
//   - lagon     = information, dépendances (surveillance, extensions)
//   - malachite = vivant, OS en bonne santé (maintenance)
//   - soufre   = attention, choix utilisateur (démarrage, désinstallation, gros fichiers)
//   - rouille  = alerte, destruction (menaces, corbeille, récupération)
//
// Les PageHead portaient jusqu'ici une URL de PNG CMM X (ROUTE_ICONS). Elles reçoivent
// maintenant le markup SVG brut (import ?raw) pour que currentColor et var(--cp-cuivre-500)
// soient résolus par le navigateur ; rendu via dangerouslySetInnerHTML dans PageHead.

import type { Route } from "../app/store";
import type { ModuleId } from "../modules-3d/modules";

/** Markup brut des 15 icônes CleanPeak duotone (symétrique à Sidebar.tsx). */
const RAW = import.meta.glob<string>("../app/icons-cleanpeak/*.svg", {
  eager: true,
  query: "?raw",
  import: "default",
});
const raw = (slug: string): string | undefined => RAW[`../app/icons-cleanpeak/${slug}.svg`];

// Palette terre, alignée sur `C` dans Sidebar.tsx. Les valeurs référencent les tokens --cp-*
// pour que l'ajustement de palette passe par identity.css, pas par ce fichier.
const CUIVRE    = "var(--cp-cuivre-500)";
const LAGON     = "var(--cp-lagon-500)";
const MALACHITE = "var(--cp-malachite-500)";
const SOUFRE    = "var(--cp-soufre-500)";
const ROUILLE   = "var(--cp-rouille-500)";

/** Accent exposé à la vue en variable CSS (`--accent`). Un `undefined` = l'accent principal du
 *  design-system (cuivre) reste en place. */
export const ACCENTS: Partial<Record<Route, string>> = {
  cleanup:  CUIVRE,     // nettoyage général
  storage:  SOUFRE,     // fichiers volumineux : choix à faire
  apps:     SOUFRE,     // désinstallation : choix à faire
  startup:  SOUFRE,     // démarrage : options à activer/désactiver
  security: ROUILLE,    // menaces
  recovery: ROUILLE,    // corbeille, destruction
  monitor:  LAGON,      // info en continu
  settings: undefined,  // chromé neutre
};

/** Markup SVG CleanPeak (duotone, 24×24) par route réelle. Rendu à 48 px dans PageHead via
 *  dangerouslySetInnerHTML — même chemin d'inlining que Sidebar.tsx, les tokens --cp-cuivre-500
 *  et currentColor sont alors résolus par le navigateur. `undefined` = pas d'icône, le
 *  PageHead n'affiche rien. */
export const ROUTE_ICONS: Partial<Record<Route, string>> = {
  cleanup:  raw("fichiers-systeme"),
  storage:  raw("fichiers-volumineux"),
  apps:     raw("desinstallation"),
  startup:  raw("optimisation"),
  security: raw("detection-menaces"),
  recovery: raw("corbeilles"),
};

/** Accent par module 3D (vues en volume de la Phase 5). Même palette terre que le menu. */
export const M3D_ACCENTS: Record<ModuleId, string> = {
  attachments:  LAGON,
  trash:        ROUILLE,
  threats:      ROUILLE,
  privacy:      LAGON,
  maintenance:  MALACHITE,
  optimization: MALACHITE,
};
