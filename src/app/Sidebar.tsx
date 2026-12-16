// Menu latéral de la maquette CleanPeak-UI-01. Une entrée est active si elle mène à un module
// réel ou à l'aperçu en volume d'un module (`src/modules-3d/`, étiqueté, sans effet sur le
// système) ; les autres modules à venir sont visibles, focalisables, et annoncés comme
// « Bientôt disponible » (aria-disabled, aucune action).

import type { CSSProperties } from "react";
import { Activity, Archive, ShieldCheck, type LucideIcon } from "lucide-react";
import { useI18n, type T } from "../i18n";
import { useStore, type Route } from "./store";
import { useUpdate } from "./update";

/** Pictogrammes vectoriels (src/app/icons/*.svg) ; repli : cadrage de la maquette. */
const SVG = import.meta.glob<string>("./icons/*.svg", { eager: true, query: "?url", import: "default" });
const svg = (name: string): string | undefined => SVG[`./icons/${name}.svg`];

interface Entry {
  key: string;
  icon: string;
  /** Centre vertical du pictogramme dans design.png (repli matriciel). */
  y?: number;
  /** Bord gauche du cadrage (défaut 34). */
  x?: number;
  route?: Route;
  /** Autres routes qui gardent l'entrée allumée (vue atteinte depuis ce module). */
  also?: Route[];
}

const TOP: Entry = { key: "menu.smartScan", icon: "smart-scan", y: 122, route: "home" };
const GROUPS: { key: string; items: Entry[] }[] = [
  {
    key: "menu.groupCleaning",
    items: [
      { key: "menu.systemFiles", icon: "fichiers-systeme", y: 215, route: "cleanup" },
      { key: "menu.attachments", icon: "pieces-jointes", y: 258, route: "attachments" },
      { key: "menu.photos", icon: "photos-inutiles", y: 302 },
      { key: "menu.trash", icon: "corbeilles", y: 343, route: "trash" },
    ],
  },
  {
    key: "menu.groupProtection",
    items: [
      { key: "menu.threats", icon: "detection-menaces", y: 432, route: "threats" },
      { key: "menu.privacy", icon: "confidentialite", y: 474, route: "privacy" },
    ],
  },
  {
    key: "menu.groupPerformance",
    items: [
      { key: "menu.maintenance", icon: "maintenance", y: 561, route: "maintenance" },
      // Aperçu en volume ; il mène aux programmes au démarrage (l'optimisation réelle d'aujourd'hui),
      // qui gardent cette entrée allumée.
      { key: "menu.optimization", icon: "optimisation", y: 603, route: "optimization", also: ["startup"] },
    ],
  },
  {
    key: "menu.groupApps",
    items: [
      { key: "menu.uninstall", icon: "desinstallation", y: 691, route: "apps" },
      { key: "menu.updates", icon: "mises-a-jour", y: 734 },
      { key: "menu.extensions", icon: "extensions", y: 776 },
    ],
  },
  {
    key: "menu.groupFiles",
    items: [
      { key: "menu.largeFiles", icon: "fichiers-volumineux", y: 860, route: "storage" },
      { key: "menu.duplicates", icon: "doublons", y: 902 },
    ],
  },
];
const SETTINGS: Entry = { key: "menu.settings", icon: "reglages", y: 971, x: 31, route: "settings" };
/** Modules réels absents de la maquette : rangés à côté des Réglages, sans déplacer le menu. */
const TOOLS: Entry[] = [
  { key: "menu.quarantine", icon: "quarantaine", route: "recovery" },
  { key: "menu.monitor", icon: "surveillance", route: "monitor" },
  { key: "menu.security", icon: "securite-windows", route: "security" },
];

const FALLBACK: Record<string, LucideIcon> = { quarantaine: Archive, surveillance: Activity, "securite-windows": ShieldCheck };

function Icon({ e }: { e: Entry }) {
  const url = svg(e.icon);
  if (url) return <img className="cp-icon" src={url} alt="" aria-hidden="true" draggable={false} />;
  if (e.y != null) return <i className="cp-icon cp-sprite" style={{ "--y": e.y, "--x": e.x ?? 34 } as CSSProperties} aria-hidden="true" />;
  const Fallback = FALLBACK[e.icon];
  return Fallback ? <Fallback className="cp-icon cp-lucide" aria-hidden /> : <i className="cp-icon" aria-hidden="true" />;
}

function Item({ e, t, compact = false }: { e: Entry; t: T; compact?: boolean }) {
  const { route, go, scan } = useStore();
  const label = t(e.key);
  const active = e.route != null && (route === e.route || !!e.also?.includes(route));
  if (!e.route) {
    return (
      <button type="button" className="cp-item soon" aria-disabled="true" title={`${label} · ${t("ss.soon")}`}>
        <Icon e={e} />
        <span className="cp-label">{label}</span>
        <span className="cp-soon">{t("ss.soon")}</span>
      </button>
    );
  }
  const dot = e.route === "cleanup" && !!scan.report && scan.report.candidates.length > 0;
  return (
    <button
      type="button"
      className={`cp-item${active ? " active" : ""}${compact ? " compact" : ""}`}
      aria-current={active ? "page" : undefined}
      aria-label={compact ? label : undefined}
      title={label}
      onClick={() => go(e.route!)}
    >
      <Icon e={e} />
      {!compact && <span className="cp-label">{label}</span>}
      {dot && <span className="cp-dot" aria-label={t("home.resultsTitle")} />}
      {e.route === "settings" && <UpdateBadge t={t} />}
    </button>
  );
}

/** Pastille « Mise à jour » sur Réglages quand une version plus récente est publiée. */
function UpdateBadge({ t }: { t: T }) {
  const { status } = useUpdate();
  if (status !== "available") return null;
  return <span className="cp-badge">{t("update.badge")}</span>;
}

export function Sidebar() {
  const { t } = useI18n();
  return (
    <aside className="cp-side">
      <div className="cp-brand">
        {svg("logo") ? (
          <img className="cp-logo" src={svg("logo")} alt="" aria-hidden="true" draggable={false} />
        ) : (
          <i className="cp-logo cp-logo-sprite" aria-hidden="true" />
        )}
        <span>{t("app.name")}</span>
      </div>
      <nav className="cp-nav" aria-label={t("app.name")}>
        <Item e={TOP} t={t} />
        {GROUPS.map((g) => (
          <div className="cp-group" key={g.key} role="group" aria-labelledby={`cp-${g.key}`}>
            <div className="cp-group-title" id={`cp-${g.key}`}>
              {t(g.key)}
            </div>
            {g.items.map((e) => (
              <Item key={e.key} e={e} t={t} />
            ))}
          </div>
        ))}
      </nav>
      <div className="cp-foot">
        <div className="cp-settings">
          <Item e={SETTINGS} t={t} />
        </div>
        <div className="cp-tools">
          {TOOLS.map((e) => (
            <Item key={e.key} e={e} t={t} compact />
          ))}
        </div>
      </div>
    </aside>
  );
}
