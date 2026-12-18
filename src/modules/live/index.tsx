// Écrans réels des modules CMM 5 : accueil → analyse → cartes du kit presse → examen détaillé (vue
// Windows existante : Security, Startup, Apps, Storage). Aucune carte sans donnée réelle.

import { useRef, useState } from "react";
import { api } from "../../bridge/api";
import type {
  DuplicateReport,
  FileView,
  InstalledApp,
  StorageLevel,
  StorageSummary,
  SystemPanel,
} from "../../bridge/types";
import { useStore, type Route } from "../../app/store";
import { useChrome } from "../../cmm5/chrome";
import { BULLET_ICONS } from "../../cmm5/modules";
import { ErrorNote, PageHead } from "../../components/ui";
import { useI18n } from "../../i18n";
import { formatBytes, formatNumber } from "../../lib/format";
import { AppsManager, hasLeftovers, LeftoversManager, type Removed } from "../AppsManager";
import { useFolder, type FolderTarget } from "./folder";
import { ClutterManager, withoutFiles } from "../ClutterManager";
import { maintenanceJob, PerformanceManager, recommended, type PerformanceData } from "../PerformanceManager";
import { Storage } from "../Storage";
import { Board, type BoardCard } from "./Board";
import { filterApps, filterFiles, filterStartup, sum, type AppFilter, type FileFilter } from "./facts";
import { LiveModule } from "./LiveModule";
import { SpaceLens } from "./SpaceLens";

export { ActivityView } from "./Activity";
export { ProtectionLive } from "../moonlock";

/** Clé au singulier (`.one`) quand il n'y a qu'un élément. */
const pl = (key: string, n: number) => (n === 1 ? `${key}.one` : key);
const art = (name: string) => BULLET_ICONS(`${name}.png`);

export function PerformanceLive() {
  const { t, locale } = useI18n();
  const { info, demo } = useStore();
  const [error, open] = usePanel();
  const panels = info.capabilities.panels && !demo;
  return (
    <LiveModule<PerformanceData>
      module="performance"
      hero="performance"
      available={info.capabilities.startup}
      scanTitle={t("cm.live.pf.scanning")}
      load={async () => {
        // Les tâches sont un complément : leur échec s'affiche, il n'efface pas les éléments d'ouverture.
        const tasks = api.maintenanceList().then(
          (l) => ({ tasks: l, tasksError: null }),
          (e: unknown) => ({ tasks: [], tasksError: e instanceof Error ? e.message : String(e) }),
        );
        const entries = await api.startupList();
        return { entries, ...(await tasks) };
      }}
      detail={(d, key, update, ctl) => (
        <PerformanceManager
          data={d}
          active={key}
          onActive={ctl.show}
          run={ctl.run}
          onChange={(e) => update((x) => ({ ...x, entries: x.entries.map((y) => (y.id === e.id ? e : y)) }))}
        />
      )}
      results={(d, review, _, run) => {
        const l = d.entries;
        const usable = d.tasks.filter((x) => x.available);
        const on = filterStartup(l, "on").length;
        const common = filterStartup(l, "common").length;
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

type AppsData = { apps: InstalledApp[]; removed: Removed[] };

export function ApplicationsLive() {
  const { t, locale } = useI18n();
  const { info } = useStore();
  return (
    <LiveModule<AppsData>
      module="applications"
      hero="applications"
      available={info.capabilities.apps}
      scanTitle={t("cm.live.ap.scanning")}
      load={async () => ({ apps: await api.appsList(), removed: [] })}
      detail={(d, key, update, ctl) => key === "leftovers" ? (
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
          onRemoved={(id, r) => update((x) => ({ apps: x.apps.filter((a) => a.id !== id), removed: hasLeftovers(r.removal) ? [...x.removed, r] : x.removed }))}
        />
      )}
      results={({ apps: l, removed }, review) => {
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

/** Analyse du dossier choisi, en lecture seule : disponible sur les trois systèmes. */
function useHomeScan(target: FolderTarget) {
  const { t, locale } = useI18n();
  return async (progress: (text: string) => void): Promise<Clutter | null> => {
    const un = await api.onStorageProgress(([count, bytes]) =>
      progress(t("storage.progress", { count: formatNumber(count, locale), size: formatBytes(bytes, locale) })),
    );
    try {
      const summary = await api.storageScan(target);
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
  const { target, menu } = useFolder();
  const home = useHomeScan(target);
  const stopped = useRef(false);
  const load = async (progress: (text: string) => void, show: (d: ClutterDups) => void): Promise<ClutterDups | null> => {
    stopped.current = false;
    const d = await home(progress);
    // Arrêtée pendant la première passe : on ne lance pas la seconde.
    if (stopped.current && d) return { ...d, summary: { ...d.summary, cancelled: true }, dups: null };
    if (!d || d.summary.cancelled) return d && { ...d, dups: null };
    // Gros fichiers et dossiers sont déjà lus : ils s'affichent pendant la recherche des doublons.
    show({ ...d, dups: null });
    const un = await api.onDuplicatesProgress(([, bytes]) => progress(t("dup.progress", { size: formatBytes(bytes, locale) })));
    try {
      if (stopped.current) return { ...d, summary: { ...d.summary, cancelled: true }, dups: null };
      progress(t("dup.progress", { size: formatBytes(0, locale) }));
      return { ...d, dups: await api.duplicatesScan(target) };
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
      intro={menu}
      load={load}
      stop={() => {
        stopped.current = true;
        return api.storageCancel();
      }}
      detail={(d, key, update, ctl) => key === "folder" ? (
        <div className="wm cm-sheet" data-sheet>
          <Storage
            onGone={(ids) => update((x) => ({ ...x, files: x.files.filter((f) => !ids.includes(f.id)) }))}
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
          active={key}
          onActive={ctl.show}
          run={ctl.run}
          onGone={(source, ids) =>
            update((x) =>
              source === "largest"
                ? { ...x, files: x.files.filter((f) => !ids.includes(f.id)) }
                : { ...x, dups: x.dups && withoutFiles(x.dups, ids) },
            )
          }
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
  const { target, menu } = useFolder();
  const load = useHomeScan(target);
  return (
    <LiveModule<Clutter>
      module="spacelens"
      hero="spacelens"
      available
      scanTitle={t("cm.live.sl.scanning")}
      intro={menu}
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
