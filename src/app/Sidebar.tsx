// Menu latéral — Phase 6 (reproduction fidèle CleanMyMac X 4.15.15).
// Structure et icônes extraites du bundle CMM X (accord MacPaw/EnixLab 2026-12-15) : largeur
// 185 px, 15 modules, groupes Protection / Vitesse / Fichiers. Une entrée est active si elle
// mène à un module réel ou à l'aperçu en volume d'un module (`src/modules-3d/`, étiqueté,
// sans effet sur le système) ; les modules « à venir » sont visibles, focalisables, et annoncés
// comme « Bientôt disponible » (aria-disabled, aucune action). Icônes PNG 512×512 extraites
// de Assets.car (src/cmm/icons/), repli SVG CleanPeak en mode secours.

import type { CSSProperties } from "react";
import { Activity, Archive, ShieldCheck, type LucideIcon } from "lucide-react";
import { useI18n, type T } from "../i18n";
import { useStore, type Route } from "./store";
import { useUpdate } from "./update";

/** Icônes CMM X 4.15.15 (PNG 512×512 extraites de Assets.car — source fidèle Phase 6). */
const CMM = import.meta.glob<string>("../cmm/icons/*.png", { eager: true, query: "?url", import: "default" });
const cmmIcon = (name: string): string | undefined => CMM[`../cmm/icons/${name}.png`];
/** Pictogrammes vectoriels CleanPeak (`src/app/icons/*.svg`) ; repli : cadrage de la maquette. */
const SVG = import.meta.glob<string>("./icons/*.svg", { eager: true, query: "?url", import: "default" });
const svg = (name: string): string | undefined => SVG[`./icons/${name}.svg`];

interface Entry {
  key: string;
  /** Nom d'icône CMM X (sans extension) : `SmartScanModuleIcon`, `SystemJunkModuleIcon`… */
  cmm?: string;
  /** Repli SVG CleanPeak si l'icône CMM manque. */
  svg?: string;
  /** Centre vertical du pictogramme dans design.png (repli matriciel). */
  y?: number;
  /** Bord gauche du cadrage (défaut 34). */
  x?: number;
  route?: Route;
  /** Autres routes qui gardent l'entrée allumée (vue atteinte depuis ce module). */
  also?: Route[];
  /** Couleur d'accent CMM X (halo de sélection, `moduleGlowColor`). */
  accent?: string;
}

const TOP: Entry = {
  key: "menu.smartScan",
  cmm: "SmartScanModuleIcon",
  svg: "smart-scan",
  y: 122,
  route: "home",
};
/** 15 modules CMM X 4.15.15 : 1 Smart Scan (en haut, hors groupe), 5 Cleanup (sans titre),
 *  2 Protection, 2 Speed (Vitesse), 5 Files (Fichiers). Ordre et correspondance NIB ↔ route réelles
 *  CleanPeak. Un item sans `route` est annoncé « Bientôt disponible ». */
const GROUPS: { key?: string; items: Entry[] }[] = [
  {
    // Premier groupe sans titre en CMM X (séparateur sans en-tête).
    items: [
      { key: "menu.systemFiles", cmm: "SystemJunkModuleIcon", svg: "fichiers-systeme", y: 215, route: "cleanup", accent: "#4B9EF5" },
      { key: "menu.attachments", cmm: "MailAttachmentsModuleIcon", svg: "pieces-jointes", y: 258, route: "attachments", accent: "#5AC8FA" },
      { key: "menu.photos", cmm: "PhotoJunkModuleIcon", svg: "photos-inutiles", y: 302, accent: "#FF9500" },
      { key: "menu.trash", cmm: "TrashBinsModuleIcon", svg: "corbeilles", y: 343, route: "trash", accent: "#FF3B30" },
      { key: "menu.largeFiles", cmm: "LAOFModuleIcon", svg: "fichiers-volumineux", y: 860, route: "storage", accent: "#FF6B35" },
    ],
  },
  {
    key: "menu.groupProtection",
    items: [
      { key: "menu.threats", cmm: "MalwaresModuleIcon", svg: "detection-menaces", y: 432, route: "threats", accent: "#FF3B30" },
      { key: "menu.privacy", cmm: "PrivacyModuleIcon", svg: "confidentialite", y: 474, route: "privacy", accent: "#5856D6" },
    ],
  },
  {
    key: "menu.groupSpeed",
    items: [
      { key: "menu.maintenance", cmm: "MaintenanceModuleIcon", svg: "maintenance", y: 561, route: "maintenance", accent: "#34C759" },
      // Aperçu en volume ; il mène aux programmes au démarrage (l'optimisation réelle d'aujourd'hui),
      // qui gardent cette entrée allumée.
      { key: "menu.optimization", cmm: "OptimizationModuleIcon", svg: "optimisation", y: 603, route: "optimization", also: ["startup"], accent: "#30B0C7" },
    ],
  },
  {
    key: "menu.groupFiles",
    items: [
      { key: "menu.uninstall", cmm: "UninstallerModuleIcon", svg: "desinstallation", y: 691, route: "apps", accent: "#FF9500" },
      { key: "menu.updates", cmm: "UpdaterModuleIcon", svg: "mises-a-jour", y: 734, accent: "#34C759" },
      { key: "menu.extensions", cmm: "ExtensionsModuleIcon", svg: "extensions", y: 776, accent: "#5AC8FA" },
      { key: "menu.duplicates", cmm: "FileManagerModuleIcon", svg: "doublons", y: 902, accent: "#4B9EF5" },
      { key: "menu.shredder", cmm: "ShredderModuleIcon", accent: "#8E8E93" },
    ],
  },
];
const SETTINGS: Entry = { key: "menu.settings", svg: "reglages", y: 971, x: 31, route: "settings" };
/** Modules réels absents de CMM X : rangés à côté des Réglages, sans peser sur le menu principal. */
const TOOLS: Entry[] = [
  { key: "menu.quarantine", svg: "quarantaine", route: "recovery" },
  { key: "menu.monitor", svg: "surveillance", route: "monitor" },
  { key: "menu.security", svg: "securite-windows", route: "security" },
];

const FALLBACK: Record<string, LucideIcon> = { quarantaine: Archive, surveillance: Activity, "securite-windows": ShieldCheck };

function Icon({ e }: { e: Entry }) {
  // Phase 6 : l'icône CMM X (PNG 512×512) prime quand elle existe ; sinon on retombe sur la SVG
  // CleanPeak violette, puis sur le cadrage de la maquette, puis sur une icône lucide.
  const png = e.cmm ? cmmIcon(e.cmm) : undefined;
  if (png) return <img className="cp-icon cp-icon-cmm" src={png} alt="" aria-hidden="true" draggable={false} />;
  const url = e.svg ? svg(e.svg) : undefined;
  if (url) return <img className="cp-icon" src={url} alt="" aria-hidden="true" draggable={false} />;
  if (e.y != null) return <i className="cp-icon cp-sprite" style={{ "--y": e.y, "--x": e.x ?? 34 } as CSSProperties} aria-hidden="true" />;
  const Fallback = e.svg ? FALLBACK[e.svg] : undefined;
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
  // Halo CMM X `moduleGlowColor` : couleur d'accent exposée en variable CSS, utilisée pour le
  // fond actif et le survol (l'application à la boîte est pilotée par shell.css).
  const style = e.accent ? ({ "--accent": e.accent } as CSSProperties) : undefined;
  return (
    <button
      type="button"
      className={`cp-item${active ? " active" : ""}${compact ? " compact" : ""}`}
      aria-current={active ? "page" : undefined}
      aria-label={compact ? label : undefined}
      title={label}
      style={style}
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
        {GROUPS.map((g, gi) => (
          // Le premier groupe de CMM X est sans titre (un simple séparateur sous Smart Scan).
          <div
            className={`cp-group${g.key ? "" : " cp-group-untitled"}`}
            key={g.key ?? `g${gi}`}
            role="group"
            aria-labelledby={g.key ? `cp-${g.key}` : undefined}
          >
            {g.key && (
              <div className="cp-group-title" id={`cp-${g.key}`}>
                {t(g.key)}
              </div>
            )}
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
