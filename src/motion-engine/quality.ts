// Niveaux de qualité : l'animation s'adapte à la machine et aux préférences d'accessibilité.

import type { FrameStats } from "./clock";

export type Tier = "full" | "balanced" | "low" | "reduced";

export const tiers: Record<Tier, { particles: number; blur: boolean; glow: boolean; motion: boolean }> = {
  full: { particles: 1, blur: true, glow: true, motion: true },
  balanced: { particles: 0.5, blur: true, glow: false, motion: true },
  low: { particles: 0.15, blur: false, glow: false, motion: true },
  /** Mouvement réduit : fondus courts uniquement, aucun déplacement ni particule. */
  reduced: { particles: 0, blur: false, glow: false, motion: false },
};

export interface Env {
  reducedMotion: boolean;
  cores?: number;
  memoryGb?: number;
}

export function readEnv(): Env {
  const w = typeof window !== "undefined" ? window : undefined;
  const nav = (typeof navigator !== "undefined" ? navigator : {}) as Navigator & { deviceMemory?: number };
  return {
    reducedMotion: !!w?.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
    cores: nav.hardwareConcurrency,
    memoryGb: nav.deviceMemory,
  };
}

/** Niveau de départ, avant toute mesure. */
export function initialTier(env: Env): Tier {
  if (env.reducedMotion) return "reduced";
  if ((env.cores ?? 8) <= 2 || (env.memoryGb ?? 8) <= 2) return "low";
  if ((env.cores ?? 8) <= 4 || (env.memoryGb ?? 8) <= 4) return "balanced";
  return "full";
}

const ORDER: Tier[] = ["full", "balanced", "low"];

/**
 * Rétrograde automatiquement quand les images sont trop lentes (p95 > budget) pendant une
 * fenêtre pleine. Ne remonte jamais seul (pas d'oscillation) ; l'utilisateur peut forcer.
 */
export class QualityGovernor {
  private listeners = new Set<(t: Tier) => void>();
  private forced = false;
  constructor(
    public tier: Tier,
    private budgetMs = 22,
  ) {}
  observe(stats: FrameStats) {
    if (this.forced || this.tier === "reduced" || this.tier === "low") return;
    if (stats.count >= 90 && stats.p95 > this.budgetMs) {
      this.set(ORDER[ORDER.indexOf(this.tier) + 1]);
      stats.reset();
    }
  }
  force(t: Tier) {
    this.forced = true;
    this.set(t);
  }
  subscribe(cb: (t: Tier) => void) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  private set(t: Tier) {
    if (t === this.tier) return;
    this.tier = t;
    for (const l of this.listeners) l(t);
  }
}
