import { useIgnored, updateKey } from "./ignored";
import { expired } from "../app/analyses";
// Gestionnaire d'applications (démonstration, 11 min 22 s à 12 min 10 s) : plusieurs applications à la
// fois, désinstallées l'une après l'autre par leur propre désinstalleur ; l'état de chaque ligne est
// relu dans Windows. Puis les restes laissés derrière elles, jamais cochés d'avance.

import { useMemo, useState } from "react";
import { api } from "../bridge/api";
import type { AppRemoval, AppUpdate, AppUpdates, DeletionMode, InstalledApp } from "../bridge/types";
import { outcomeComplete } from "../app/scanHealth";
import { useStore } from "../app/store";
import { Manager, type MItem } from "../peak/Manager";
import type { Job } from "../peak/job";
import { BULLET_ICONS } from "../peak/modules";
import { Dialog, ErrorNote } from "../components/ui";
import { useI18n } from "../i18n";
import { formatBytes, formatInstallDate, formatNumber } from "../lib/format";
import { SkipList } from "./Cleanup";
import { cannotUpdate, remember, upgradeText } from "./updates";
import { filterApps, type AppFilter } from "./live/facts";

export interface Removed {
  name: string;
  removal: AppRemoval;
  at: number;
}
export const hasLeftovers = (r: AppRemoval) => r.scan_id !== null && r.leftovers.length + r.registry.length > 0;

const GROUPS: [AppFilter, string][] = [
  ["all", "uninstaller"],
  ["heavy", "uninstaller"],
  ["recent", "updater"],
  ["store", "uninstaller"],
  ["x86", "app-leftovers"],
  ["nopublisher", "app-leftovers"],
];
const icon = (n: string) => BULLET_ICONS(`${n}.png`);

export function AppsManager({
  apps,
  active,
  onActive,
  run,
  onRemoved,
}: {
  apps: InstalledApp[];
  active: AppFilter;
  onActive: (f: string) => void;
  run: (job: Job) => void;
  /** Application partie ; ses restes éventuels sont gardés pour la suite. */
  onRemoved: (id: string, r: Removed) => void;
}) {
  const { t, locale } = useI18n();
  const { demo } = useStore();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [ask, setAsk] = useState(false);
  const chosen = apps.filter((a) => picked.has(a.id));
  const groups = useMemo(() => GROUPS.map(([id, i]) => ({ id, i, n: filterApps(apps, id).length })).filter((g) => g.n > 0 || g.id === active), [apps, active]);
  const items: MItem[] = filterApps(apps, active).map((a) => ({
    id: a.id,
    name: a.name,
    sub: [a.publisher, a.version && `v${a.version}`, t(`apps.scope.${a.source}`)].filter(Boolean).join(" · "),
    icon: icon("uninstaller"),
    size: a.estimated_size,
    note: formatInstallDate(a.install_date, locale) ?? undefined,
    blocked: a.uninstall_blocked ?? undefined,
    label: t("mg.pick", { name: a.name }),
  }));

  const uninstall = () => {
    setAsk(false);
    const n = chosen.length;
    run({
      title: t("cm.ap.run"),
      text: t("cm.ap.runText"),
      history: t("exec.history", { module: t("menu.peak.applications") }),
      rows: chosen.map((a) => ({ id: a.id, label: a.name, icon: icon("uninstaller"), detail: a.estimated_size != null ? formatBytes(a.estimated_size, locale) : undefined })),
      stop: () => {},
      go: async ({ set, stopped }) => {
        const gone: Removed[] = [];
        const problems: string[] = [];
        for (const a of chosen) {
          if (stopped()) {
            set(a.id, "skip");
            continue;
          }
          set(a.id, "run");
          try {
            const removal = await api.appUninstall(a.id);
            set(a.id, removal.removed ? "ok" : "skip");
            if (removal.leftovers_error) problems.push(`${a.name} : ${t("left.error", { message: removal.leftovers_error })}`);
            if (!removal.removed) continue;
            const r = { name: a.name, removal, at: Date.now() };
            gone.push(r);
            onRemoved(a.id, r);
          } catch (e) {
            set(a.id, "fail");
            problems.push(`${a.name} : ${e instanceof Error ? e.message : String(e)}`);
          }
        }
        const left = gone.filter((r) => hasLeftovers(r.removal)).length;
        const ok = gone.length === n;
        return {
          ok,
          title: n === 1 ? t(ok ? "apps.removed" : "cm.ap.partial", { name: chosen[0]!.name, done: 0, count: 1 }) : ok ? t("cm.ap.done", { count: formatNumber(n, locale) }) : t("cm.ap.partial", { done: gone.length, count: n }),
          text: (
            <>
              {!ok && <p>{t("cm.ap.partialText")}</p>}
              {ok && problems.length === 0 && <p>{t(left ? "cm.ap.found" : "left.clean")}</p>}
              {problems.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </>
          ),
          next: left ? { label: t("cm.ap.review", { count: left }), key: "leftovers" } : undefined,
        };
      },
    });
  };
  const one = chosen.length === 1 ? chosen[0]! : null;
  return (
    <>
      <Manager
        title={t(`cm.ap.${active}`)}
        text={t("apps.subtitle")}
        groups={{
          title: t("cm.ap.mgr"),
          text: t("apps.sizeNote"),
          active,
          onActive,
          list: groups.map((g) => ({ id: g.id, name: t(`cm.ap.${g.id}`), icon: icon(g.i), badge: formatNumber(g.n, locale) })),
        }}
        items={items}
        sorts={active === "all" || active === "nopublisher" ? ["name", "size"] : ["size", "name"]}
        selected={picked}
        onSelected={setPicked}
        action={{ label: t("cm.live.uninstall"), onClick: () => setAsk(true), disabled: demo || chosen.length === 0, reason: demo ? t("app.demo") : undefined }}
      />
      {ask && (
        <Dialog
          title={one ? t("apps.askTitle", { name: one.name }) : t("cm.ap.askMany", { count: chosen.length })}
          onClose={() => setAsk(false)}
          actions={
            <>
              <button className="btn" onClick={() => setAsk(false)}>
                {t("common.cancel")}
              </button>
              <button className="btn danger" onClick={uninstall}>
                {t("cm.live.uninstall")}
              </button>
            </>
          }
        >
          <p>{t(one ? (one.source === "store" ? "apps.askStore" : "apps.askBody") : "cm.ap.askManyBody")}</p>
          <p>{t("apps.askClose")}</p>
          {!one && <p>{chosen.map((a) => a.name).join(", ")}</p>}
        </Dialog>
      )}
    </>
  );
}

/** Mises à jour proposées par winget, installées l'une après l'autre. Rien n'est coché d'avance : une mise
 *  à jour peut fermer l'application concernée. */
export function UpdatesManager({ data, run, onUpdated }: { data: AppUpdates; run: (job: Job) => void; onUpdated: (id: string) => void }) {
  const { t, locale } = useI18n();
  const { demo } = useStore();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const ignored = useIgnored();
  const updates = data.list.filter(u => !ignored.has("applications", updateKey(u)));
  const chosen = updates.filter(u => picked.has(u.id) && !cannotUpdate(u));
  const update = (chosen: AppUpdate[]) =>
    run({
      title: t("cm.up.run"),
      text: t("cm.up.runText"),
      history: t("exec.history", { module: t("cm.up.title") }),
      rows: chosen.map((u) => ({ id: u.id, label: u.name, icon: icon("updater"), detail: u.available })),
      stop: () => {},
      go: async ({ set, stopped }) => {
        const problems: string[] = [];
        let done = 0;
        let reboot = false;
        for (const u of chosen) {
          if (stopped()) {
            set(u.id, "skip");
            continue;
          }
          set(u.id, "run");
          try {
            const r = await api.appUpdate(u.id);
            set(u.id, r.ok ? "ok" : "fail");
            if (r.ok) {
              done++;
              reboot ||= r.detail === "reboot";
              onUpdated(u.id);
            } else {
              remember(u, r);
              problems.push(`${u.name} : ${upgradeText(t, r)}`);
            }
          } catch (e) {
            set(u.id, "fail");
            problems.push(`${u.name} : ${e instanceof Error ? e.message : String(e)}`);
          }
        }
        const ok = done === chosen.length;
        return {
          ok,
          title: t(ok ? "cm.up.done" : "cm.up.partial", { done: formatNumber(done, locale), count: formatNumber(chosen.length, locale) }),
          text: (
            <>
              {reboot && <p>{t("cm.up.o.reboot")}</p>}
              {problems.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </>
          ),
        };
      },
    });
  return (
    <Manager
      title={t("cm.up.title")}
      text={t("cm.up.text")}
      onIgnore={demo ? undefined : rows => {
        const ids = new Set(rows.map(x => x.id));
        ignored.add("applications", updates.filter(u => ids.has(u.id)).map(u => ({key:updateKey(u), label:u.name + " · " + u.available})));
        setPicked(new Set([...picked].filter(id => !ids.has(id))));
      }}
      items={updates.map((u) => ({ id: u.id, name: u.name, sub: cannotUpdate(u) ? t("cm.up.blocked") : u.id, blocked: cannotUpdate(u) ? t("cm.up.blocked") : undefined, icon: icon("updater"), note: `${u.version} → ${u.available}`, label: t("mg.pick", { name: u.name }) }))}
      sorts={["name"]}
      selected={picked}
      onSelected={setPicked}
      allAction={{
        label: (n) => t("cm.up.all", { count: formatNumber(n, locale) }),
        onClick: (ids) => update(updates.filter((u) => ids.includes(u.id))),
        disabled: demo,
        reason: t("app.demo"),
      }}
      empty={t("cm.up.none")}
      head={ignored.error ? <ErrorNote error={ignored.error} /> : data.unreadable > 0 ? <ErrorNote error={new Error(t("cm.up.unreadable", { count: data.unreadable }))} /> : undefined}
      action={{ label: t("cm.up.go"), onClick: () => update(chosen), disabled: demo || chosen.length === 0, reason: demo ? t("app.demo") : undefined }}
    />
  );
}

/** Restes des applications désinstallées pendant cette analyse, une ligne dépliable par application. */
export function LeftoversManager({ removed, run, onClean }: { removed: Removed[]; run: (job: Job) => void; onClean: (scanIds: string[]) => void }) {
  const { t, locale } = useI18n();
  const { freshDeletionMode, analyses } = useStore();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<DeletionMode | null>(null);
  const [error, setError] = useState<unknown>(null);
  const list = removed.filter((r) => hasLeftovers(r.removal));
  const items: MItem[] = list.map(({ name, removal: r }) => ({
    id: r.scan_id!,
    name: t("left.title", { name }),
    size: r.leftovers.reduce((a, l) => a + l.bytes, 0),
    icon: icon("app-leftovers"),
    children: [
      ...r.leftovers.map((l) => ({ id: `${r.scan_id}|f|${l.id}`, name: l.display_path, size: l.bytes, note: t(l.files === 1 ? "common.file" : "common.files", { count: formatNumber(l.files, locale) }) })),
      ...r.registry.map((k, i) => ({ id: `${r.scan_id}|r|${i}`, name: `HKCU\\Software\\${k}`, note: t("left.registry") })),
    ],
  }));
  const of = (r: AppRemoval, kind: "f" | "r") => [...picked].filter((x) => x.startsWith(`${r.scan_id}|${kind}|`)).map((x) => Number(x.split("|")[2])).sort((a, b) => a - b);
  const files = list.some((r) => of(r.removal, "f").length > 0);
  const keys = list.some((r) => of(r.removal, "r").length > 0);
  const size = formatBytes(list.reduce((a, { removal: r }) => a + r.leftovers.filter((l) => of(r, "f").includes(l.id)).reduce((b, l) => b + l.bytes, 0), 0), locale);

  const clean = (m: DeletionMode) => {
    setMode(null);
    const todo = list.map(({ name, removal, at }) => ({ name, at, id: removal.scan_id!, f: of(removal, "f"), r: of(removal, "r") })).filter((x) => x.f.length + x.r.length > 0);
    run({
      title: t("left.running"),
      history: t("exec.history", { module: t("left.manager") }),
      rows: todo.map((x) => ({ id: x.id, label: x.name, icon: icon("app-leftovers") })),
      go: async ({ set }) => {
        const notes: React.ReactNode[] = [];
        let ok = true;
        for (const x of todo) {
          set(x.id, "run");
          try {
            if (expired(x.at)) throw new Error(t("cm.sc.runDisabledExpired"));
            const d = await api.leftoversClean(x.id, x.f, x.r, m);
            const good = (!d.outcome || outcomeComplete(d.outcome)) && d.registry_failed.length === 0;
            ok &&= good;
            set(x.id, good ? "ok" : "skip");
            const o = d.outcome;
            notes.push(
              <div key={x.id}>
                {o && <p>{t(`left.done.${o.mode}`, { count: formatNumber(o.moved, locale), size: formatBytes(o.bytes_moved, locale) })}</p>}
                {o && <SkipList skipped={o.skipped} t={t} />}
                {o?.warning && <p>{o.warning}</p>}
                {d.registry_removed > 0 && <p>{t("left.registryDone", { count: d.registry_removed })}</p>}
                {d.registry_failed.map((f) => (
                  <p key={f}>{f}</p>
                ))}
              </div>,
            );
          } catch (e) {
            ok = false;
            set(x.id, "fail");
            notes.push(<p key={x.id}>{`${x.name} : ${e instanceof Error ? e.message : String(e)}`}</p>);
          }
        }
        // Une recherche de restes ne sert qu'une fois côté moteur : elle quitte la liste.
        analyses.refreshHistory(true);
        onClean(todo.map((x) => x.id));
        return { ok, title: t(ok ? "left.doneTitle" : "left.partialTitle"), text: notes };
      },
    });
  };
  return (
    <>
      <Manager
        title={t("left.manager")}
        text={t("left.hint")}
        items={items}
        selected={picked}
        onSelected={setPicked}
        empty={t("left.clean")}
        head={error ? <ErrorNote error={error} /> : undefined}
        action={{
          label: t("left.go"),
          disabled: picked.size === 0,
          onClick: () => {
            setError(null);
            freshDeletionMode().then(setMode).catch(setError);
          },
        }}
      />
      {mode && (
        <Dialog
          title={t("left.askTitle", { count: picked.size, size })}
          onClose={() => setMode(null)}
          actions={
            <>
              <button className="btn" onClick={() => setMode(null)}>
                {t("common.cancel")}
              </button>
              <button className="btn danger" onClick={() => clean(mode)}>
                {t("left.go")}
              </button>
            </>
          }
        >
          {files && (
            <>
              <p>{t("left.askBody")}</p>
              <p>
                <strong>{t(`settings.deletion.${mode}`)}</strong> : {t(`settings.deletion.${mode}.hint`)}
              </p>
            </>
          )}
          {keys && <p>{t("left.askRegistry")}</p>}
        </Dialog>
      )}
    </>
  );
}
