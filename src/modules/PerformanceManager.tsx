// Gestionnaire Performances (démonstration, 8 min 46 s à 9 min 50 s) : tâches d'entretien de Windows,
// puis éléments lancés au démarrage. Une tâche n'est « terminée » que sur un code de succès du programme
// de Windows ; un refus de l'utilisateur est dit comme tel.

import { useIgnored } from "./ignored";
import { useState } from "react";
import { api } from "../bridge/api";
import type { MaintenanceId, MaintenanceTask, StartupEntry } from "../bridge/types";
import { useStore } from "../app/store";
import { Manager, type MGroup, type MItem } from "../peak/Manager";
import type { Job } from "../peak/job";
import { BULLET_ICONS } from "../peak/modules";
import { ErrorNote } from "../components/ui";
import { useI18n, type T } from "../i18n";
import { formatNumber } from "../lib/format";

export interface PerformanceData {
  entries: StartupEntry[];
  tasks: MaintenanceTask[];
  /** Tâches illisibles : dit à l'écran, sans cacher les éléments d'ouverture. */
  tasksError: string | null;
  /** Tâches planifiées lancées avec Windows ou avec la session. */
  background?: StartupEntry[];
  backgroundError?: string | null;
}
/** Courtes et sans effet durable : cochées d'avance, les longues jamais. */
const RECOMMENDED: MaintenanceId[] = ["dns", "optimize"];
const ORDER: MaintenanceId[] = ["dns", "optimize", "components", "repair"];
export const recommended = (l: MaintenanceTask[]) => l.filter((x) => x.available && RECOMMENDED.includes(x.id));
const mine = (e: StartupEntry) => e.source === "run_user" || e.source === "startup_folder_user";
const icon = (n: string) => BULLET_ICONS(`${n}.png`);

export function maintenanceJob(t: T, tasks: MaintenanceTask[]): Job {
  let current = false;
  return {
    title: t("cm.pf.running"),
    text: t("cm.pf.runningText"),
    history: t("exec.history", { module: t("cm.pf.tasks") }),
    rows: tasks.map((x) => ({ id: x.id, label: t(`cm.pf.${x.id}`), icon: icon("maintenance-tasks"), detail: t("cm.pf.minutes", { count: x.minutes }) })),
    stop: () => {
      if (current) api.maintenanceCancel().catch((e: unknown) => console.error("arrêt de l'entretien", e));
    },
    go: async ({ set, stopped }) => {
      let ok = true;
      for (const x of tasks) {
        if (stopped()) {
          ok = false;
          set(x.id, "skip", t("cm.pf.o.cancelled"));
          continue;
        }
        set(x.id, "run");
        current = true;
        try {
          const r = await api.maintenanceRun(x.id);
          // Le vérificateur de Windows ne publie pas de verdict : la tâche est allée au bout, sans plus.
          const good = r.ok || r.detail === "unverified";
          ok &&= good;
          set(x.id, good ? "ok" : r.detail === "failed" || r.detail === "timeout" ? "fail" : "skip", t(`cm.pf.o.${r.detail}`, { code: r.code ?? "?" }));
        } catch (e) {
          ok = false;
          set(x.id, "fail", e instanceof Error ? e.message : String(e));
        } finally {
          current = false;
        }
      }
      return { ok, title: t(ok ? "cm.pf.doneTitle" : "cm.pf.partialTitle"), text: ok ? undefined : t("cm.pf.partialText") };
    },
  };
}

export function PerformanceManager({ data, active, onActive, run, onChange }: { data: PerformanceData; active: string; onActive: (id: string) => void; run: (job: Job) => void; onChange: (e: StartupEntry) => void }) {
  const { t, locale } = useI18n();
  const { demo } = useStore();
  const [picked, setPicked] = useState<Set<string>>(() => new Set(recommended(data.tasks).map((x) => x.id)));
  const [error, setError] = useState<unknown>(null);
  const [pending, setPending] = useState<string | null>(null);
  const group = active === "tasks" && data.tasks.length ? "tasks" : active === "common" || active === "background" || active === "broken" ? active : "user";
  const ignored = useIgnored();
  const background = data.background ?? [];
  const every = [...data.entries, ...background];
  // Un élément tout juste désactivé reste dans la liste : on voit que c'est fait, et on peut revenir.
  const broken = every.filter((e) => e.broken === true && !ignored.has("performance",e.id));
  const list = group === "broken" ? broken : group === "background" ? background : data.entries.filter((e) => mine(e) === (group === "user"));
  // Ce qui s'affiche est toujours l'état relu par Windows après l'écriture, jamais l'état demandé.
  const toggle = (e: StartupEntry) => {
    setError(null);
    setPending(e.id);
    api
      .startupSetEnabled(e.id, e.enabled === false)
      .then(onChange)
      .catch(setError)
      .finally(() => setPending(null));
  };
  const count = (f: (e: StartupEntry) => boolean) => data.entries.filter(f).length;
  const groups: MGroup[] = [
    ...(data.tasks.length ? [{ id: "tasks", name: t("cm.pf.tasks"), icon: icon("maintenance-tasks"), badge: formatNumber(data.tasks.length, locale) }] : []),
    { id: "user", name: t("cm.pf.user"), icon: icon("login-items"), badge: formatNumber(count(mine), locale) },
    { id: "common", name: t("cm.pf.common"), icon: icon("launch-agents"), badge: formatNumber(count((e) => !mine(e)), locale) },
    ...(background.length ? [{ id: "background", name: t("cm.pf.background"), icon: icon("launch-agents"), badge: formatNumber(background.length, locale) }] : []),
    ...(broken.length || group === "broken" ? [{ id: "broken", name: t("cm.pf.broken"), icon: icon("login-items"), badge: formatNumber(broken.length, locale) }] : []),
  ];
  const items: MItem[] =
    group === "tasks"
      ? [...data.tasks]
          .sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id))
          .map((x) => ({
          id: x.id,
          name: t(`cm.pf.${x.id}`),
          icon: icon("maintenance-tasks"),
          info: t(`cm.pf.${x.id}Text`),
          note: t("cm.pf.minutes", { count: x.minutes }),
          blocked: x.available ? undefined : t("cm.pf.unavailable"),
        }))
      : list.map((e) => ({
          id: e.id,
          name: e.name,
          sub: e.command,
          note: e.broken && group !== "broken" ? t("cm.pf.gone") : undefined,
          icon: icon(group === "user" ? "login-items" : "launch-agents"),
          right:
            e.enabled === null ? (
              <span className="pill warn">{t("startup.unknown")}</span>
            ) : (
              <button
                type="button"
                role="switch"
                className="wm-switch"
                aria-checked={e.enabled}
                aria-label={t("startup.toggle", { name: e.name })}
                title={mine(e) ? undefined : t("startup.admin")}
                disabled={demo || pending !== null}
                onClick={() => toggle(e)}
              >
                <i aria-hidden="true" />
              </button>
            ),
        }));
  const chosen = data.tasks.filter((x) => picked.has(x.id));
  return (
    <Manager
      key={group}
      title={t(`cm.pf.${group}`)}
      text={t(`cm.pf.${group}Text`)}
      groups={{ title: t("cm.pf.mgr"), text: t("cm.pf.mgrText"), list: groups, active: group, onActive }}
      items={items}
      onIgnore={!demo && group === "broken" ? rows => ignored.add("performance",rows.map(e => ({key:e.id,label:e.name}))) : undefined}
      sorts={[group === "tasks" ? "given" : "name"]}
      selected={group === "tasks" ? picked : undefined}
      onSelected={setPicked}
      empty={t("cm.live.pf.none")}
      head={
        ignored.error ? <ErrorNote error={ignored.error} /> : error || data.tasksError || data.backgroundError ? (
          <ErrorNote error={error ?? new Error([data.tasksError && t("cm.pf.error", { message: data.tasksError }), data.backgroundError && t("cm.pf.backgroundError", { message: data.backgroundError })].filter(Boolean).join(" "))} />
        ) : undefined
      }
      summary={
        group === "tasks"
          ? t(chosen.length === 1 ? "cm.pf.selected.one" : "cm.pf.selected", { count: chosen.length })
          : t("startup.count", { enabled: list.filter((e) => e.enabled === true).length, count: list.length })
      }
      action={group === "tasks" ? { label: t("cm.pf.run"), onClick: () => run(maintenanceJob(t, chosen)), disabled: demo || chosen.length === 0, reason: demo ? t("app.demo") : undefined } : undefined}
    />
  );
}
