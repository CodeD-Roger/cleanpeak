// Barre latérale CleanMyMac 5 — d'après le kit presse officiel (cmm.smartCare.intro.jpg,
// 2026-12-18) : Smart Care, Cleanup, Protection, Performance, Applications, My Clutter, Space Lens,
// Cloud Cleanup ; en bas, My Tools et My Activity. Pas de logo ni de titre de groupe. L'Assistant
// vient de la démonstration de 20 min (17 min 46 s), tout en bas de la barre.
//
// Deux états (src/cmm5/chrome.tsx) : déployée sur l'accueil d'un module, rail d'icônes pendant
// l'analyse et les résultats. Icônes : PNG @2x du bundle 5.6.1, variante colorée pour l'élément
// actif (`Active=On`), blanche translucide sinon (`Active=Off`). Une entrée sans moteur Windows
// reste visible, annoncée « Bientôt disponible » et sans action.

import type { CSSProperties } from "react";
import { useI18n, type T } from "../i18n";
import { useStore, type Route } from "./store";
import { useChromeOf } from "../cmm5/chrome";
import { sidebarIcon } from "../cmm5/modules";
import assistantIcon from "../cmm5/assets/sidebar/assistant.svg";
import activityIcon from "../cmm5/assets/sidebar/activity.svg";

interface Entry {
  key: string;
  /** Icône du bundle (`src/cmm5/assets/sidebar/<slug>.png`). */
  slug?: string;
  icon?: string;
  route?: Route;
  /** Autres routes qui gardent l'entrée allumée. */
  also?: Route[];
}

// Correspondance avec les routes Windows : Smart Care → home, Cleanup → cleanup,
// Protection → security, Performance → startup (et la surveillance), Applications → apps,
// My Clutter → storage, Space Lens → spacelens, Cloud Cleanup → cloud.
export const MODULES: Entry[] = [
  { key: "menu.cmm5.smartCare", slug: "smart-care", route: "home" },
  { key: "menu.cmm5.junkCleanup", slug: "cleanup", route: "cleanup" },
  { key: "menu.cmm5.protection", slug: "protection", route: "security" },
  { key: "menu.cmm5.performance", slug: "performance", route: "startup", also: ["monitor"] },
  { key: "menu.cmm5.applications", slug: "applications", route: "apps" },
  { key: "menu.cmm5.organize", slug: "myclutter", route: "storage" },
  { key: "menu.cmm5.spaceLens", slug: "spacelens", route: "spacelens" },
  { key: "menu.cmm5.cloudStorage", slug: "cloud", route: "cloud" },
];
export const FOOT: Entry[] = [
  { key: "menu.cmm5.toolbox", slug: "tools", route: "tools" },
  // Journal réel des analyses, nettoyages et restaurations.
  { key: "cm.menu.myActivity", icon: activityIcon, route: "activity", also: ["recovery"] },
  { key: "as.title", icon: assistantIcon, route: "assistant" },
];

function Item({ e, t }: { e: Entry; t: T }) {
  const { route, go } = useStore();
  const chrome = useChromeOf(route);
  const label = t(e.key);
  const active = e.route != null && (route === e.route || !!e.also?.includes(route));
  const src = e.icon ?? (e.slug ? sidebarIcon(e.slug, active) : undefined);
  const icon = src ? <img className="cp-icon" src={src} alt="" aria-hidden="true" draggable={false} /> : <i className="cp-icon" aria-hidden="true" />;
  if (!e.route) {
    return (
      <button type="button" className="cp-item" aria-disabled="true" title={`${label} · ${t("ss.soon")}`}>
        {icon}
        <span className="cp-label">{label}</span>
        <span className="cp-soon">{t("ss.soon")}</span>
      </button>
    );
  }
  const badge = active ? chrome.badge : null;
  return (
    <button
      type="button"
      className={`cp-item${active ? " active" : ""}`}
      aria-current={active ? "page" : undefined}
      title={label}
      onClick={() => go(e.route!)}
    >
      {icon}
      <span className="cp-label">{label}</span>
      {badge && (
        <span
          className={`cp-dot cm-badge-${badge}`}
          style={badge === "progress" ? ({ "--p": String(chrome.badgeProgress ?? 0.08) } as CSSProperties) : undefined}
          aria-hidden="true"
        />
      )}
    </button>
  );
}

export function Sidebar() {
  const { t } = useI18n();
  return (
    <aside className="cp-side">
      <nav className="cp-nav" aria-label={t("app.name")}>
        {MODULES.map((e) => (
          <Item key={e.key} e={e} t={t} />
        ))}
      </nav>
      <div className="cp-foot">
        {FOOT.map((e) => (
          <Item key={e.key} e={e} t={t} />
        ))}
      </div>
    </aside>
  );
}
