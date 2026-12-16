// Les six modules en volume (pages fournies par CodeD-Roger le 2026-12-16).
// Aucun n'a encore de moteur : la vue joue un APERÇU étiqueté, sans rien lire ni modifier.
// Là où une fonction réelle existe déjà, un lien y mène (route de l'app ou panneau Windows).

import type { Route } from "../app/store";
import type { SystemPanel } from "../bridge/types";
import type { GeometryEntry, SceneSource } from "./display";
import type { Timing } from "./timeline";

import attachmentsVert from "./attachments/scene.vert?raw";
import attachmentsFrag from "./attachments/scene.frag?raw";
import trashVert from "./trash/scene.vert?raw";
import trashFrag from "./trash/scene.frag?raw";
import threatsVert from "./threats/scene.vert?raw";
import threatsFrag from "./threats/scene.frag?raw";
import privacyVert from "./privacy/scene.vert?raw";
import privacyFrag from "./privacy/scene.frag?raw";
import maintenanceVert from "./maintenance/scene.vert?raw";
import maintenanceFrag from "./maintenance/scene.frag?raw";
import optimizationVert from "./optimization/scene.vert?raw";
import optimizationFrag from "./optimization/scene.frag?raw";

import attachmentsRest from "./attachments/rest.webp";
import trashRest from "./trash/rest.webp";
import trashEnd from "./trash/end.webp";
import threatsRest from "./threats/rest.webp";
import privacyRest from "./privacy/rest.webp";
import privacyEnd from "./privacy/end.webp";
import maintenanceRest from "./maintenance/rest.webp";
import maintenanceEnd from "./maintenance/end.webp";
import optimizationRest from "./optimization/rest.webp";
import optimizationEnd from "./optimization/end.webp";

export type ModuleId = "attachments" | "trash" | "threats" | "privacy" | "maintenance" | "optimization";

export type ModuleLink =
  | { kind: "route"; route: Route; key: string }
  | { kind: "panel"; panel: SystemPanel; key: string };

export interface ModuleDef {
  id: ModuleId;
  timing: Timing;
  scene: SceneSource;
  /** Rendus fixes de la scène (repos, fin) : repli sans WebGL, mouvement réduit, avant le 1er aperçu. */
  stills: { rest: string; end?: string };
  /** Fonction réelle existante vers laquelle orienter l'utilisateur. */
  link?: ModuleLink;
}

const geo = (p: Promise<{ default: unknown }>) => p.then((m) => m.default as GeometryEntry[]);

/** Analyse 3,8 s, pause 0,73 s, action : durées des pages d'origine. */
const HOLD = 733;

export const MODULES: Record<ModuleId, ModuleDef> = {
  attachments: {
    id: "attachments",
    timing: { analysisMs: 3800, holdMs: 0, actionMs: 0 },
    scene: {
      vertex: attachmentsVert,
      fragment: attachmentsFrag,
      geometry: () => geo(import("./attachments/geometry.json")),
      blend: false,
    },
    stills: { rest: attachmentsRest },
  },
  trash: {
    id: "trash",
    timing: { analysisMs: 3800, holdMs: HOLD, actionMs: 1767 },
    scene: { vertex: trashVert, fragment: trashFrag, geometry: () => geo(import("./trash/geometry.json")), blend: true },
    stills: { rest: trashRest, end: trashEnd },
    // Aucune règle « corbeille » dans le moteur : on ouvre la vraie Corbeille de Windows.
    link: { kind: "panel", panel: "recycle_bin", key: "m3d.link.recycle" },
  },
  threats: {
    id: "threats",
    // L'action d'origine (1 → 2) affiche un verdict simulé (sain / alerte) : non reprise.
    timing: { analysisMs: 4000, holdMs: 0, actionMs: 0 },
    scene: { vertex: threatsVert, fragment: threatsFrag, geometry: () => geo(import("./threats/geometry.json")), blend: true },
    stills: { rest: threatsRest },
    link: { kind: "route", route: "security", key: "m3d.link.security" },
  },
  privacy: {
    id: "privacy",
    timing: { analysisMs: 3800, holdMs: HOLD, actionMs: 1000 },
    scene: { vertex: privacyVert, fragment: privacyFrag, geometry: () => geo(import("./privacy/geometry.json")), blend: true },
    stills: { rest: privacyRest, end: privacyEnd },
  },
  maintenance: {
    id: "maintenance",
    timing: { analysisMs: 3800, holdMs: HOLD, actionMs: 1900 },
    scene: {
      vertex: maintenanceVert,
      fragment: maintenanceFrag,
      geometry: () => geo(import("./maintenance/geometry.json")),
      blend: true,
    },
    stills: { rest: maintenanceRest, end: maintenanceEnd },
  },
  optimization: {
    id: "optimization",
    timing: { analysisMs: 3800, holdMs: HOLD, actionMs: 1900 },
    scene: {
      vertex: optimizationVert,
      fragment: optimizationFrag,
      geometry: () => geo(import("./optimization/geometry.json")),
      blend: true,
    },
    stills: { rest: optimizationRest, end: optimizationEnd },
    // L'optimisation réelle disponible aujourd'hui : les programmes lancés au démarrage.
    link: { kind: "route", route: "startup", key: "m3d.link.startup" },
  },
};

export const MODULE_IDS = Object.keys(MODULES) as ModuleId[];

export function isModuleRoute(r: string): r is ModuleId {
  return r in MODULES;
}
