// Horloge unique : une seule boucle requestAnimationFrame pour toutes les animations, active
// seulement s'il y a des abonnés, suspendue quand la fenêtre est cachée ou réduite.

export type FrameCallback = (dtMs: number, nowMs: number) => void;

const STATS = 120; // ~2 s à 60 i/s

export class FrameStats {
  private buf = new Float64Array(STATS);
  private n = 0;
  private i = 0;
  /** Images de plus de 2 × 16,7 ms depuis le dernier `reset`. */
  long = 0;
  push(dt: number) {
    this.buf[this.i] = dt;
    this.i = (this.i + 1) % STATS;
    this.n = Math.min(this.n + 1, STATS);
    if (dt > 33.4) this.long++;
  }
  get count() {
    return this.n;
  }
  /** Images par seconde moyennes sur la fenêtre glissante. */
  get fps() {
    if (!this.n) return 0;
    let s = 0;
    for (let k = 0; k < this.n; k++) s += this.buf[k];
    return s > 0 ? (1000 * this.n) / s : 0;
  }
  /** 95ᵉ centile de la durée d'image (ms). */
  get p95() {
    if (!this.n) return 0;
    const a = Array.from(this.buf.subarray(0, this.n)).sort((x, y) => x - y);
    return a[Math.min(a.length - 1, Math.floor(a.length * 0.95))];
  }
  reset() {
    this.n = 0;
    this.i = 0;
    this.long = 0;
  }
}

type Raf = (cb: (t: number) => void) => number;
type Caf = (id: number) => void;

export class Ticker {
  readonly stats = new FrameStats();
  private scale = 1;
  private anims = new Set<Animation>();
  /** Facteur de vitesse (le Lab ralentit ; 1 en production). S'applique aussi aux animations
   *  WAAPI enregistrées par `track`. */
  get timeScale() {
    return this.scale;
  }
  set timeScale(v: number) {
    this.scale = v;
    for (const a of this.anims) a.playbackRate = v;
  }
  /** Fait suivre à une animation WAAPI la vitesse de l'horloge (ralenti, pause du Lab). */
  track<A extends Animation>(a: A): A {
    a.playbackRate = this.scale;
    this.anims.add(a);
    const drop = () => this.anims.delete(a);
    a.addEventListener("finish", drop);
    a.addEventListener("cancel", drop);
    return a;
  }
  private subs = new Set<FrameCallback>();
  private id: number | null = null;
  private last: number | null = null;
  private hidden = false;

  constructor(
    private raf: Raf = (cb) => requestAnimationFrame(cb),
    private caf: Caf = (id) => cancelAnimationFrame(id),
    doc: Document | null = typeof document !== "undefined" ? document : null,
  ) {
    doc?.addEventListener("visibilitychange", () => this.setHidden(doc.visibilityState === "hidden"));
  }

  private watchers = new Set<FrameCallback>();
  /** Observateur passif : appelé à chaque image calculée, mais ne garde PAS l'horloge éveillée
   *  (surveillance des performances). Sans abonné actif, plus aucune image n'est demandée. */
  observe(cb: FrameCallback): () => void {
    this.watchers.add(cb);
    return () => this.watchers.delete(cb);
  }
  /** Nombre d'abonnés actifs (instrumentation). */
  get activeCount() {
    return this.subs.size;
  }

  /** Abonne `cb` ; renvoie la fonction de désabonnement. */
  add(cb: FrameCallback): () => void {
    this.subs.add(cb);
    this.wake();
    return () => {
      this.subs.delete(cb);
      if (!this.subs.size) this.sleep();
    };
  }

  /** Fenêtre cachée ou réduite : plus aucune image calculée. */
  setHidden(h: boolean) {
    this.hidden = h;
    if (h) this.sleep();
    else this.wake();
  }

  /**
   * Horloge pilotée (enregistrement image par image) : plus de requestAnimationFrame, chaque
   * appel de la fonction rendue avance d'exactement `dtMs`. Rend le rendu déterministe quelle
   * que soit la vitesse réelle de la machine (VPS sans GPU, rendu logiciel).
   */
  manual(): (dtMs: number) => void {
    this.sleep();
    let now = 0;
    let pending: ((t: number) => void) | null = null;
    let ids = 0;
    this.raf = (cb) => {
      pending = cb;
      return ++ids;
    };
    this.caf = () => {
      pending = null;
    };
    this.wake();
    return (dtMs: number) => {
      now += dtMs;
      // première image : `frame` suppose 16,7 ms ; ensuite l'écart réel entre appels
      if (this.last === null) this.last = now - dtMs;
      const cb = pending;
      pending = null;
      cb?.(now);
    };
  }

  get running() {
    return this.id !== null;
  }

  private wake() {
    if (this.id !== null || this.hidden || !this.subs.size) return;
    this.last = null;
    this.id = this.raf(this.frame);
  }

  private sleep() {
    if (this.id !== null) this.caf(this.id);
    this.id = null;
    this.last = null;
  }

  private frame = (now: number) => {
    this.id = null;
    // Après une pause, la première image ne rattrape pas le temps écoulé.
    const raw = this.last === null ? 16.7 : Math.min(now - this.last, 100);
    this.last = now;
    this.stats.push(raw);
    const dt = raw * this.timeScale;
    for (const cb of [...this.subs]) cb(dt, now);
    for (const cb of this.watchers) cb(dt, now);
    if (this.subs.size && !this.hidden) this.id = this.raf(this.frame);
  };
}

export const ticker = new Ticker();
