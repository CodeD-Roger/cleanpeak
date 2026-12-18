// Écrans réels des modules CMM 5 : accueil → analyse → cartes du kit presse → examen détaillé (vue
// Windows existante : Security, Startup, Apps, Storage). Aucune carte sans donnée réelle.

import { useState } from "react";
import { api } from "../../bridge/api";
import type {
  DuplicateReport,
  FileView,
  InstalledApp,
  SecurityStatus,
  StartupEntry,
  StorageLevel,
  StorageSummary,
  SystemPanel,
} from "../../bridge/types";
import { useStore, type Route } from "../../app/store";
import { useChrome } from "../../cmm5/chrome";
import { BULLET_ICONS, INTROS, type Cmm5Module } from "../../cmm5/modules";
import { ErrorNote, PageHead } from "../../components/ui";
import { useI18n } from "../../i18n";
import { formatBytes, formatNumber } from "../../lib/format";
import { Apps } from "../Apps";
import { securityLevel } from "../Home";
import { Duplicates, withoutFiles } from "../Duplicates";
import { Security } from "../Security";
import { Startup } from "../Startup";
import { Storage } from "../Storage";
import { Board, type BoardCard } from "./Board";
import { activeAntivirus, defenderPaused, filterApps, filterFiles, filterStartup, sum, type AppFilter, type FileFilter, type StartFilter } from "./facts";
import { LiveModule } from "./LiveModule";
import { SpaceLens } from "./SpaceLens";

export { ActivityView } from "./Activity";

const bullet = (m: Cmm5Module, i: number) => INTROS[m]?.bullets[i]?.icon;
/** Clé au singulier (`.one`) quand il n'y a qu'un élément. */
const pl = (key: string, n: number) => (n === 1 ? `${key}.one` : key);
const art = (name: string) => BULLET_ICONS(`${name}.png`);

export function ProtectionLive() {
  const { t, locale } = useI18n();
  const { info, demo } = useStore();
  const [error, open] = usePanel();
  const panel = { label: t("cm.live.open"), primary: true, disabled: !info.capabilities.panels || demo, onClick: () => open("windows_security") };
  return (
    <LiveModule<SecurityStatus>
      module="protection"
      hero="protection"
      available={info.capabilities.security}
      scanTitle={t("cm.live.pr.scanning")}
      load={() => api.securityStatus()}
      detail={(s, key) => <Security initial={s} scanNow={key === "scan-now"} />}
      alert={(s) => securityLevel(s) !== "ok"}
      results={(s, review) => {
        const level = securityLevel(s);
        const on = s.firewall.filter((f) => f.enabled === true).length;
        const av = activeAntivirus(s);
        const d = s.defender;
        const look = (id: string) => ({ label: t("cm.card.review"), onClick: () => review(id) });
        const cards: BoardCard[] = [
          {
            id: "av",
            title: av.length ? t("cm.live.pr.avOn", { name: av[0] }) : defenderPaused(s) ? t("cm.live.pr.avPaused") : s.antivirus.length ? t("cm.live.pr.avOff") : t("cm.live.pr.avUnknown"),
            text: t(av.length ? "cm.live.pr.avOnText" : defenderPaused(s) ? "cm.live.pr.avPausedText" : "cm.live.pr.avOffText"),
            icons: [bullet("protection", 1), bullet("protection", 0), bullet("protection", 2)],
            actions: [
              look("av"),
              // Antivirus tiers : Defender est en veille, on ouvre Sécurité Windows.
              d?.antivirus_enabled === true ? { label: t("security.scan"), primary: true, disabled: demo, onClick: () => review("scan-now") } : panel,
            ],
          },
          {
            id: "fw",
            title: s.firewall.length ? t("cm.live.pr.fw", { on, count: s.firewall.length }) : t("cm.live.pr.fwUnknown"),
            text: t("cm.live.pr.fwText"),
            icons: [bullet("protection", 1)],
            actions: [look("fw")],
          },
        ];
        if (d?.signature_age_days != null)
          cards.push({ id: "sig", title: t("cm.live.pr.sig", { days: d.signature_age_days }), icons: [art("malware-removal")], actions: [look("sig")] });
        if (d?.quick_scan_age_days != null)
          cards.push({ id: "scan", title: t("cm.live.pr.quick", { days: d.quick_scan_age_days }), icons: [art("quick-scan")], actions: [look("scan")] });
        return (
          <Board
            title={t(`cm.live.pr.${level}`)}
            action={{ label: t("cm.live.pr.all"), onClick: () => review("all") }}
            cards={cards}
            note={error ?? (s.errors.length ? t("cm.live.pr.partial", { count: formatNumber(s.errors.length, locale) }) : null)}
          />
        );
      }}
    />
  );
}

export function PerformanceLive() {
  const { t, locale } = useI18n();
  const { info, demo } = useStore();
  const [error, open] = usePanel();
  const panels = info.capabilities.panels && !demo;
  return (
    <LiveModule<StartupEntry[]>
      module="performance"
      hero="performance"
      available={info.capabilities.startup}
      scanTitle={t("cm.live.pf.scanning")}
      load={() => api.startupList()}
      detail={(l, key, update) => (
        <Startup
          initial={filterStartup(l, key as StartFilter)}
          onChange={(e) => update((all) => all.map((x) => (x.id === e.id ? e : x)))}
        />
      )}
      results={(l, review) => {
        const n = (f: StartFilter) => filterStartup(l, f).length;
        const card = (f: StartFilter, icons: (string | undefined)[], extra: BoardCard["actions"] = []): BoardCard => ({
          id: f,
          title: t(pl(`cm.live.pf.${f}`, n(f)), { count: formatNumber(n(f), locale) }),
          text: t(`cm.live.pf.${f}Text`),
          icons,
          actions: [{ label: t("cm.card.review"), onClick: () => review(f) }, ...extra],
        });
        return (
          <Board
            title={l.length ? t(pl("cm.live.pf.title", l.length), { count: formatNumber(l.length, locale) }) : t("cm.live.pf.none")}
            action={{ label: t("cm.live.pf.all"), onClick: () => review("all") }}
            note={error}
            cards={[
              card("on", [art("maintenance-tasks"), art("login-items"), art("launch-agents")], [
                { label: t("cm.live.manage"), primary: true, disabled: !panels, onClick: () => open("startup_apps") },
              ]),
              card("off", [art("login-items")]),
              card("common", [art("launch-agents")]),
            ]}
          />
        );
      }}
    />
  );
}

export function ApplicationsLive() {
  const { t, locale } = useI18n();
  const { info } = useStore();
  return (
    <LiveModule<InstalledApp[]>
      module="applications"
      hero="applications"
      available={info.capabilities.apps}
      scanTitle={t("cm.live.ap.scanning")}
      load={() => api.appsList()}
      detail={(l, key, update) => (
        <Apps
          initial={filterApps(l, key as AppFilter)}
          initialSort={key === "heavy" ? "size" : "name"}
          onRemoved={(id) => update((all) => all.filter((a) => a.id !== id))}
        />
      )}
      results={(l, review) => {
        const heavy = filterApps(l, "heavy");
        const size = formatBytes(sum(heavy.map((a) => a.estimated_size)), locale);
        const card = (f: AppFilter, icon: string): BoardCard | null => {
          const n = filterApps(l, f).length;
          return n === 0
            ? null
            : {
                id: f,
                title: t(pl(`cm.live.ap.${f}`, n), { count: formatNumber(n, locale) }),
                text: f === "recent" ? t("cm.live.ap.recentText") : undefined,
                icons: [art(icon)],
                actions: [{ label: t("cm.card.review"), onClick: () => review(f) }],
              };
        };
        const cards: (BoardCard | null)[] = [
          heavy.length === 0
            ? null
            : {
                id: "heavy",
                title: t(pl("cm.live.ap.heavy", heavy.length), { count: formatNumber(heavy.length, locale), size }),
                text: t("cm.live.ap.heavyText"),
                icons: [art("updater"), art("uninstaller"), art("app-leftovers")],
                actions: [
                  { label: t("cm.card.review"), onClick: () => review("heavy") },
                  { label: t("cm.live.uninstall"), primary: true, onClick: () => review("heavy") },
                ],
              },
          card("recent", "updater"),
          card("x86", "app-leftovers"),
          card("nopublisher", "uninstaller"),
        ];
        return (
          <Board
            title={t(pl("cm.live.ap.title", l.length), { count: formatNumber(l.length, locale) })}
            action={{ label: t("cm.live.ap.all"), onClick: () => review("all") }}
            cards={cards.filter((c) => c !== null)}
          />
        );
      }}
    />
  );
}

type Clutter = { summary: StorageSummary; files: FileView[]; level: StorageLevel };
type ClutterDups = Clutter & { dups: DuplicateReport | null };

/** Analyse du dossier personnel, en lecture seule : disponible sur les trois systèmes. */
function useHomeScan() {
  const { t, locale } = useI18n();
  return async (progress: (text: string) => void): Promise<Clutter | null> => {
    const un = await api.onStorageProgress(([count, bytes]) =>
      progress(t("storage.progress", { count: formatNumber(count, locale), size: formatBytes(bytes, locale) })),
    );
    try {
      const summary = await api.storageScan("home");
      if (!summary) return null;
      const [files, level] = await Promise.all([api.storageTopFiles(), api.storageLevel(summary.root_id)]);
      return { summary, files, level };
    } finally {
      un();
    }
  };
}

export function ClutterLive() {
  const { t, locale } = useI18n();
  const home = useHomeScan();
  const load = async (progress: (text: string) => void): Promise<ClutterDups | null> => {
    const d = await home(progress);
    // Arrêtée pendant la première passe : on ne lance pas la seconde.
    if (!d || d.summary.cancelled) return d && { ...d, dups: null };
    const un = await api.onDuplicatesProgress(([, bytes]) => progress(t("dup.progress", { size: formatBytes(bytes, locale) })));
    try {
      progress(t("dup.progress", { size: formatBytes(0, locale) }));
      return { ...d, dups: await api.duplicatesScan("home") };
    } finally {
      un();
    }
  };
  return (
    <LiveModule<ClutterDups>
      module="myclutter"
      hero="storage"
      available
      scanTitle={t("cm.live.mc.scanning")}
      load={load}
      stop={() => api.storageCancel()}
      detail={(d, key, update) => key === "dups" && d.dups ? (
        <Duplicates
          report={d.dups}
          onGone={(ids) => update((x) => (x.dups ? { ...x, dups: withoutFiles(x.dups, ids) } : x))}
        />
      ) : (
        <Storage
          onGone={(ids) => update((x) => ({ ...x, files: x.files.filter((f) => !ids.includes(f.id)) }))}
          initial={{ summary: d.summary, level: d.level, files: filterFiles(d.files, key as FileFilter) }}
          initialTab={key === "folder" ? "folders" : "files"}
          title={t("cm.mc.title")}
        />
      )}
      results={(d, review) => {
        const top = d.level.children[0];
        const card = (f: FileFilter, icons: string[], text?: string): BoardCard | null => {
          const l = filterFiles(d.files, f);
          if (l.length === 0) return null;
          const v = { count: formatNumber(l.length, locale), size: formatBytes(sum(l.map((x) => x.size)), locale) };
          return { id: f, title: t(f === "all" ? pl("cm.live.mc.all", l.length) : `cm.live.mc.${f}`, v), text, icons: icons.map(art), actions: [{ label: t("cm.card.review"), onClick: () => review(f) }] };
        };
        const cards: (BoardCard | null)[] = [
          card("all", ["downloads", "large-old-files", "similar-files"], t("cm.live.mc.allText")),
          top
            ? {
                id: "folder",
                title: t("cm.live.mc.folder", { name: top.name, size: formatBytes(top.size, locale) }),
                text: t("cm.live.mc.folderText"),
                icons: [art("review-large-folders")],
                actions: [{ label: t("cm.card.review"), onClick: () => review("folder") }],
              }
            : null,
          d.dups && d.dups.total_groups > 0
            ? {
                id: "dups",
                title: t(pl("cm.live.mc.dups", d.dups.total_groups), { count: formatNumber(d.dups.total_groups, locale), size: formatBytes(d.dups.wasted_bytes, locale) }),
                icons: [art("similar-files")],
                actions: [{ label: t("cm.card.review"), onClick: () => review("dups") }],
              }
            : null,
          card("old", ["large-old-files"]),
          card("archives", ["downloads"]) ?? card("videos", ["similar-files"]),
        ];
        const s = d.summary;
        return (
          <Board
            title={t("cm.live.mc.title", { count: formatNumber(s.files, locale), size: formatBytes(s.total_bytes, locale) })}
            action={{ label: t("cm.live.mc.review"), onClick: () => review("all") }}
            cards={cards.filter((c) => c !== null)}
            note={s.cancelled ? t("storage.cancelled") : d.dups?.cancelled ? t("dup.cancelled") : s.truncated || d.dups?.truncated ? t("storage.truncated") : d.dups?.total_groups === 0 ? t("dup.none") : null}
          />
        );
      }}
    />
  );
}

export function SpaceLensLive() {
  const { t } = useI18n();
  const load = useHomeScan();
  return (
    <LiveModule<Clutter>
      module="spacelens"
      hero="spacelens"
      available
      scanTitle={t("cm.live.sl.scanning")}
      load={load}
      stop={() => api.storageCancel()}
      results={(d) => <SpaceLens summary={d.summary} first={d.level} />}
    />
  );
}

/** Ouvre un panneau Windows ; l'échec est rendu en texte. */
function usePanel(): [string | null, (p: SystemPanel) => void] {
  const [error, setError] = useState<string | null>(null);
  return [
    error,
    (p) => {
      setError(null);
      api.openPanel(p).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    },
  ];
}

const IN_APP: { route: Route; key: string }[] = [
  { route: "spacelens", key: "cm.sl.title" },
  { route: "storage", key: "cm.mc.b1" },
  { route: "monitor", key: "menu.monitor" },
  { route: "recovery", key: "menu.quarantine" },
];
const PANELS: SystemPanel[] = ["storage_settings", "recycle_bin", "installed_apps", "startup_apps", "windows_security"];

/** « Mes outils » : raccourcis vers des fonctions existantes et vers les panneaux de Windows. */
export function ToolsView() {
  const { t } = useI18n();
  const { go, info, demo } = useStore();
  const [error, setError] = useState<unknown>(null);
  const panels = info.capabilities.panels && !demo;
  useChrome({ rail: true, bg: "results", title: t("menu.cmm5.toolbox") });
  return (
    <div className="wm mv-solo">
      <div className="page mv">
        <PageHead title={t("menu.cmm5.toolbox")} sub={t("cm.tools.subtitle")} />
        {error ? <ErrorNote error={error} /> : null}
        <h2 className="section-title">{t("cm.tools.inApp")}</h2>
        <div className="grid cols-3">
          {IN_APP.map((x) => (
            <button key={x.route} type="button" className="card wm-tool" onClick={() => go(x.route)}>
              {t(x.key)}
            </button>
          ))}
        </div>
        <h2 className="section-title">{t("cm.tools.windows")}</h2>
        {!panels && <p className="muted">{demo ? t("app.demo") : t("common.unsupportedOs")}</p>}
        <div className="grid cols-3">
          {PANELS.map((p) => (
            <button
              key={p}
              type="button"
              className="card wm-tool"
              disabled={!panels}
              onClick={() => {
                setError(null);
                api.openPanel(p).catch(setError);
              }}
            >
              {t(`cm.tools.${p}`)}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
