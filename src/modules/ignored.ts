// Préférences d’affichage des suggestions. Les exclusions de Nettoyage, qui
// protègent aussi les fichiers dans le moteur, restent dans les réglages Rust.
import { useSyncExternalStore } from "react";
import type { AppUpdate, FileView } from "../bridge/types";

type Area = "performance" | "applications" | "myclutter";
export type Ignored = { area: Area; key: string; label: string };
export const updateKey = (u: AppUpdate) => JSON.stringify([u.id, u.available]);
export const fileKey = (f: FileView) => JSON.stringify([f.folder, f.name, f.size, f.modified]);
const key = "cleanpeak.ignored.v1";
const listeners = new Set<() => void>();
function subscribe(f: () => void) {
  listeners.add(f);
  return () => { listeners.delete(f); };
}
function read(): { rows: Ignored[]; error?: unknown } {
  try {
    const rows = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (!Array.isArray(rows) || !rows.every(x => x && ["performance", "applications", "myclutter"].includes(x.area) && typeof x.key === "string" && typeof x.label === "string")) throw new Error(key);
    return { rows };
  } catch (error) { return { rows: [], error }; }
}
let state = read();
function save(rows: Ignored[]) {
  try {
    if (state.error) throw state.error;
    localStorage.setItem(key, JSON.stringify(rows));
    state = { rows };
  } catch (error) { state = { ...read(), error }; }
  listeners.forEach(f => f());
}
export function useIgnored() {
  const { rows, error } = useSyncExternalStore(subscribe, () => state);
  const has = (area: Area, id: string) => rows.some(x => x.area === area && x.key === id);
  return {
    rows, error, has,
    add: (area: Area, entries: Omit<Ignored, "area">[]) =>
      save([...rows, ...entries.filter(x => !has(area, x.key)).map(x => ({ ...x, area }))]),
    remove: (row: Ignored) => save(rows.filter(x => x !== row)),
  };
}
