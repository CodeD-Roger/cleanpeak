import type { ClutterDups } from "../../app/analyses";
import type { FileView, StorageLevel } from "../../bridge/types";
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
export function afterTrash(data: ClutterDups, source: "largest" | "duplicates", ids: number[]): ClutterDups {
  const duplicates = data.dups?.groups.flatMap(g => g.files) ?? [];
  const selected = new Set(ids);
  const gone = (source === "largest" ? data.files : duplicates).filter(f => selected.has(f.id));
  const names = new Set(gone.map(path));
  const summary = { ...data.summary,
    files: Math.max(0, data.summary.files - gone.length),
    total_bytes: Math.max(0, data.summary.total_bytes - gone.reduce((total, f) => total + f.size, 0)),
  };
  return {
    summary, level: data.level, gone: [...(data.gone ?? []), ...gone],
    files: data.files.filter(f => !names.has(path(f))),
    dups: data.dups && withoutFiles(data.dups, duplicates.filter(f => names.has(path(f))).map(f => f.id)),
  };
}
