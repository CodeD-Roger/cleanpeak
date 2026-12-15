// Interpolations pilotées par l'horloge commune.

import { ticker, type Ticker } from "./clock";
import { curves, spring, type Easing, type SpringParams } from "./easing";

export interface TweenOptions {
  durationMs: number;
  delayMs?: number;
  easing?: Easing;
  onUpdate: (v: number) => void;
}

export interface Handle {
  cancel(): void;
  finished: Promise<boolean>;
}

/** Interpolation 0 → 1 (le consommateur projette sur ses grandeurs). */
export function tween(o: TweenOptions, clock: Ticker = ticker): Handle {
  const ease = o.easing ?? curves.standard;
  let t = -(o.delayMs ?? 0);
  let resolve!: (b: boolean) => void;
  const finished = new Promise<boolean>((r) => (resolve = r));
  if (o.durationMs <= 0 && !o.delayMs) {
    o.onUpdate(1);
    resolve(true);
    return { cancel() {}, finished };
  }
  const off = clock.add((dt) => {
    t += dt;
    if (t < 0) return;
    const p = Math.min(1, t / Math.max(1, o.durationMs));
    o.onUpdate(ease(p));
    if (p >= 1) {
      off();
      resolve(true);
    }
  });
  return {
    cancel() {
      off();
      resolve(false);
    },
    finished,
  };
}

/** Ressort 0 → 1 sur l'horloge (s'arrête une fois posé). */
export function springTo(p: SpringParams, onUpdate: (v: number) => void, clock: Ticker = ticker): Handle {
  const s = spring(p);
  const T = s.settleTime();
  let t = 0;
  let resolve!: (b: boolean) => void;
  const finished = new Promise<boolean>((r) => (resolve = r));
  const off = clock.add((dt) => {
    t += dt / 1000;
    if (t >= T) {
      onUpdate(1);
      off();
      resolve(true);
      return;
    }
    onUpdate(s.at(t).value);
  });
  return {
    cancel() {
      off();
      resolve(false);
    },
    finished,
  };
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
