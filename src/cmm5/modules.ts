// Modules CleanMyMac 5 : identité visuelle (fond, halo du bouton, icônes) et contenu de l'écran
// d'accueil. Textes : chaînes officielles du bundle (`<Module>.framework/…/Localizable.strings`,
// fr + en), « Mac » remplacé par « PC » quand il désigne la machine. Mesures et sources :
// docs/motion-design/mesures-kit-presse.md.

import type { Route } from "../app/store";

export type Cmm5Module =
  | "smart-care"
  | "cleanup"
  | "protection"
  | "performance"
  | "applications"
  | "myclutter"
  | "spacelens"
  | "cloud"
  | "tools"
  | "neutral";

/** Module visuel de chaque route (fond de fenêtre, halo). Routes Windows sans équivalent : neutre. */
export const ROUTE_MODULE: Record<Route, Cmm5Module> = {
  home: "smart-care",
  cleanup: "cleanup",
  security: "protection",
  startup: "performance",
  apps: "applications",
  storage: "myclutter",
  spacelens: "spacelens",
  cloud: "cloud",
  tools: "tools",
  attachments: "cleanup",
  trash: "cleanup",
  threats: "protection",
  privacy: "protection",
  maintenance: "performance",
  optimization: "performance",
  monitor: "neutral",
  recovery: "neutral",
  activity: "neutral",
  assistant: "smart-care",
  settings: "neutral",
};

const glob = <T,>(m: Record<string, T>, dir: string) => (name: string): string | undefined =>
  m[`./assets/${dir}/${name}`] as unknown as string | undefined;

const SIDEBAR = glob(
  import.meta.glob<string>("./assets/sidebar/*.png", { eager: true, query: "?url", import: "default" }),
  "sidebar",
);
/** Pictogrammes du bundle (cartes et puces). */
export const BULLET_ICONS = glob(
  import.meta.glob<string>("./assets/bullets/*.png", { eager: true, query: "?url", import: "default" }),
  "bullets",
);
const AURORA = glob(
  import.meta.glob<string>("./assets/aurora/*.webp", { eager: true, query: "?url", import: "default" }),
  "aurora",
);

/** Icône de la barre latérale (PNG @2x, 48 px = 24 pt). `on` : variante colorée de l'élément actif. */
export const sidebarIcon = (slug: string, on: boolean): string | undefined =>
  SIDEBAR(`${slug}${on ? "-on" : ""}.png`) ?? SIDEBAR(`${slug}.png`);

/** Texture « aurora » du bouton universel (CMM5UbiquitousButton.bundle) du module. */
export const auroraOf = (m: Cmm5Module): string | undefined =>
  AURORA(`${m === "cloud" ? "applications" : m === "neutral" ? "tools" : m}.webp`);

export interface IntroBullet {
  icon: string | undefined;
  key: string;
}

export interface IntroSpec {
  module: Cmm5Module;
  titleKey: string;
  subtitleKey: string;
  bullets: IntroBullet[];
}

const b = (icon: string, key: string): IntroBullet => ({ icon: BULLET_ICONS(`${icon}.png`), key });

/** Écrans d'accueil (titre, sous-titre, trois ou quatre puces) — kit presse `cmm.<module>.intro.jpg`. */
export const INTROS: Partial<Record<Cmm5Module, IntroSpec>> = {
  "smart-care": {
    module: "smart-care",
    titleKey: "cm.sc.title",
    subtitleKey: "cm.sc.subtitle",
    bullets: [b("quick-scan", "cm.sc.b1"), b("system-tuneup", "cm.sc.b2"), b("security-check", "cm.sc.b3")],
  },
  cleanup: {
    module: "cleanup",
    titleKey: "cm.cl.title",
    subtitleKey: "cm.cl.subtitle",
    bullets: [b("system-junk", "cm.cl.b1"), b("mail-attachments", "cm.cl.b2"), b("trash-bins", "cm.cl.b3")],
  },
  protection: {
    module: "protection",
    titleKey: "cm.pr.title",
    subtitleKey: "cm.pr.subtitle",
    bullets: [b("malware-removal", "cm.pr.b1"), b("privacy-check", "cm.pr.b2"), b("apps-permissions", "cm.pr.b3")],
  },
  performance: {
    module: "performance",
    titleKey: "cm.pf.title",
    subtitleKey: "cm.pf.subtitle",
    bullets: [b("login-items", "cm.pf.b1"), b("launch-agents", "cm.pf.b2")],
  },
  applications: {
    module: "applications",
    titleKey: "cm.ap.title",
    subtitleKey: "cm.ap.subtitle",
    bullets: [b("uninstaller", "cm.ap.b1"), b("app-leftovers", "cm.ap.b2")],
  },
  myclutter: {
    module: "myclutter",
    titleKey: "cm.mc.title",
    subtitleKey: "cm.mc.subtitle",
    bullets: [
      b("large-old-files", "cm.mc.b1"),
      b("explore-storage", "cm.mc.b2"),
    ],
  },
  spacelens: {
    module: "spacelens",
    titleKey: "cm.sl.title",
    subtitleKey: "cm.sl.subtitle",
    bullets: [
      b("explore-storage", "cm.sl.b1"),
      b("reveal-hidden-files", "cm.sl.b2"),
      b("review-large-folders", "cm.sl.b3"),
    ],
  },
  cloud: {
    module: "cloud",
    titleKey: "cm.cc.title",
    subtitleKey: "cm.cc.subtitle",
    bullets: [],
  },
};
