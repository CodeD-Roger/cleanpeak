// Poussière de craie soulevée par le front d'analyse. Simulation pure (sans WebGL) : tableaux
// typés préalloués, aucune allocation par image. Chaque grain représente des éléments RÉELLEMENT
// trouvés par le moteur : l'émission suit la hausse du compteur de candidats, pas une minuterie.

export interface DustOptions {
  capacity: number;
  /** demi-largeur et demi-profondeur de la face supérieure, hauteur de la face */
  halfW: number;
  halfD: number;
  top: number;
}

/** Générateur pseudo-aléatoire déterministe (enregistrements reproductibles). */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Dust {
  readonly cap: number;
  /** x, y, z, taille (unités monde), vie restante normalisée → envoyés tels quels au GPU */
  readonly data: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private span: Float32Array;
  private rnd = mulberry32(7);
  private next = 0;
  private carry = 0;
  alive = 0;
  constructor(private o: DustOptions) {
    this.cap = o.capacity;
    this.data = new Float32Array(this.cap * 5);
    this.vel = new Float32Array(this.cap * 3);
    this.life = new Float32Array(this.cap);
    this.span = new Float32Array(this.cap);
  }

  reset() {
    this.life.fill(0);
    this.data.fill(0);
    this.alive = 0;
    this.carry = 0;
    this.rnd = mulberry32(7);
  }

  /**
   * Émet `count` grains (fraction cumulée d'une image à l'autre) le long du front.
   * `frontAt(rand)` : tire un point (x, z) sur la ligne du front avec le générateur fourni
   * (déterministe : deux enregistrements identiques donnent les mêmes grains).
   */
  emit(count: number, frontAt: (rand: () => number) => [number, number]) {
    this.carry += count;
    let n = Math.floor(this.carry + 1e-9); // 10 × 0,3 doit donner 3, pas 2,999…
    this.carry = Math.max(0, this.carry - n);
    const r = this.rnd;
    while (n-- > 0) {
      const i = this.next;
      this.next = (this.next + 1) % this.cap;
      const [x, z] = frontAt(r);
      const k = i * 5;
      this.data[k] = x + (r() - 0.5) * 0.04;
      this.data[k + 1] = this.o.top + 0.004;
      this.data[k + 2] = z + (r() - 0.5) * 0.04;
      // 75 % de grains fins (≈ 0,7–1,6 px à 1 150 px de large), 25 % plus gros (≈ 1,7–3 px)
      this.data[k + 3] = r() < 0.75 ? 0.0018 + r() * 0.0022 : 0.0042 + r() * 0.003;
      // envol : surtout vers le haut, léger souffle vers l'arrière du front et vers la caméra
      const v = i * 3;
      this.vel[v] = (r() - 0.5) * 0.18;
      this.vel[v + 1] = 0.12 + r() * 0.32;
      this.vel[v + 2] = 0.04 + r() * 0.16;
      this.span[i] = 0.45 + r() * 0.55; // 450–1 000 ms
      this.life[i] = this.span[i];
    }
  }

  /** Avance de `dt` secondes ; `t` sert au champ de turbulence. */
  step(dt: number, t: number) {
    let alive = 0;
    const drag = Math.exp(-1.6 * dt);
    for (let i = 0; i < this.cap; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const k = i * 5;
      const v = i * 3;
      if (this.life[i] <= 0) {
        this.data[k + 4] = 0;
        continue;
      }
      alive++;
      const x = this.data[k];
      const y = this.data[k + 1];
      const z = this.data[k + 2];
      // turbulence douce (somme de sinus, sans divergence notable), flottabilité qui décroît
      const tx = Math.sin(y * 9 + t * 1.3 + z * 4) * 0.35;
      const tz = Math.cos(x * 7 - t * 1.1 + y * 5) * 0.3;
      this.vel[v] = (this.vel[v] + tx * dt) * drag;
      this.vel[v + 1] = (this.vel[v + 1] + 0.05 * dt) * drag;
      this.vel[v + 2] = (this.vel[v + 2] + tz * dt) * drag;
      this.data[k] = x + this.vel[v] * dt;
      this.data[k + 1] = y + this.vel[v + 1] * dt;
      this.data[k + 2] = z + this.vel[v + 2] * dt;
      this.data[k + 4] = this.life[i] / this.span[i];
    }
    this.alive = alive;
  }
}
