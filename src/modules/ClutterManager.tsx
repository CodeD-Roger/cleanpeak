// Gestionnaire « Mes fichiers inutiles » (démonstration, 13 min 04 s à 13 min 46 s) : gros fichiers et
// doublons (`DuplicatesSheet`). Rien n'est coché d'avance ; un groupe de doublons garde toujours un
// exemplaire ; tout part à la Corbeille de Windows, après confirmation.

import { useIgnored, fileKey } from "./ignored";
import { FolderOpen } from "lucide-react";
import { useMemo, useState } from "react";
import { api } from "../bridge/api";
import type { DuplicateReport, FileView, FolderFiles } from "../bridge/types";
import { outcomeComplete } from "../app/scanHealth";
import { useStore } from "../app/store";
import { Manager, type MGroup, type MItem } from "../peak/Manager";
import type { Job } from "../peak/job";
import { BULLET_ICONS } from "../peak/modules";
import { Dialog, ErrorNote } from "../components/ui";
import { useI18n } from "../i18n";
import { formatBytes, formatNumber } from "../lib/format";
import { SkipList } from "./Cleanup";
import { DuplicatesSheet } from "./DuplicatesSheet";
import { filterFiles, sum, type FileFilter } from "./live/facts";

export type ClutterSource = "largest" | "duplicates" | "similar" | "downloads";
/** Place occupée par tout sauf l'exemplaire gardé. */
export const extra = (files: readonly FileView[]) => sum(files.slice(1).map((f) => f.size));

/** Retire les fichiers partis ; un groupe réduit à un exemplaire n'est plus un doublon. */
export function withoutFiles(r: DuplicateReport, gone: number[]): DuplicateReport {
  const before = sum(r.groups.map((g) => extra(g.files)));
  const groups = r.groups.map((g) => ({ ...g, files: g.files.filter((f) => !gone.includes(f.id)) })).filter((g) => g.files.length > 1);
  const after = sum(groups.map((g) => extra(g.files)));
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
/** Téléchargements rangés par site d'origine ; « origine inconnue » quand Windows n'a rien noté. */
export function bySource(d: FolderFiles, unknown: string, item: (f: FileView) => MItem): MItem[] {
  const by = new Map<string, MItem>();
  d.files.forEach((f, i) => {
    const name = d.sources[i] ?? unknown;
    let g = by.get(name);
    if (!g) by.set(name, (g = { id: `site:${name}`, name, size: 0, children: [] }));
    g.children!.push(item(f));
    g.size! += f.size;
  });
  return [...by.values()];
}

const icon = (n: string) => BULLET_ICONS(`${n}.png`);
const NONE = new Set<string>();

export function ClutterManager({
  scanId,
  files,
  dups,
  similar,
  downloads,
  active,
  onActive,
  run,
  onGone,
}: {
  scanId: string;
  files: FileView[];
  dups: DuplicateReport | null;
  similar?: DuplicateReport | null;
  downloads?: FolderFiles | null;
  active: string;
  onActive: (id: string) => void;
  run: (job: Job) => void;
  onGone: (source: ClutterSource, ids: number[]) => void;
}) {
  const { t, locale } = useI18n();
  const { info, demo } = useStore();
  const [picked, setPicked] = useState<Record<string, Set<string>>>({});
  const ignored = useIgnored();
  const [ask, setAsk] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const source: ClutterSource = active === "dups" && dups ? "duplicates" : active === "similar" && similar ? "similar" : active === "downloads" && downloads ? "downloads" : "largest";
  /** Groupes de fichiers dont un exemplaire reste toujours. */
  const sets = source === "duplicates" ? dups! : source === "similar" ? similar! : null;
  const selected = picked[source] ?? NONE;
  const enabled = info.capabilities.cleanup && !demo;
  const canReveal = info.capabilities.panels && !demo;

  const items = useMemo<MItem[]>(
    () => {
      const item = (f: FileView): MItem => ({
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
      });
      if (source === "downloads") return bySource(downloads!, t("cm.mc.noSource"), item);
      return filterFiles(files, source !== "largest" ? "all" : (active as FileFilter)).map(item);
    },
    [files, downloads, source, active, t, canReveal],
  );

  const groups: MGroup[] = FILTERS.flatMap(([id, i]) => {
    const l = filterFiles(files, id);
    return l.length || id === active ? [{ id, name: t(`cm.mc.g.${id}`), icon: icon(i), badge: formatBytes(sum(l.map((f) => f.size)), locale) }] : [];
  });

  if (downloads && (downloads.files.length || active === "downloads"))
    groups.push({ id: "downloads", name: t("cm.mc.g.downloads"), icon: icon("downloads"), badge: formatBytes(sum(downloads.files.map((f) => f.size)), locale) });

  const all = sets ? sets.groups.flatMap((g) => g.files) : source === "downloads" ? downloads!.files : files;
  const chosen = all.filter((f) => selected.has(String(f.id)) && !ignored.has("myclutter",fileKey(f)));
  const v = { count: formatNumber(chosen.length, locale), size: formatBytes(sum(chosen.map((f) => f.size)), locale) };
  const choose = (next: Set<string>) => setPicked((p) => ({ ...p, [source]: sets ? keepOne(sets.groups, next, selected) : next }));

  const trash = () => {
    setAsk(false);
    run({
      title: t("trash.running"),
      history: t("exec.history", { module: t("cm.mc.title") }),
      rows: chosen.map((f) => ({ id: String(f.id), label: f.name, detail: formatBytes(f.size, locale) })),
      go: async ({ set }) => {
        for (const f of chosen) set(String(f.id), "run");
        const { outcome: o, gone } = await api.personalTrash(source === "downloads" ? "largest" : source, sets?.scan_id ?? scanId, chosen.map((f) => f.id));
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
      {sets ? (
        <DuplicatesSheet key={source} similar={source === "similar"} report={sets} selected={selected} onSelected={choose} error={error} onError={setError} canReveal={canReveal} action={action} />
      ) : (
        <Manager
          title={t(`cm.mc.g.${active}`)}
          text={source === "downloads" ? t(downloads!.partial ? "cm.mc.downloadsPartial" : "cm.mc.downloadsText") : undefined}
          groups={{ title: t("cm.mc.mgr"), text: t("cm.mc.g.text"), list: groups, active, onActive }}
          items={items}
          onIgnore={demo ? undefined : rows => {
            const ids = new Set(rows.map(x => x.id));
            ignored.add("myclutter",all.filter(f => ids.has(String(f.id))).map(f => ({key:fileKey(f),label:[f.folder,f.name].join(" / ")})));
            setPicked({});
          }}
          sorts={["size", "name", "date"]}
          selected={selected}
          onSelected={choose}
          head={ignored.error ? <ErrorNote error={ignored.error} /> : error ? <ErrorNote error={error} /> : undefined}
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
