// Lignes d'un nettoyage en cours : un groupe modèle par ligne, figé au moment de l'envoi, avec l'état
// réel donné par le moteur (`cleanup-progress`). Commun à Nettoyage et à Entretien intelligent.

import type { CandidateView, CleanStep } from "../../bridge/types";
import type { RowState } from "../../peak/Exec";
import { CLEANUP_GROUPS, groupForRule, type CleanupGroup } from "./groups";
import iconMail from "./assets/mail-attachments.png";
import iconSystemCache from "./assets/system-cache.png";
import iconSystemJunk from "./assets/system-junk.png";
import iconSystemLog from "./assets/system-log.png";
import iconTrash from "./assets/trash-bins.png";
import iconUserCache from "./assets/user-cache.png";
import iconUserLog from "./assets/user-log.png";

/** Pictogramme d'un groupe (bundle modèle, `JunkCleanupModule`) ; repli : celui de la catégorie. */
export function groupIcon(g: CleanupGroup): string {
  switch (g.id) {
    case "system_junk_user_cache":
      return iconUserCache;
    case "system_junk_system_cache":
    case "system_junk_app_caches":
    case "system_junk_browser_caches":
    case "system_junk_browser_traces":
      return iconSystemCache;
    case "system_junk_log_files":
      return iconSystemLog;
    case "system_junk_crash_reports":
      return iconUserLog;
    default:
      return { system_junk: iconSystemJunk, mail: iconMail, trash: iconTrash }[g.category];
  }
}

export interface CleanPlan {
  /** `null` : règle du moteur sans groupe modèle. */
  group: CleanupGroup | null;
  rules: string[];
  count: number;
  bytes: number;
}

/** Ce qui part, par groupe, dans l'ordre d'affichage du gestionnaire. */
export function cleanPlan(candidates: readonly CandidateView[], ids: Iterable<string>): CleanPlan[] {
  const sent = new Set(ids);
  const by = new Map<CleanupGroup | null, CleanPlan>();
  for (const f of candidates) {
    if (!sent.has(f.id)) continue;
    const group = groupForRule(f.rule_id) ?? null;
    let p = by.get(group);
    if (!p) by.set(group, (p = { group, rules: [], count: 0, bytes: 0 }));
    if (!p.rules.includes(f.rule_id)) p.rules.push(f.rule_id);
    p.count++;
    p.bytes += f.size;
  }
  const rank = (p: CleanPlan) => (p.group ? CLEANUP_GROUPS.indexOf(p.group) : CLEANUP_GROUPS.length);
  return [...by.values()].sort((a, b) => rank(a) - rank(b));
}

export interface PlanRow {
  plan: CleanPlan;
  state: RowState;
  /** Octets réellement retirés jusqu'ici. */
  bytes: number;
}

/** État de chaque ligne. « Terminé » seulement si tous ses fichiers sont partis. */
export function planRows(plans: readonly CleanPlan[], steps: readonly CleanStep[], finished: boolean): PlanRow[] {
  return plans.map((plan) => {
    let [seen, moved, bytes] = [0, 0, 0];
    for (const s of steps)
      if (plan.rules.includes(s.rule_id)) {
        seen += s.seen;
        moved += s.moved;
        bytes += s.bytes;
      }
    const state: RowState = moved >= plan.count ? "ok" : finished || seen >= plan.count ? "skip" : seen > 0 ? "run" : "wait";
    return { plan, state, bytes };
  });
}

/** Part des fichiers traités, `null` tant que le moteur n'a rien dit. */
export function cleanFraction(steps: readonly CleanStep[]): number | null {
  const total = steps.reduce((n, s) => n + s.total, 0);
  return total === 0 ? null : steps.reduce((n, s) => n + s.seen, 0) / total;
}
