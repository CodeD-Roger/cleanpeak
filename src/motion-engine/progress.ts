// Progression affichée = suivi lissé de la progression RÉELLE (événements du moteur Rust).
// Invariants : jamais en arrière, jamais devant le réel, 1 seulement quand le moteur a fini.

export class ProgressFollower {
  private target = 0;
  private value = 0;
  private velocity = 0;
  private done = false;
  /** `omega` : pulsation du ressort critique (rad/s). Plus grand = plus collé au réel. */
  constructor(private omega = 9) {}

  /** Nouvel échantillon réel (0..1). Une valeur plus petite est ignorée. */
  set(real: number) {
    if (!Number.isFinite(real)) return;
    this.target = Math.max(this.target, Math.min(1, Math.max(0, real)));
  }
  /** Le moteur a terminé : la progression peut atteindre 1. */
  complete() {
    this.done = true;
    this.target = 1;
  }
  reset() {
    this.target = this.value = this.velocity = 0;
    this.done = false;
  }
  get real() {
    return this.target;
  }
  get finished() {
    return this.done && this.value >= 0.999;
  }
  /** Avance de `dtMs` et renvoie la valeur affichée. */
  step(dtMs: number): number {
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
