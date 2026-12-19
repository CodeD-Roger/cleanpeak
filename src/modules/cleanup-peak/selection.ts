// Sélection fine du Nettoyage : la source de vérité est la liste d'identifiants de fichiers
// (`store.scan.selection`), exactement celle envoyée à `cleanup_execute`. Les cases de groupe
// ne sont qu'une vue de cette liste (toutes / certaines / aucune). Fonctions pures, testées.

import type { CandidateView, ScanReport } from "../../bridge/types";
import { CLEANUP_CATEGORIES, CLEANUP_GROUPS, groupForRule, groupsByCategory, type CleanupCategoryId } from "./groups";

export type TriState = "all" | "some" | "none";

export interface GroupFiles {
  /** Fichiers du groupe, du plus gros au plus petit. */
  files: CandidateView[];
  bytes: number;
}

/** Fichiers de l'analyse rangés par groupe modèle. Un fichier d'une règle sans groupe est ignoré. */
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

export interface CategorySummary {
  /** Catégorie modèle (`system_junk`…) ou, en cartes par groupe, identifiant de groupe. */
  id: CleanupCategoryId | string;
  /** Tous les fichiers trouvés dans la catégorie (groupes réunis). */
  files: CandidateView[];
  bytes: number;
  /** Part sélectionnée (ce qui partira réellement au nettoyage). */
  selectedCount: number;
  selectedBytes: number;
  /** Premier groupe de la catégorie qui a des fichiers (ouvert par « Examiner »). */
  firstGroup: string;
}

/**
 * Cartes de résultats : une par catégorie qui a RÉELLEMENT des fichiers dans l'analyse, dans
 * l'ordre modèle. Une catégorie vide n'a pas de carte (aucun chiffre inventé).
 */
export function categorySummaries(groups: Map<string, GroupFiles>, selection: ReadonlySet<string>): CategorySummary[] {
  const out: CategorySummary[] = [];
  for (const cat of CLEANUP_CATEGORIES) {
    const files: CandidateView[] = [];
    let bytes = 0;
    let selectedCount = 0;
    let selectedBytes = 0;
    let firstGroup = "";
    for (const g of groupsByCategory(cat.id)) {
      const gf = groups.get(g.id);
      if (!gf || gf.files.length === 0) continue;
      if (!firstGroup) firstGroup = g.id;
      for (const f of gf.files) {
        files.push(f);
        bytes += f.size;
        if (selection.has(f.id)) {
          selectedCount++;
          selectedBytes += f.size;
        }
      }
    }
    if (files.length > 0) out.push({ id: cat.id, files, bytes, selectedCount, selectedBytes, firstGroup });
  }
  return out;
}

/**
 * Cartes de résultats par GROUPE qui a réellement des fichiers, dans l'ordre modèle. Sous Windows,
 * les règles du moteur ne remplissent que la catégorie « fichiers système » ; ses groupes réels
 * (fichiers temporaires, caches d'applications, rapports de plantage) donnent alors la composition
 * en trois cartes du kit sans rien inventer (audit Codex 2026-12-18).
 */
export function groupSummaries(groups: Map<string, GroupFiles>, selection: ReadonlySet<string>): CategorySummary[] {
  const out: CategorySummary[] = [];
  for (const g of CLEANUP_GROUPS) {
    const gf = groups.get(g.id);
    if (!gf || gf.files.length === 0) continue;
    let selectedCount = 0;
    let selectedBytes = 0;
    for (const f of gf.files)
      if (selection.has(f.id)) {
        selectedCount++;
        selectedBytes += f.size;
      }
    out.push({ id: g.id, files: gf.files, bytes: gf.bytes, selectedCount, selectedBytes, firstGroup: g.id });
  }
  return out;
}

/** Une seule catégorie remplie mais plusieurs groupes : une carte par groupe ; sinon par catégorie
 *  (`withBin` : la Corbeille a sa carte, composition du kit « fichiers système » + « corbeille »). */
export function resultCards(groups: Map<string, GroupFiles>, selection: ReadonlySet<string>, withBin = false): CategorySummary[] {
  const cats = categorySummaries(groups, selection);
  if (cats.length === 1 && !withBin) {
    const byGroup = groupSummaries(groups, selection);
    if (byGroup.length > 1) return byGroup;
  }
  return cats;
}
