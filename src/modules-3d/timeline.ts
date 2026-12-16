// Chronologie de l'aperçu d'un module, reprise des pages fournies :
// phase 0 → 1 = analyse (linéaire), pause à 1, puis 1 → 2 = action (vider, fermer le volet…).
// Les courbes sont dans les shaders ; la phase, elle, avance linéairement comme à l'origine.

export interface Timing {
  /** Durée de l'analyse (phase 0 → 1), ms. */
  analysisMs: number;
  /** Pause entre l'analyse et l'action, ms (0 si pas d'action). */
  holdMs: number;
  /** Durée de l'action (phase 1 → 2), ms ; 0 = le module s'arrête à la phase 1. */
  actionMs: number;
}

export type Stage = "analysis" | "hold" | "action" | "done";

export interface Sample {
  stage: Stage;
  /** Phase transmise au shader. */
  phase: number;
  /** Avancement global de l'aperçu (anneau), 0..1. */
  progress: number;
}

export function totalMs(t: Timing): number {
  return t.analysisMs + (t.actionMs > 0 ? t.holdMs + t.actionMs : 0);
}

/** Phase finale (1 ou 2) d'un module. */
export function endPhase(t: Timing): number {
  return t.actionMs > 0 ? 2 : 1;
}

export function sample(t: Timing, elapsedMs: number): Sample {
  const total = totalMs(t);
  const e = Math.min(total, Math.max(0, Number.isFinite(elapsedMs) ? elapsedMs : 0));
  const progress = total > 0 ? e / total : 1;
  if (e >= total) return { stage: "done", phase: endPhase(t), progress: 1 };
  if (e < t.analysisMs) return { stage: "analysis", phase: e / t.analysisMs, progress };
  if (e < t.analysisMs + t.holdMs) return { stage: "hold", phase: 1, progress };
  return { stage: "action", phase: 1 + (e - t.analysisMs - t.holdMs) / t.actionMs, progress };
}
