import { LayoutDashboard, ScanLine, ShieldCheck, GraduationCap, Globe } from "lucide-react";
import { useMoonlockNavigation, type MoonlockTool } from "../modules/moonlock/navigation";
// Barre latérale modèle — d'après le kit presse officiel (smartCare.intro.jpg,
// 2026-12-18) : Smart Care, Cleanup, Protection, Performance, Applications, My Clutter, Space Lens,
// Cloud Cleanup ; en bas, Batterie et My Activity. Pas de logo ni de titre de groupe. L'Assistant
// vient de la démonstration de 20 min (17 min 46 s), tout en bas de la barre.
//
// Deux états (src/peak/chrome.tsx) : déployée sur l'accueil d'un module, rail d'icônes pendant
// l'analyse et les résultats. Icônes : PNG @2x du bundle 5.6.1, variante colorée pour l'élément
// actif (`Active=On`), blanche translucide sinon (`Active=Off`). Une entrée sans moteur Windows
// reste visible, annoncée « Bientôt disponible » et sans action.

import { Fragment, useEffect, type CSSProperties } from "react";
import { api } from "../bridge/api";
import { useAnalysis } from "./analyses";
import { useI18n, type T } from "../i18n";
import { useStore, type Route } from "./store";
import { useUnseen, working, type Unseen } from "./activity";
import { useChromes } from "../peak/chrome";
import { sidebarIcon } from "../peak/modules";
import assistantIcon from "../peak/assets/sidebar/assistant.svg";
import batteryIcon from "../peak/assets/sidebar/battery.svg";
import activityIcon from "../peak/assets/sidebar/activity.svg";

interface Entry {
  key: string;
  /** Icône du bundle (`src/peak/assets/sidebar/<slug>.png`). */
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
  { key: "menu.peak.smartCare", slug: "smart-care", route: "home" },
  { key: "menu.peak.junkCleanup", slug: "cleanup", route: "cleanup" },
  { key: "menu.peak.protection", slug: "protection", route: "security" },
  { key: "menu.peak.performance", slug: "performance", route: "startup", also: ["monitor"] },
  { key: "menu.peak.applications", slug: "applications", route: "apps" },
  { key: "menu.peak.organize", slug: "myclutter", route: "storage" },
  { key: "menu.peak.spaceLens", slug: "spacelens", route: "spacelens" },
  { key: "menu.peak.cloudStorage", slug: "cloud", route: "cloud" },
];
/** Teinte du fond léger d'un module qui travaille pendant qu'un autre est ouvert. */
const TINT: Partial<Record<Route, string>> = { home: "#fc6ce4", cleanup: "#7dfc7d", security: "#ff5c9a", startup: "#fccc6c", apps: "#6cb4fc", storage: "#6ce4fc", spacelens: "#a98bff" };

export const FOOT: Entry[] = [
  // Portables seulement (remplace « Mes outils », dont les raccourcis sont dans Réglages).
  { key: "bt.title", icon: batteryIcon, route: "battery" },
  // Journal réel des analyses, nettoyages et restaurations.
  { key: "cm.menu.myActivity", icon: activityIcon, route: "activity", also: ["recovery"] },
  { key: "as.title", icon: assistantIcon, route: "assistant" },
];

function Item({ e, t, unseen }: { e: Entry; t: T; unseen: Unseen }) {
  const { route, go } = useStore();
  const chromes = useChromes();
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
  const chrome = chromes[active ? route : e.route] ?? {};
  // Ailleurs : seulement ce qui tourne encore, ou ce qui s'est terminé sans être vu.
  const busy = !active && working(chrome);
  const news = active || busy ? undefined : unseen[e.route];
  const badge = active ? chrome.badge : busy ? "progress" : news && (news === "failed" ? "failed" : "unseen");
  const unknown = badge === "progress" && chrome.badgeProgress == null;
  return (
    <button
      type="button"
      className={`cp-item${active ? " active" : ""}${busy ? " cp-busy" : ""}`}
      style={busy ? ({ "--tint": TINT[e.route] } as CSSProperties) : undefined}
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
          className={`cp-dot cm-badge-${badge}${unknown ? " cm-badge-turn" : ""}`}
          style={badge === "progress" ? ({ "--p": String(chrome.badgeProgress ?? 0.28) } as CSSProperties) : undefined}
          {...(active ? { "aria-hidden": true } : { role: "img", "aria-label": t(busy ? "sb.busy" : news === "failed" ? "sb.failed" : "sb.unseen") })}
        />
      )}
    </button>
  );
}

export function Sidebar() {
  const { t, locale } = useI18n();
  const { route, analyses, info, demo } = useStore();
  const battery = useAnalysis(analyses.battery);
  const windows = demo || info.capabilities.os === "windows";
  useEffect(() => {
    if (windows) analyses.battery.start(api.batteryStatus);
  }, [windows, analyses]);
  // Lecture en échec : l'entrée reste, son écran dit pourquoi.
  const laptop = battery.s === "error" || !!analyses.battery.data?.cells.length;
  const unseen = useUnseen(useChromes(), route);
  const moon = useMoonlockNavigation();
  const expanded = route === "security";
  const entries = [
    ["dash", "Tableau de bord", "Dashboard", LayoutDashboard],
    ["scanner", "Analyse antivirus", "Malware scan", ScanLine],
    ["system", "Protection du système", "System protection", ShieldCheck],
    ["coach", "Coach sécurité", "Security coach", GraduationCap],
    ["vpn", "VPN", "VPN", Globe],
  ] as const;
  return (
    <aside className={`cp-side${expanded ? " cp-protection-open" : ""}`}>
      <nav className="cp-nav" aria-label={t("app.name")}>
        {MODULES.map((e) => (
          <Fragment key={e.key}>
          <Item e={e} t={t} unseen={unseen} />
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
        {FOOT.filter((e) => e.route !== "battery" || laptop).map((e) => (
          <Item key={e.key} e={e} t={t} unseen={unseen} />
        ))}
      </div>
    </aside>
  );
}
