// Menu latéral — Vague 2 fidélité CMM 5.6.1 (reproduction fidèle).
// Structure et icônes extraites du bundle CleanMyMac 5.6.1 (accord MacPaw/EnixLab 2026-12-15).
// 9 entrées visibles dans la sidebar : Smart Care en tête, puis les 8 modules « scan »
// à plat sans titre de groupe (CMM 5 n'affiche plus de groupes Protection/Speed/Files,
// cf. docs/motion-design/ui-specs-cmm5-complet.md §0). Le 10e module officiel CMM 5,
// « Assistant », n'a pas d'icône sidebar dans le bundle (vue ouverte depuis la toolbar
// compagnon, §10.2) : il n'est pas ajouté ici. Les routes CleanMyMac Windows sans
// équivalent CMM 5 (Surveillance, Récupération, Sécurité Windows, Réglages) restent
// dans le pied, inchangées. Une entrée sans route réelle = « Bientôt disponible »
// (aria-disabled, aucune action).

import type { CSSProperties } from "react";
import { Activity, Archive, ShieldCheck, type LucideIcon } from "lucide-react";
import { useI18n, type T } from "../i18n";
import { useStore, type Route } from "./store";
import { useUpdate } from "./update";

/** Icônes CMM 5.6.1 (PNG @2x extraites de `icons-cmm5/<slug>/sidebar_active/`). */
const CMM5 = import.meta.glob<string>("../cmm/icons-cmm5/*.png", { eager: true, query: "?url", import: "default" });
const cmm5Icon = (slug: string): string | undefined => CMM5[`../cmm/icons-cmm5/${slug}.png`];
/** Pictogrammes vectoriels CleanPeak (`src/app/icons/*.svg`) ; repli pour le pied. */
const SVG = import.meta.glob<string>("./icons/*.svg", { eager: true, query: "?url", import: "default" });
const svg = (name: string): string | undefined => SVG[`./icons/${name}.svg`];

interface Entry {
  key: string;
  /** Slug CMM 5 (sans extension) : `smart_care`, `junk_cleanup`… */
  cmm5?: string;
  /** Repli SVG CleanPeak si l'icône CMM 5 manque (footer). */
  svg?: string;
  route?: Route;
  /** Autres routes qui gardent l'entrée allumée. */
  also?: Route[];
  /** Couleur d'accent CMM 5 (dominante extraite du PNG sidebar_active). */
  accent?: string;
}

// Les 9 entrées sidebar CMM 5 (10 modules officiels moins Assistant).
// Accents extraits par sondage pixel des PNG (dominante hors noir/blanc/gris).
// Mapping route = meilleur équivalent CleanMyMac Windows :
//   smart_care → home (Smart Scan actuel ; agent D livre src/smart-care/SmartCareView)
//   junk_cleanup → cleanup           performance → startup (login/background items)
//   protection → security            applications → apps
//   organize → storage (LAOF)        space_lens / cloud_storage / toolbox : sans route réelle
const TOP: Entry = { key: "menu.cmm5.smartCare", cmm5: "smart_care", route: "home", accent: "#FC6CE4" };
const MODULES: Entry[] = [
  { key: "menu.cmm5.junkCleanup", cmm5: "junk_cleanup", route: "cleanup", accent: "#6CFC6C" },
  { key: "menu.cmm5.protection",  cmm5: "protection",  route: "security", accent: "#FC3C84" },
  { key: "menu.cmm5.performance", cmm5: "performance", route: "startup",  also: ["monitor"], accent: "#FCCC6C" },
  { key: "menu.cmm5.applications",cmm5: "applications",route: "apps",     accent: "#6CB4FC" },
  { key: "menu.cmm5.organize",    cmm5: "organize",    route: "storage",  accent: "#6CE4FC" },
  { key: "menu.cmm5.spaceLens",   cmm5: "space_lens",  accent: "#8454FC" },
  { key: "menu.cmm5.cloudStorage",cmm5: "cloud_storage", accent: "#3CB4FC" },
  { key: "menu.cmm5.toolbox",     cmm5: "toolbox",     accent: "#B454FC" },
];
const SETTINGS: Entry = { key: "menu.settings", svg: "reglages", route: "settings" };
/** Modules Windows absents de CMM 5 : rangés à côté des Réglages. */
const TOOLS: Entry[] = [
  { key: "menu.quarantine", svg: "quarantaine", route: "recovery" },
  { key: "menu.monitor", svg: "surveillance", route: "monitor" },
  { key: "menu.security", svg: "securite-windows", route: "security" },
];

const FALLBACK: Record<string, LucideIcon> = { quarantaine: Archive, surveillance: Activity, "securite-windows": ShieldCheck };

function Icon({ e }: { e: Entry }) {
  // Priorité : PNG CMM 5 (modules), sinon SVG CleanPeak (pied), sinon icône lucide.
  const png = e.cmm5 ? cmm5Icon(e.cmm5) : undefined;
  if (png) return <img className="cp-icon cp-icon-cmm" src={png} alt="" aria-hidden="true" draggable={false} />;
  const url = e.svg ? svg(e.svg) : undefined;
  if (url) return <img className="cp-icon" src={url} alt="" aria-hidden="true" draggable={false} />;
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
        <div className="cp-group cp-group-untitled" role="group">
          {MODULES.map((e) => (
            <Item key={e.key} e={e} t={t} />
          ))}
        </div>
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
