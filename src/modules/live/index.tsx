// Écrans réels des modules modèle : accueil → analyse → cartes du kit presse → examen détaillé (vue
// Windows existante : Security, Startup, Apps, Storage). Aucune carte sans donnée réelle.

import { useEffect, useState } from "react";
import { api } from "../../bridge/api";
import { applications, clutter, performanceData, tree } from "./loaders";
import { useAnalysis, type AppsData, type Tree, type ClutterDups } from "../../app/analyses";
import type { SystemPanel } from "../../bridge/types";
import { useStore, type Route } from "../../app/store";
import { useChrome } from "../../peak/chrome";
import { BULLET_ICONS } from "../../peak/modules";
import { ErrorNote, PageHead } from "../../components/ui";
import { useI18n } from "../../i18n";
import { formatBytes, formatNumber } from "../../lib/format";
import { AppsManager, hasLeftovers, LeftoversManager, UpdatesManager } from "../AppsManager";
import { useFolder } from "./folder";
import { adjustedLevel, afterGone, afterTrash } from "./storageChanges";
import { ClutterManager, type ClutterSource } from "../ClutterManager";
import { maintenanceJob, PerformanceManager, recommended, type PerformanceData } from "../PerformanceManager";
import { Storage } from "../Storage";
import { Board, type BoardCard } from "./Board";
import { brokenStartup, filterApps, filterFiles, filterStartup, sum, type AppFilter, type FileFilter } from "./facts";
import { LiveModule } from "./LiveModule";
import { SpaceLens } from "./SpaceLens";

export { ActivityView } from "./Activity";
export { ProtectionLive } from "../moonlock";

/** Clé au singulier (`.one`) quand il n'y a qu'un élément. */
const pl = (key: string, n: number) => (n === 1 ? `${key}.one` : key);
const art = (name: string) => BULLET_ICONS(`${name}.png`);

export function PerformanceLive() {
  const { t, locale } = useI18n();
  const { info, demo, analyses } = useStore();
  const performance = useAnalysis(analyses.performance);
  const [error, open] = usePanel();
  const panels = info.capabilities.panels && !demo;
  return (
    <LiveModule<PerformanceData>
      module="performance"
      hero="performance"
      available={info.capabilities.startup}
      scanTitle={t("cm.live.pf.scanning")}
      entry={analyses.performance}
      load={performanceData(analyses, performance.s === "results")}
      detail={(d, key, _, ctl) => (
        <PerformanceManager
          data={d}
          active={key}
          onActive={ctl.show}
          run={ctl.run}
          onChange={(e) => {
            const change = (entries: PerformanceData["entries"]) => entries.map((y) => y.id === e.id ? e : y);
            if (e.source === "task") analyses.performance.update((x) => ({ ...x, background: change(x.background ?? []) }));
            else analyses.startup.update(change);
          }}
        />
      )}
      results={(d, review, _, run) => {
        const l = d.entries;
        const usable = d.tasks.filter((x) => x.available);
        const on = filterStartup(l, "on").length;
        const common = filterStartup(l, "common").length;
        const background = d.background?.length ?? 0;
        const broken = brokenStartup([...l, ...(d.background ?? [])]).length;
        const cards: (BoardCard | null)[] = [
          usable.length === 0
            ? null
            : {
                id: "tasks",
                title: t(pl("cm.pf.card", usable.length), { count: usable.length }),
                text: t("cm.pf.cardText"),
                icons: [art("system-tuneup"), art("maintenance-tasks"), art("quick-scan")],
                actions: [
                  { label: t("cm.card.review"), onClick: () => review("tasks") },
                  { label: t("cm.pf.runAll"), primary: true, disabled: demo || recommended(d.tasks).length === 0, onClick: () => run("tasks", maintenanceJob(t, recommended(d.tasks))) },
                ],
              },
          broken === 0
            ? null
            : {
                id: "broken",
                title: t(pl("cm.live.pf.broken", broken), { count: formatNumber(broken, locale) }),
                text: t("cm.live.pf.brokenText"),
                icons: [art("login-items")],
                actions: [{ label: t("cm.card.review"), onClick: () => review("broken") }],
              },
          {
            id: "user",
            title: t(pl("cm.live.pf.on", on), { count: formatNumber(on, locale) }),
            text: t("cm.live.pf.onText"),
            icons: [art("login-items")],
            actions: [
              { label: t("cm.live.manage"), disabled: !panels, onClick: () => open("startup_apps") },
              { label: t("cm.card.review"), onClick: () => review("user") },
            ],
          },
          background === 0
            ? null
            : {
                id: "background",
                title: t(pl("cm.live.pf.background", background), { count: formatNumber(background, locale) }),
                text: t("cm.live.pf.backgroundText"),
                icons: [art("launch-agents")],
                actions: [{ label: t("cm.card.review"), onClick: () => review("background") }],
              },
          {
            id: "common",
            title: t(pl("cm.live.pf.common", common), { count: formatNumber(common, locale) }),
            text: t("cm.live.pf.commonText"),
            icons: [art("launch-agents")],
            actions: [{ label: t("cm.card.review"), onClick: () => review("common") }],
          },
        ];
        return (
          <Board
            title={l.length ? t(pl("cm.live.pf.title", l.length), { count: formatNumber(l.length, locale) }) : t("cm.live.pf.none")}
            action={{ label: t("cm.live.pf.all"), onClick: () => review("user") }}
            note={error ?? (d.tasksError ? t("cm.pf.error", { message: d.tasksError }) : null)}
            cards={cards.filter((c) => c !== null)}
          />
        );
      }}
    />
  );
}

export function ApplicationsLive() {
  const { t, locale } = useI18n();
  const { info, analyses } = useStore();
  const listed = useAnalysis(analyses.applications).s === "results";
  const updates = useAnalysis(analyses.updates);
  // winget interroge Microsoft et peut prendre une minute : lu après les applications, sans les retarder.
  useEffect(() => {
    if (listed && analyses.updates.snapshot().s === "intro") analyses.updates.start(api.appUpdates);
  }, [listed, analyses]);
  const found = updates.s === "results" ? updates.data : null;
  return (
    <LiveModule<AppsData>
      module="applications"
      hero="applications"
      available={info.capabilities.apps}
      scanTitle={t("cm.live.ap.scanning")}
      entry={analyses.applications}
      load={applications}
      detail={(d, key, update, ctl) => key === "updates" && found ? (
        <UpdatesManager data={found} run={ctl.run} onUpdated={(id) => analyses.updates.update((u) => ({ ...u, list: u.list.filter((x) => x.id !== id) }))} />
      ) : key === "leftovers" ? (
        <LeftoversManager
          removed={d.removed}
          run={ctl.run}
          onClean={(ids) => update((x) => ({ ...x, removed: x.removed.filter((r) => !ids.includes(r.removal.scan_id ?? "")) }))}
        />
      ) : (
        <AppsManager
          apps={d.apps}
          active={key as AppFilter}
          onActive={ctl.show}
          run={ctl.run}
          onRemoved={(id, r) => update((x) => ({ ...x, apps: x.apps.filter((a) => a.id !== id), removed: hasLeftovers(r.removal) ? [...x.removed, r].slice(-100) : x.removed }))}
        />
      )}
      results={({ apps: l, removed, storeError }, review) => {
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
          removed.length > 0
            ? {
                id: "leftovers",
                title: t("left.manager"),
                text: t("cm.ap.found"),
                icons: [art("app-leftovers")],
                actions: [{ label: t("cm.card.review"), onClick: () => review("leftovers") }],
              }
            : null,
          found && found.list.length > 0
            ? {
                id: "updates",
                title: t(pl("cm.live.ap.updates", found.list.length), { count: formatNumber(found.list.length, locale) }),
                text: t("cm.live.ap.updatesText"),
                icons: [art("updater")],
                actions: [{ label: t("cm.card.review"), onClick: () => review("updates") }],
              }
            : null,
          card("recent", "updater"),
          card("store", "uninstaller"),
          card("x86", "app-leftovers"),
          card("nopublisher", "uninstaller"),
        ];
        return (
          <Board
            title={t(pl("cm.live.ap.title", l.length), { count: formatNumber(l.length, locale) })}
            action={{ label: t("cm.live.ap.all"), onClick: () => review("all") }}
            cards={cards.filter((c) => c !== null)}
            note={
              [
                storeError && t("cm.up.storeError", { message: storeError }),
                updates.s === "scanning" && t("cm.up.searching"),
                updates.s === "error" && t("cm.up.error", { message: updates.error instanceof Error ? updates.error.message : String(updates.error) }),
                found && !found.supported && t("cm.up.unsupported"),
              ]
                .filter(Boolean)
                .join(" ") || null
            }
          />
        );
      }}
    />
  );
}

export function ClutterLive() {
  const { t, locale } = useI18n();
  const { analyses } = useStore();
  const { target, menu } = useFolder();
  const current = useAnalysis(analyses.myclutter);
  const { load, stop } = clutter(analyses, target, t, locale, current.s === "results");
  const gone = (source: ClutterSource, ids: number[]) => {
    if (!ids.length || current.s !== "results" || current.data !== analyses.myclutter.data) return;
    const next = afterTrash(current.data, source, ids);
    analyses.myclutter.update(() => next);
    analyses.spacelens.update(d => d.summary.scan_id === next.summary.scan_id
      ? { ...d, summary: next.summary, files: next.files, gone: next.gone } : d);
    analyses.refreshHistory(true);
  };
  return (
    <LiveModule<ClutterDups>
      module="myclutter"
      hero="storage"
      available
      scanTitle={t("cm.live.mc.scanning")}
      intro={menu}
      entry={analyses.myclutter}
      load={load}
      stop={stop}
      detail={(d, key, _, ctl) => key === "folder" ? (
        <div className="wm cm-sheet" data-sheet>
          <Storage
            onGone={(ids) => gone("largest", ids)}
            gone={d.gone}
            initial={{ summary: d.summary, level: d.level, files: d.files }}
            initialTab="folders"
            title={t("cm.mc.title")}
          />
        </div>
      ) : (
        <ClutterManager
          scanId={d.summary.scan_id}
          files={d.files}
          dups={d.dups}
          similar={d.similar}
          downloads={d.downloads}
          active={key}
          onActive={ctl.show}
          run={ctl.run}
          onGone={gone}
        />
      )}
      results={(d, review) => {
        const top = adjustedLevel(d.level, d.gone ?? []).children[0];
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
          d.similar && d.similar.total_groups > 0
            ? {
                id: "similar",
                title: t(pl("cm.live.mc.similar", d.similar.total_groups), { count: formatNumber(d.similar.total_groups, locale) }),
                text: t("cm.live.mc.similarText"),
                icons: [art("similar-files")],
                actions: [{ label: t("cm.card.review"), onClick: () => review("similar") }],
              }
            : null,
          d.downloads && d.downloads.files.length > 0
            ? {
                id: "downloads",
                title: t("cm.live.mc.downloads", { size: formatBytes(sum(d.downloads.files.map((f) => f.size)), locale) }),
                text: t("cm.live.mc.downloadsText"),
                icons: [art("downloads")],
                actions: [{ label: t("cm.card.review"), onClick: () => review("downloads") }],
              }
            : null,
          card("old", ["large-old-files"]),
          card("archives", ["downloads"]) ?? card("videos", ["similar-files"]),
        ];
        const s = d.summary;
        return (
          <Board
            title={t(analyses.target === "picked" ? "cm.live.mc.picked" : "cm.live.mc.title", { folder: s.root_display.split(/[\\/]/).pop() || s.root_display, count: formatNumber(s.files, locale), size: formatBytes(s.total_bytes, locale) })}
            action={{ label: t("cm.live.mc.review"), onClick: () => review("all") }}
            cards={cards.filter((c) => c !== null)}
            note={s.cancelled ? t("storage.cancelled") : d.downloadsError ? t("cm.mc.downloadsError", { message: d.downloadsError }) : d.dups?.cancelled ? t("dup.cancelled") : d.similar?.cancelled ? t("sim.cancelled") : s.truncated || d.dups?.truncated ? t("storage.truncated") : d.dups?.total_groups === 0 ? t("dup.none") : null}
          />
        );
      }}
    />
  );
}

export function SpaceLensLive() {
  const { t, locale } = useI18n();
  const { analyses } = useStore();
  const { target, menu } = useFolder();
  const clutterPhase = useAnalysis(analyses.myclutter);
  return (
    <LiveModule<Tree>
      entry={analyses.spacelens}
      restartBlocked={clutterPhase.s === "scanning"}
      module="spacelens"
      hero="spacelens"
      available
      scanTitle={t("cm.live.sl.scanning")}
      intro={menu}
      load={tree(analyses, target, t, locale)}
      stop={api.storageCancel}
      results={(d) => (
        <SpaceLens
          gone={d.gone}
          summary={d.summary}
          first={d.level}
          onGone={(files) => {
            const id = d.summary.scan_id;
            analyses.spacelens.update((x) => (x.summary.scan_id === id ? afterGone(x, files) : x));
            analyses.myclutter.update((x) => (x.summary.scan_id === id ? afterGone(x, files) : x));
            analyses.refreshHistory(true);
          }}
        />
      )}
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
const PANELS: SystemPanel[] = ["storage_settings", "recycle_bin", "installed_apps", "startup_apps", "windows_security", "windows_update"];

/** « Mes outils » : raccourcis vers des fonctions existantes et vers les panneaux de Windows. */
export function ToolsView() {
  const { t } = useI18n();
  const { go, info, demo } = useStore();
  const [error, setError] = useState<unknown>(null);
  const panels = info.capabilities.panels && !demo;
  useChrome({ rail: true, bg: "results", title: t("menu.peak.toolbox") });
  return (
    <div className="wm mv-solo">
      <div className="page mv">
        <PageHead title={t("menu.peak.toolbox")} sub={t("cm.tools.subtitle")} />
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
