import { LayoutDashboard, ScanLine, ShieldCheck, GraduationCap, Globe } from "lucide-react";
import { useMoonlockNavigation, type MoonlockTool } from "../modules/moonlock/navigation";
// Barre latérale CleanMyMac 5 — d'après le kit presse officiel (cmm.smartCare.intro.jpg,
// 2026-12-18) : Smart Care, Cleanup, Protection, Performance, Applications, My Clutter, Space Lens,
// Cloud Cleanup ; en bas, My Tools et My Activity. Pas de logo ni de titre de groupe. L'Assistant
// vient de la démonstration de 20 min (17 min 46 s), tout en bas de la barre.
//
// Deux états (src/cmm5/chrome.tsx) : déployée sur l'accueil d'un module, rail d'icônes pendant
// l'analyse et les résultats. Icônes : PNG @2x du bundle 5.6.1, variante colorée pour l'élément
// actif (`Active=On`), blanche translucide sinon (`Active=Off`). Une entrée sans moteur Windows
// reste visible, annoncée « Bientôt disponible » et sans action.

import { Fragment, type CSSProperties } from "react";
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
  const moon = useMoonlockNavigation();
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
      aria-current={active && !(e.route === "security" && moon.tool) ? "page" : undefined}
      title={label}
      aria-expanded={e.route === "security" ? active : undefined}
      aria-controls={e.route === "security" ? "protection-tools" : undefined}
      onClick={() => { if (e.route === "security" && active && !moon.busy) moon.show(null); go(e.route!); }}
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
  const { t, locale } = useI18n();
  const { route } = useStore();
  const moon = useMoonlockNavigation();
  const expanded = route === "security";
  const entries = [
    ["dash", "Tableau de bord", "Dashboard", LayoutDashboard],
    ["scanner", "Détecteur de logiciels malveillants", "Malware scanner", ScanLine],
    ["system", "Protection du système", "System protection", ShieldCheck],
    ["coach", "Coach sécurité", "Security coach", GraduationCap],
    ["vpn", "VPN", "VPN", Globe],
  ] as const;
  return (
    <aside className={`cp-side${expanded ? " cp-protection-open" : ""}`}>
      <nav className="cp-nav" aria-label={t("app.name")}>
        {MODULES.map((e) => (
          <Fragment key={e.key}>
          <Item e={e} t={t} />
          {e.route === "security" && <div id="protection-tools" className={`cp-submenu${expanded ? " expanded" : ""}`} inert={!expanded} aria-hidden={!expanded}>
            <div>{entries.map(([key, fr, en, Icon]) => {
              const active = moon.tool === key || (key === "dash" && moon.tool === "all") || (key === "system" && moon.tool === "systemList") || (key === "coach" && moon.tool === "coachList");
              const label = locale === "fr" ? fr : en;
              return <button key={key} type="button" className={`cp-item cp-subitem${active ? " active" : ""}`} title={label} aria-label={label} aria-current={active ? "page" : undefined} disabled={moon.busy} onClick={() => moon.show(key as MoonlockTool)}>
                <Icon className="cp-icon" aria-hidden="true"/><span className="cp-label">{label}</span>
                {active && <span className={`cp-dot cm-badge-${moon.busy ? "progress" : "ready"}`} aria-hidden="true"/>}
              </button>;
            })}</div>
          </div>}
          </Fragment>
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
