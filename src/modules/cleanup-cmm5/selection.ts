// Sélection fine du Nettoyage : la source de vérité est la liste d'identifiants de fichiers
// (`store.scan.selection`), exactement celle envoyée à `cleanup_execute`. Les cases de groupe
// ne sont qu'une vue de cette liste (toutes / certaines / aucune). Fonctions pures, testées.

import type { CandidateView, ScanReport } from "../../bridge/types";
import { groupForRule } from "./groups";

export type TriState = "all" | "some" | "none";

export interface GroupFiles {
  /** Fichiers du groupe, du plus gros au plus petit. */
  files: CandidateView[];
  bytes: number;
}

/** Fichiers de l'analyse rangés par groupe CMM 5. Un fichier d'une règle sans groupe est ignoré. */
export function filesByGroup(report: ScanReport | null): Map<string, GroupFiles> {
  const out = new Map<string, GroupFiles>();
  if (!report) return out;
  for (const c of report.candidates) {
    const g = groupForRule(c.rule_id);
    if (!g) continue;
    const cur = out.get(g.id) ?? { files: [], bytes: 0 };
    cur.files.push(c);
    cur.bytes += c.size;
    out.set(g.id, cur);
  }
  for (const v of out.values()) v.files.sort((a, b) => b.size - a.size || a.display_path.localeCompare(b.display_path));
  return out;
}

/**
 * Ne garde que les identifiants affichés à l'écran : rien ne doit partir au nettoyage sans
 * apparaître dans une liste que l'utilisateur peut décocher.
 */
export function visibleSelection(selection: ReadonlySet<string>, groups: Map<string, GroupFiles>): Set<string> {
  const shown = new Set<string>();
  for (const g of groups.values()) for (const f of g.files) shown.add(f.id);
  return new Set([...selection].filter((id) => shown.has(id)));
}

export function groupState(files: readonly CandidateView[], selection: ReadonlySet<string>): TriState {
  let n = 0;
  for (const f of files) if (selection.has(f.id)) n++;
  return n === 0 ? "none" : n === files.length ? "all" : "some";
}

/** Coche (`on`) ou décoche tous les fichiers donnés ; renvoie une nouvelle sélection. */
export function setMany(selection: ReadonlySet<string>, files: readonly CandidateView[], on: boolean): Set<string> {
  const next = new Set(selection);
  for (const f of files) {
    if (on) next.add(f.id);
    else next.delete(f.id);
  }
  return next;
}

export function toggleOne(selection: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(selection);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

export function selectionTotals(
  selection: ReadonlySet<string>,
  groups: Map<string, GroupFiles>,
): { count: number; bytes: number } {
  let count = 0;
  let bytes = 0;
  for (const g of groups.values())
    for (const f of g.files)
      if (selection.has(f.id)) {
        count++;
        bytes += f.size;
      }
  return { count, bytes };
}
