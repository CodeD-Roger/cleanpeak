// Menu latéral — Exercice 2 Phase 6 (identité « ardoise »).
// Structure et dimensions héritées de la reproduction CMM X (185 px, 15 modules, groupes
// Protection/Vitesse/Fichiers — docs/motion-design/ui-specs-complet.md). Icônes remplacées :
// les 15 pictogrammes duotone CleanPeak (src/app/icons-cleanpeak/, exercice 2.2) prennent la
// place des PNG 512×512 extraits de CleanMyMac. Les PNG CMM restent sur disque (src/cmm/icons/
// = code mort, règle CLAUDE.md « pas de suppression sans accord ») mais ne sont plus
// référencés. Icônes de pied (quarantaine, surveillance, sécurité) : src/app/icons/*.svg,
// hors scope 2.2.
//
// Les SVG CleanPeak utilisent currentColor pour l'encre (craie/encre) et var(--cp-cuivre-500)
// pour l'accent. On les inline (?raw + dangerouslySetInnerHTML) pour que ces variables
// héritent du style de l'item ; une balise <img> les isolerait et rendrait toutes les icônes
// grises.

import type { CSSProperties } from "react";
import { Activity, Archive, ShieldCheck, type LucideIcon } from "lucide-react";
import { useI18n, type T } from "../i18n";
import { useStore, type Route } from "./store";
import { useUpdate } from "./update";
import type { CleanPeakIconKey } from "./icons-cleanpeak";

/** Markup brut des 15 icônes CleanPeak (SVG duotone craie + cuivre, grille 24 px). Les clés
 *  sont des chemins relatifs résolus au build par Vite ; on expose un index par slug (nom de
 *  fichier) directement, sans passer par CLEANPEAK_ICONS (qui donne des data URL inutilisables
 *  pour un inline). */
const CP_RAW = import.meta.glob<string>("./icons-cleanpeak/*.svg", {
  eager: true,
  query: "?raw",
  import: "default",
});
const cpIcon = (slug: string): string | undefined => CP_RAW[`./icons-cleanpeak/${slug}.svg`];

/** Table clé i18n (menu.*) → slug de fichier. Même mapping que CLEANPEAK_ICONS, mais côté
 *  Sidebar on veut le slug (pour le markup inline), pas l'URL. */
const ICON_SLUG: Record<CleanPeakIconKey, string> = {
  "menu.smartScan":   "smart-scan",
  "menu.systemFiles": "fichiers-systeme",
  "menu.attachments": "pieces-jointes",
  "menu.photos":      "photos-inutiles",
  "menu.trash":       "corbeilles",
  "menu.largeFiles":  "fichiers-volumineux",
  "menu.threats":     "detection-menaces",
  "menu.privacy":     "confidentialite",
  "menu.maintenance": "maintenance",
  "menu.optimization":"optimisation",
  "menu.uninstall":   "desinstallation",
  "menu.updates":     "mises-a-jour",
  "menu.extensions":  "extensions",
  "menu.duplicates":  "doublons",
  "menu.shredder":    "broyeur",
};
/** Pictogrammes vectoriels CleanPeak legacy (`src/app/icons/*.svg`) utilisés pour le pied du
 *  menu (quarantaine, surveillance, sécurité Windows) et le logo. */
const SVG = import.meta.glob<string>("./icons/*.svg", { eager: true, query: "?url", import: "default" });
const svg = (name: string): string | undefined => SVG[`./icons/${name}.svg`];

interface Entry {
  key: string;
  /** Clé dans CLEANPEAK_ICONS (exercice 2.2) : identifie une des 15 icônes duotone. */
  icon?: CleanPeakIconKey;
  /** Repli SVG CleanPeak legacy (src/app/icons/) si pas d'icône identité. */
  svg?: string;
  /** Centre vertical du pictogramme dans design.png (dernier repli matriciel). */
  y?: number;
  /** Bord gauche du cadrage (défaut 34). */
  x?: number;
  route?: Route;
  /** Autres routes qui gardent l'entrée allumée (vue atteinte depuis ce module). */
  also?: Route[];
  /** Couleur d'accent du module (halo de sélection ; palette terre, src/modules/accents.ts). */
  accent?: string;
}

// Accent terre, piste (b) du manifeste § 8 : palette ardoise cohérente plutôt que iOS. Chaque
// clé reprend un token de identity.css §2.5 (cuivre | lagon | malachite | soufre | rouille).
// Détail dans src/modules/accents.ts ; dupliqué ici en littéral pour éviter un import cyclique
// (Sidebar lit l'entrée, pas la route).
const C = {
  cuivre: "var(--cp-cuivre-500)",   // principal : SmartScan, nettoyage
  lagon: "var(--cp-lagon-500)",     // info, extensions, liaisons
  malachite: "var(--cp-malachite-500)", // nature, maintenance, mises à jour
  soufre: "var(--cp-soufre-500)",   // avertissement, démarrage, désinstallation
  rouille: "var(--cp-rouille-500)", // alerte, menaces, corbeille
} as const;

const TOP: Entry = {
  key: "menu.smartScan",
  icon: "menu.smartScan",
  route: "home",
  accent: C.cuivre,
};
/** 15 modules — hérité de la reproduction CMM X : 1 Smart Scan, 5 Cleanup (sans titre),
 *  2 Protection, 2 Vitesse, 5 Fichiers. Un item sans `route` est annoncé « Bientôt disponible ». */
const GROUPS: { key?: string; items: Entry[] }[] = [
  {
    items: [
      { key: "menu.systemFiles",  icon: "menu.systemFiles",  route: "cleanup",     accent: C.cuivre },
      { key: "menu.attachments",  icon: "menu.attachments",  route: "attachments", accent: C.lagon },
      { key: "menu.photos",       icon: "menu.photos",       accent: C.soufre },
      { key: "menu.trash",        icon: "menu.trash",        route: "trash",       accent: C.rouille },
      { key: "menu.largeFiles",   icon: "menu.largeFiles",   route: "storage",     accent: C.soufre },
    ],
  },
  {
    key: "menu.groupProtection",
    items: [
      { key: "menu.threats",  icon: "menu.threats",  route: "threats", accent: C.rouille },
      { key: "menu.privacy",  icon: "menu.privacy",  route: "privacy", accent: C.lagon },
    ],
  },
  {
    key: "menu.groupSpeed",
    items: [
      { key: "menu.maintenance",  icon: "menu.maintenance",  route: "maintenance",  accent: C.malachite },
      // Aperçu en volume ; il mène aux programmes au démarrage (l'optimisation réelle d'aujourd'hui).
      { key: "menu.optimization", icon: "menu.optimization", route: "optimization", also: ["startup"], accent: C.malachite },
    ],
  },
  {
    key: "menu.groupFiles",
    items: [
      { key: "menu.uninstall",  icon: "menu.uninstall",  route: "apps", accent: C.soufre },
      { key: "menu.updates",    icon: "menu.updates",    accent: C.malachite },
      { key: "menu.extensions", icon: "menu.extensions", accent: C.lagon },
      { key: "menu.duplicates", icon: "menu.duplicates", accent: C.cuivre },
      { key: "menu.shredder",   icon: "menu.shredder",   accent: C.rouille },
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
  // Identité ardoise : les 15 icônes duotone CleanPeak sont inlines pour hériter de
  // `color: currentColor` (encre craie) et `var(--cp-cuivre-500)` (accent). Les icônes du pied
  // (quarantaine, surveillance, sécurité Windows) restent en <img> (hors scope 2.2) ; dernier
  // repli : lucide ou cadrage de la maquette CleanPeak-UI-01.
  const inline = e.icon ? cpIcon(ICON_SLUG[e.icon]) : undefined;
  if (inline) {
    return (
      <span
        className="cp-icon cp-icon-inline"
        aria-hidden="true"
        // L'HTML du SVG vient d'une constante au build, pas d'une entrée utilisateur.
        dangerouslySetInnerHTML={{ __html: inline }}
      />
    );
  }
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
