// Gestionnaire « Mes fichiers inutiles » (démonstration, 13 min 04 s à 13 min 46 s) : gros fichiers et
// doublons (`DuplicatesSheet`). Rien n'est coché d'avance ; un groupe de doublons garde toujours un
// exemplaire ; tout part à la Corbeille de Windows, après confirmation.

import { FolderOpen } from "lucide-react";
import { useMemo, useState } from "react";
import { api } from "../bridge/api";
import type { DuplicateReport, FileView } from "../bridge/types";
import { outcomeComplete } from "../app/scanHealth";
import { useStore } from "../app/store";
import { Manager, type MGroup, type MItem } from "../cmm5/Manager";
import type { Job } from "../cmm5/job";
import { BULLET_ICONS } from "../cmm5/modules";
import { Dialog, ErrorNote } from "../components/ui";
import { useI18n } from "../i18n";
import { formatBytes, formatNumber } from "../lib/format";
import { SkipList } from "./Cleanup";
import { DuplicatesSheet } from "./DuplicatesSheet";
import { filterFiles, sum, type FileFilter } from "./live/facts";

/** Retire les fichiers partis ; un groupe réduit à un exemplaire n'est plus un doublon. */
export function withoutFiles(r: DuplicateReport, gone: number[]): DuplicateReport {
  const before = r.groups.reduce((a, g) => a + g.size * (g.files.length - 1), 0);
  const groups = r.groups.map((g) => ({ ...g, files: g.files.filter((f) => !gone.includes(f.id)) })).filter((g) => g.files.length > 1);
  const after = groups.reduce((a, g) => a + g.size * (g.files.length - 1), 0);
  return { ...r, groups, total_groups: r.total_groups - (r.groups.length - groups.length), wasted_bytes: r.wasted_bytes - (before - after) };
}

/** Jamais tous les exemplaires d'un groupe : celui qui n'était pas coché reste, à défaut le plus ancien. */
export function keepOne(groups: DuplicateReport["groups"], next: ReadonlySet<string>, before: ReadonlySet<string>): Set<string> {
  const out = new Set(next);
  for (const g of groups) {
    if (!g.files.every((f) => out.has(String(f.id)))) continue;
    out.delete(String((g.files.find((f) => !before.has(String(f.id))) ?? g.files[0]!).id));
  }
  return out;
}

const FILTERS: [FileFilter, string][] = [
  ["all", "downloads"],
  ["old", "large-old-files"],
  ["archives", "downloads"],
  ["videos", "similar-files"],
];
const icon = (n: string) => BULLET_ICONS(`${n}.png`);
const NONE = new Set<string>();

export function ClutterManager({
  scanId,
  files,
  dups,
  active,
  onActive,
  run,
  onGone,
}: {
  scanId: string;
  files: FileView[];
  dups: DuplicateReport | null;
  active: string;
  onActive: (id: string) => void;
  run: (job: Job) => void;
  onGone: (source: "largest" | "duplicates", ids: number[]) => void;
}) {
  const { t, locale } = useI18n();
  const { info, demo } = useStore();
  const [picked, setPicked] = useState<Record<string, Set<string>>>({});
  const [ask, setAsk] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const source = active === "dups" && dups ? "duplicates" : "largest";
  const selected = picked[source] ?? NONE;
  const enabled = info.capabilities.cleanup && !demo;
  const canReveal = info.capabilities.panels && !demo;

  const items = useMemo<MItem[]>(
    () =>
      filterFiles(files, active === "dups" ? "all" : (active as FileFilter)).map((f) => ({
        id: String(f.id),
        name: f.name,
        sub: f.folder || ".",
        size: f.size,
        date: f.modified,
        blocked: f.removable ? undefined : t("trash.protected"),
        label: t("trash.pick", { name: f.name, folder: f.folder || "." }),
        right: (
          <button
            type="button"
            className="mg-i"
            disabled={!canReveal}
            title={t("storage.reveal")}
            aria-label={`${t("storage.reveal")} : ${f.name}`}
            onClick={() => {
              setError(null);
              api.storageReveal("file", f.id).catch(setError);
            }}
          >
            <FolderOpen aria-hidden />
          </button>
        ),
      })),
    [files, active, t, canReveal],
  );

  const groups: MGroup[] = FILTERS.flatMap(([id, i]) => {
    const l = filterFiles(files, id);
    return l.length || id === active ? [{ id, name: t(`cm.mc.g.${id}`), icon: icon(i), badge: formatBytes(sum(l.map((f) => f.size)), locale) }] : [];
  });

  const all = source === "duplicates" ? dups!.groups.flatMap((g) => g.files) : files;
  const chosen = all.filter((f) => selected.has(String(f.id)));
  const v = { count: formatNumber(chosen.length, locale), size: formatBytes(sum(chosen.map((f) => f.size)), locale) };
  const choose = (next: Set<string>) => setPicked((p) => ({ ...p, [source]: source === "duplicates" ? keepOne(dups!.groups, next, selected) : next }));

  const trash = () => {
    setAsk(false);
    run({
      title: t("trash.running"),
      history: t("exec.history", { module: t("cm.mc.title") }),
      rows: chosen.map((f) => ({ id: String(f.id), label: f.name, detail: formatBytes(f.size, locale) })),
      go: async ({ set }) => {
        for (const f of chosen) set(String(f.id), "run");
        const { outcome: o, gone } = await api.personalTrash(source, source === "duplicates" ? dups!.scan_id : scanId, chosen.map((f) => f.id));
        for (const f of chosen) set(String(f.id), gone.includes(f.id) ? "ok" : "skip");
        onGone(source, gone);
        const ok = outcomeComplete(o) && gone.length === chosen.length;
        return {
          ok,
          title: t(ok ? "trash.doneTitle" : "trash.partialTitle"),
          text: (
            <>
              <p>{t("trash.done", { count: formatNumber(o.moved, locale), size: formatBytes(o.bytes_moved, locale) })}</p>
              <SkipList skipped={o.skipped} t={t} />
              {o.warning && <p>{o.warning}</p>}
            </>
          ),
        };
      },
    });
  };
  const action = { label: t("trash.action"), onClick: () => setAsk(true), disabled: !enabled || chosen.length === 0, reason: enabled ? undefined : t("trash.unavailable") };
  return (
    <>
      {source === "duplicates" ? (
        <DuplicatesSheet report={dups!} selected={selected} onSelected={choose} error={error} onError={setError} canReveal={canReveal} action={action} />
      ) : (
        <Manager
          title={t(`cm.mc.g.${active}`)}
          groups={{ title: t("cm.mc.mgr"), text: t("cm.mc.g.text"), list: groups, active, onActive }}
          items={items}
          sorts={["size", "name", "date"]}
          selected={selected}
          onSelected={choose}
          head={error ? <ErrorNote error={error} /> : undefined}
          action={action}
        />
      )}
      {ask && (
        <Dialog
          title={t("trash.askTitle", v)}
          onClose={() => setAsk(false)}
          actions={
            <>
              <button className="btn" onClick={() => setAsk(false)}>
                {t("common.cancel")}
              </button>
              <button className="btn danger" onClick={trash}>
                {t("trash.action")}
              </button>
            </>
          }
        >
          <p>{t("trash.askBody")}</p>
        </Dialog>
      )}
    </>
  );
}
