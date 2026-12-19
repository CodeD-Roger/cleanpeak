// Courbes d'interpolation : cubic-bezier (comme CSS) et ressort physique (oscillateur amorti).
// Fonctions pures, testées, sans dépendance.

export type Easing = (t: number) => number;

export const linear: Easing = (t) => t;

/** Courbe de Bézier cubique CSS : x(s) est inversé par Newton, puis bissection en secours. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): Easing {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sx = (s: number) => ((ax * s + bx) * s + cx) * s;
  const sy = (s: number) => ((ay * s + by) * s + cy) * s;
  const dx = (s: number) => (3 * ax * s + 2 * bx) * s + cx;
  return (t) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    let s = t;
    for (let i = 0; i < 8; i++) {
      const err = sx(s) - t;
      if (Math.abs(err) < 1e-6) return sy(s);
      const d = dx(s);
      if (Math.abs(d) < 1e-6) break;
      s -= err / d;
    }
    let lo = 0, hi = 1;
    s = t;
    for (let i = 0; i < 40; i++) {
      const x = sx(s);
      if (Math.abs(x - t) < 1e-6) break;
      if (x < t) lo = s; else hi = s;
      s = (lo + hi) / 2;
    }
    return sy(s);
  };
}

export interface SpringParams {
  /** Raideur k (N/m). */
  stiffness: number;
  /** Amortissement c. */
  damping: number;
  /** Masse m. */
  mass?: number;
  /** Vitesse initiale, en unités de trajet par seconde (0 = départ arrêté). */
  velocity?: number;
}

export interface Spring {
  /** Position normalisée (0 → 1) et vitesse au temps `t` en secondes. */
  at(t: number): { value: number; velocity: number };
  /** Temps (s) après lequel |écart| et |vitesse| restent sous `eps`. */
  settleTime(eps?: number): number;
  readonly dampingRatio: number;
}

/** Solution analytique d'un ressort amorti allant de 0 à 1. */
export function spring(p: SpringParams): Spring {
  const m = p.mass ?? 1;
  const w0 = Math.sqrt(p.stiffness / m);
  const zeta = p.damping / (2 * Math.sqrt(p.stiffness * m));
  const v0 = -(p.velocity ?? 0); // écart x = position - 1 ; x(0) = -1, x'(0) = v
  const x0 = -1;
  let at: (t: number) => { value: number; velocity: number };
  if (zeta < 1) {
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    const A = x0, B = (v0 * -1 + zeta * w0 * x0) / wd; // v0 signé : x'(0) = velocity
    at = (t) => {
      const e = Math.exp(-zeta * w0 * t), c = Math.cos(wd * t), s = Math.sin(wd * t);
      const x = e * (A * c + B * s);
      const dx = e * ((-zeta * w0) * (A * c + B * s) + (-A * wd * s + B * wd * c));
      return { value: 1 + x, velocity: dx };
    };
  } else if (zeta === 1) {
    const A = x0, B = -v0 + w0 * x0;
    at = (t) => {
      const e = Math.exp(-w0 * t);
      const x = (A + B * t) * e;
      return { value: 1 + x, velocity: (B - w0 * (A + B * t)) * e };
    };
  } else {
    const r = Math.sqrt(zeta * zeta - 1);
    const r1 = w0 * (-zeta + r), r2 = w0 * (-zeta - r);
    const v = -v0;
    const C2 = (v - r1 * x0) / (r2 - r1), C1 = x0 - C2;
    at = (t) => {
      const e1 = Math.exp(r1 * t), e2 = Math.exp(r2 * t);
      return { value: 1 + C1 * e1 + C2 * e2, velocity: C1 * r1 * e1 + C2 * r2 * e2 };
    };
  }
  return {
    at,
    dampingRatio: zeta,
    settleTime(eps = 0.001) {
      // Balayage par pas de 1 ms jusqu'à 10 s : on garde le dernier instant hors tolérance.
      let last = 0;
      for (let t = 0; t <= 10; t += 0.001) {
        const s = at(t);
        if (Math.abs(s.value - 1) > eps || Math.abs(s.velocity) > eps * 10) last = t;
      }
      return last;
    },
  };
}

/** Ressort défini par sa durée perçue et son rebond (0 = aucun), comme les API modernes. */
export function springFromFeel(durationMs: number, bounce = 0): SpringParams {
  const zeta = 1 - Math.max(0, Math.min(0.9, bounce));
  const T = durationMs / 1000;
  const w0 = (2 * Math.PI) / T;
  return { stiffness: w0 * w0, damping: 2 * zeta * w0, mass: 1 };
}

/** Durée imposée à un ressort, comme `CASpringAnimation` quand `duration` est fixée. */
export interface SpringCut {
  /** Le ressort est échantillonné sur exactement cette durée, puis posé sur 1. */
  durationMs: number;
  /** Courbe appliquée au temps du ressort (Core Animation y applique `timingFunction`). */
  timing?: Easing;
}

/**
 * Échantillonne un ressort en `linear()` CSS, pour les animations CSS et WAAPI.
 * Sans `cut`, la durée est celle où le ressort se pose (`settleTime`) ; avec `cut`, valeur
 * s(timing(t / D) · D) sur [0, D], puis 1 à la fin (coupure à la Core Animation).
 */
export function springToCss(p: SpringParams, eps = 0.001, cut?: SpringCut): { easing: string; durationMs: number } {
  const s = spring(p);
  const T = cut ? cut.durationMs / 1000 : Math.max(0.05, s.settleTime(eps));
  const warp = cut?.timing ?? linear;
  const n = Math.min(80, Math.max(12, Math.round(T * 60)));
  const pts: string[] = [];
  for (let i = 0; i <= n; i++) pts.push(+s.at(cut ? T * warp(i / n) : (T * i) / n).value.toFixed(4) + "");
  pts[pts.length - 1] = "1";
  return { easing: `linear(${pts.join(", ")})`, durationMs: Math.round(T * 1000) };
}

/**
 * Courbes de Core Animation (`kCAMediaTimingFunction…`, Apple), en CSS. Le binaire modèle n'emploie
 * que celles-ci, aucune Bézier personnalisée (timing-analysis.md §6) : « EaseInEaseOut » du binaire
 * = `caEaseInOut`.
 */
export const caEaseInOut = "cubic-bezier(0.42, 0, 0.58, 1)";
export const caEaseIn = "cubic-bezier(0.42, 0, 1, 1)";
export const caEaseOut = "cubic-bezier(0, 0, 0.58, 1)";

/** Courbes nommées de CleanPeak. Une seule source pour l'app, le Lab et les tests. */
export const curves = {
  standard: cubicBezier(0.4, 0, 0.2, 1),
  enter: cubicBezier(0.22, 1, 0.36, 1),
  exit: cubicBezier(0.55, 0, 1, 0.45),
  /** EaseInEaseOut de Core Animation : `caEaseInOut` en fonction. */
  inOut: cubicBezier(0.42, 0, 0.58, 1),
  linear,
} as const;
export type CurveName = keyof typeof curves;

/**
 * Entrée d'un item de résultat : `CASpringAnimation("transform.scale")` de
 * `SmartScanItemViewController` (binaire modèle) : 0 → 1, 0,5 s, damping 16, EaseInEaseOut.
 * Raideur et masse ne sont pas dans le binaire : défauts de Core Animation (100, 1), soit
 * ζ = 0,8 et ~1,5 % de dépassement, coupé à 500 ms.
 */
export const caItemIn = springToCss({ stiffness: 100, damping: 16, mass: 1 }, undefined, {
  durationMs: 500,
  timing: curves.inOut,
});
