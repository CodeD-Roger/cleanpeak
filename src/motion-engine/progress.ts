// Progression affichée = suivi lissé de la progression RÉELLE (événements du moteur Rust).
// Invariants : jamais en arrière, jamais devant le réel, 1 seulement quand le moteur a fini.

import type { Easing } from "./easing";

/** Interpolation par mise à jour, comme `CABasicAnimation("strokeEnd")` de Core Animation. */
export interface ProgressTween {
  durationMs: number;
  easing: Easing;
}

export class ProgressFollower {
  private target = 0;
  private value = 0;
  private velocity = 0;
  private done = false;
  /** Mode interpolé : valeur affichée au moment de la mise à jour, temps écoulé depuis. */
  private tween: ProgressTween | null = null;
  private from = 0;
  private elapsed = 0;
  /** `omega` : pulsation du ressort critique (rad/s). Plus grand = plus collé au réel. */
  constructor(private omega = 9) {}

  /**
   * Chaque nouvelle cible est rejointe en `durationMs` selon `easing`, depuis la valeur affichée
   * (fromValue = valeur présentée, beginTime = maintenant). `null` : ressort critique (défaut).
   */
  setTween(tween: ProgressTween | null) {
    this.tween = tween;
    this.velocity = 0;
    this.restart();
  }
  /** Nouvel échantillon réel (0..1). Une valeur plus petite est ignorée. */
  set(real: number) {
    if (!Number.isFinite(real)) return;
    const next = Math.max(this.target, Math.min(1, Math.max(0, real)));
    if (next > this.target) this.restart();
    this.target = next;
  }
  /** Le moteur a terminé : la progression peut atteindre 1. */
  complete() {
    this.done = true;
    if (this.target < 1) this.restart();
    this.target = 1;
  }
  reset() {
    this.target = this.value = this.velocity = 0;
    this.done = false;
    this.restart();
  }
  private restart() {
    this.from = this.value;
    this.elapsed = 0;
  }
  get real() {
    return this.target;
  }
  get finished() {
    // Mode interpolé : fini quand la courbe est arrivée (1 exact) ; le ressort, lui, est aimanté à 1.
    return this.done && this.value >= (this.tween ? 1 : 0.999);
  }
  /** Avance de `dtMs` et renvoie la valeur affichée. */
  step(dtMs: number): number {
    if (this.tween) {
      const { durationMs, easing } = this.tween;
      this.elapsed = Math.min(durationMs, this.elapsed + Math.min(dtMs, 64));
      const k = durationMs > 0 ? this.elapsed / durationMs : 1;
      const eased = k >= 1 ? this.target : this.from + (this.target - this.from) * easing(k);
      // La courbe ne dépasse pas ses extrémités ; les bornes gardent les invariants malgré l'arrondi.
      this.value = Math.min(this.target, Math.max(this.value, eased));
      return this.value;
    }
    const dt = Math.min(dtMs, 64) / 1000;
    const w = this.omega;
    // Ressort critique intégré (semi-implicite) vers la cible.
    const a = w * w * (this.target - this.value) - 2 * w * this.velocity;
    this.velocity += a * dt;
    let next = this.value + this.velocity * dt;
    if (next < this.value) {
      next = this.value;
      this.velocity = 0;
    }
    if (next > this.target) {
      next = this.target;
      this.velocity = 0;
    }
    if (this.done && 1 - next < 0.0015) next = 1;
    this.value = next;
    return next;
  }
}

/** Débit réel (éléments par seconde), moyenne exponentielle : sert à doser l'intensité. */
export class RateMeter {
  private lastCount = 0;
  private lastT: number | null = null;
  rate = 0;
  constructor(private halfLifeMs = 600) {}
  sample(count: number, tMs: number) {
    if (count < this.lastCount) this.lastT = null; // compteur remis à zéro (nouvelle règle)
    if (this.lastT !== null && tMs > this.lastT && count >= this.lastCount) {
      const inst = ((count - this.lastCount) * 1000) / (tMs - this.lastT);
      const k = 1 - Math.pow(0.5, (tMs - this.lastT) / this.halfLifeMs);
      this.rate += (inst - this.rate) * k;
    }
    this.lastCount = count;
    this.lastT = tMs;
  }
}
