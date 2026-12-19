import type { ClutterDups, Tree } from "../../app/analyses";
import type { FileView, FolderFiles, StorageLevel } from "../../bridge/types";
import { withoutFiles } from "../ClutterManager";

const path = (f: FileView) => JSON.stringify([f.folder, f.name]);

/** Le moteur garde l'arbre d'origine. On retranche les départs confirmés à
 * chaque niveau consulté, sans faire passer un chemin par l'IPC. */
export function adjustedLevel(level: StorageLevel, gone: FileView[]): StorageLevel {
  if (!gone.length) return level;
  const folders = level.crumbs.slice(1).map(c => c.name);
  const crumbs = level.crumbs.map(c => ({ ...c }));
  const children = level.children.map(c => ({ ...c }));
  let { own_files_bytes, own_files_count } = level;
  for (const f of gone) {
    const parts = f.folder ? f.folder.split(/[\\/]/) : [];
    const subtract = (n: typeof crumbs[number]) => {
      n.files = Math.max(0, n.files - 1);
      n.size = Math.max(0, n.size - f.size);
    };
    subtract(crumbs[0]);
    let i = 0;
    while (i < folders.length && folders[i] === parts[i]) subtract(crumbs[++i]);
    if (i !== folders.length) continue;
    if (parts.length === i) {
      own_files_count = Math.max(0, own_files_count - 1);
      own_files_bytes = Math.max(0, own_files_bytes - f.size);
    } else {
      const child = children.find(c => c.name === parts[i]);
      if (child) subtract(child);
    }
  }
  return { crumbs, children: children.sort((a, b) => b.size - a.size), own_files_bytes, own_files_count };
}

/** Les deux listes ont des index distincts, même pour le même fichier. */
export function afterTrash(data: ClutterDups, source: "largest" | "duplicates" | "downloads", ids: number[]): ClutterDups {
  const duplicates = data.dups?.groups.flatMap(g => g.files) ?? [];
  const selected = new Set(ids);
  const gone = (source === "largest" ? data.files : source === "downloads" ? (data.downloads?.files ?? []) : duplicates).filter(f => selected.has(f.id));
  return afterGone(data, gone);
}

const keep = (f: FolderFiles, names: Set<string>): FolderFiles => {
  const on = f.files.map(x => !names.has(path(x)));
  return { ...f, files: f.files.filter((_, i) => on[i]), sources: f.sources.filter((_, i) => on[i]) };
};

/** Retire des fichiers partis de toutes les listes ; chaque liste a ses propres numéros, le chemin relie. */
export function afterGone<T extends Tree>(data: T, gone: FileView[]): T {
  const names = new Set(gone.map(path));
  const all = data as T & Partial<ClutterDups>;
  const duplicates = all.dups?.groups.flatMap(g => g.files) ?? [];
  return {
    ...data,
    summary: { ...data.summary,
      files: Math.max(0, data.summary.files - gone.length),
      total_bytes: Math.max(0, data.summary.total_bytes - gone.reduce((total, f) => total + f.size, 0)),
    },
    gone: [...(data.gone ?? []), ...gone],
    files: data.files.filter(f => !names.has(path(f))),
    ...(all.dups ? { dups: withoutFiles(all.dups, duplicates.filter(f => names.has(path(f))).map(f => f.id)) } : {}),
    ...(all.downloads ? { downloads: keep(all.downloads, names) } : {}),
  };
}
