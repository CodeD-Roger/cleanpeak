// Lecture honnête d'un rapport d'analyse et d'un bilan de nettoyage, partagée par Smart Care et
// Nettoyage (audit Codex 2026-12-18 : analyses partielles et avertissements présentés comme des
// succès, « PC propre » calculé sur la seule sélection par défaut).

import type { CleanupOutcome, ScanReport } from "../bridge/types";

export interface ScanHealth {
  /** Fichiers trouvés, sélectionnés ou non. */
  foundCount: number;
  foundBytes: number;
  /** Règles qui n'ont pas pu être analysées entièrement (échec, limite atteinte), ou analyse arrêtée. */
  incomplete: string[];
  partial: boolean;
  /** « Rien à nettoyer » n'est vrai que pour une analyse complète sans aucun fichier trouvé. */
  clean: boolean;
}

export function scanHealth(report: ScanReport): ScanHealth {
  const foundCount = report.candidates.length;
  const foundBytes = report.candidates.reduce((n, c) => n + c.size, 0);
  const incomplete = report.rules
    .filter((r) => r.status.kind === "failed" || (r.status.kind === "scanned" && r.status.truncated))
    .map((r) => r.id);
  const partial = report.cancelled || incomplete.length > 0;
  return { foundCount, foundBytes, incomplete, partial, clean: !partial && foundCount === 0 };
}

/** Le même rapport sans les fichiers ignorés ; les totaux par règle suivent. */
export function withoutFiles(r: ScanReport, ids: readonly string[]): ScanReport {
  const gone = new Set(ids);
  const out = r.candidates.filter((c) => gone.has(c.id));
  const bytes = (rule?: string) => out.reduce((n, c) => n + (rule === undefined || c.rule_id === rule ? c.size : 0), 0);
  return {
    ...r,
    candidates: r.candidates.filter((c) => !gone.has(c.id)),
    total_bytes: r.total_bytes - bytes(),
    rules: r.rules.map((x) =>
      x.status.kind === "scanned" ? { ...x, status: { ...x.status, files: x.status.files - out.filter((c) => c.rule_id === x.id).length, bytes: x.status.bytes - bytes(x.id) } } : x,
    ),
  };
}

/** Un bilan n'est une réussite complète que si tout est parti ET sans avertissement. */
export function outcomeComplete(o: CleanupOutcome): boolean {
  return o.moved === o.requested && !o.warning;
}
