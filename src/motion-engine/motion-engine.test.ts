import { describe, expect, it } from "vitest";
import { caEaseIn, caEaseInOut, caEaseOut, caItemIn, cubicBezier, curves, spring, springFromFeel, springToCss } from "./easing";
import { FrameStats, Ticker } from "./clock";
import { ProgressFollower, RateMeter } from "./progress";
import { QualityGovernor, initialTier } from "./quality";
import { scanFraction, TraceReplayer, type ScanTrace } from "./scan-events";
import trace from "../lab/traces/scan-30k.json";

describe("courbes", () => {
  it("cubic-bezier respecte les extrémités et la monotonie", () => {
    const e = cubicBezier(0.65, 0, 0.35, 1);
    expect(e(0)).toBe(0);
    expect(e(1)).toBe(1);
    expect(e(0.5)).toBeCloseTo(0.5, 3);
    let prev = 0;
    for (let t = 0; t <= 1; t += 0.01) {
      expect(e(t)).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = e(t);
    }
  });
  it("un ressort converge vers 1 ; amorti critique sans dépassement", () => {
    const crit = spring({ stiffness: 400, damping: 40 });
    expect(crit.dampingRatio).toBeCloseTo(1, 6);
    for (let t = 0; t < 2; t += 0.005) expect(crit.at(t).value).toBeLessThanOrEqual(1 + 1e-9);
    expect(crit.at(2).value).toBeCloseTo(1, 4);
    const bouncy = spring(springFromFeel(400, 0.3));
    let max = 0;
    for (let t = 0; t < 2; t += 0.002) max = Math.max(max, bouncy.at(t).value);
    expect(max).toBeGreaterThan(1.01);
    expect(bouncy.at(3).value).toBeCloseTo(1, 3);
  });
  it("sur-amorti et vitesse initiale", () => {
    const s = spring({ stiffness: 100, damping: 40, velocity: 5 });
    expect(s.at(0).value).toBeCloseTo(0, 9);
    expect(s.at(0).velocity).toBeCloseTo(5, 6);
    expect(s.at(5).value).toBeCloseTo(1, 3);
  });
  it("springFromFeel : la durée perçue est tenue à ±25 %", () => {
    const T = spring(springFromFeel(300, 0)).settleTime(0.005) * 1000;
    expect(T).toBeGreaterThan(200);
    expect(T).toBeLessThan(400);
  });
  it("export CSS linear()", () => {
    const { easing, durationMs } = springToCss(springFromFeel(300));
    expect(easing.startsWith("linear(0")).toBe(true);
    expect(easing.endsWith(", 1)")).toBe(true);
    expect(durationMs).toBeGreaterThan(100);
  });
  it("EaseInEaseOut de Core Animation : la chaîne CSS et la fonction concordent", () => {
    expect(caEaseInOut).toBe("cubic-bezier(0.42, 0, 0.58, 1)");
    expect(caEaseIn).toBe("cubic-bezier(0.42, 0, 1, 1)");
    expect(caEaseOut).toBe("cubic-bezier(0, 0, 0.58, 1)");
    const [x1, y1, x2, y2] = caEaseInOut.match(/[\d.]+/g)!.map(Number);
    const ref = cubicBezier(x1, y1, x2, y2);
    for (let t = 0; t <= 1; t += 0.02) expect(curves.inOut(t)).toBeCloseTo(ref(t), 9);
    expect(curves.inOut(0.5)).toBeCloseTo(0.5, 6);
  });
  it("ressort d'entrée des items : 500 ms exactement, de 0, coupé pendant le dépassement", () => {
    expect(caItemIn.durationMs).toBe(500);
    const pts = caItemIn.easing.slice("linear(".length, -1).split(", ").map(Number);
    expect(pts[0]).toBe(0);
    expect(pts[pts.length - 1]).toBe(1);
    // k = 100, c = 16, m = 1 : ζ = 0,8 ; à 0,5 s le ressort vaut ~1,015, puis saut à 1.
    const peak = Math.max(...pts);
    expect(peak).toBeGreaterThan(1.01);
    expect(peak).toBeLessThan(1.02);
    expect(pts[pts.length - 2]).toBeGreaterThan(1);
    // EaseInEaseOut appliqué au temps du ressort : départ lent, puis montée sans recul.
    expect(pts[1]).toBeLessThan(0.01);
    for (let i = 1; i < pts.length - 1; i++) expect(pts[i]).toBeGreaterThanOrEqual(pts[i - 1]);
  });
});

describe("horloge", () => {
  function fakeClock() {
    const q: ((t: number) => void)[] = [];
    let now = 0;
    const tk = new Ticker((cb) => q.push(cb), () => q.splice(0), null);
    const run = (frames: number, ms = 16.7) => {
      for (let i = 0; i < frames; i++) {
        now += ms;
        const cb = q.shift();
        cb?.(now);
      }
    };
    return { tk, run, pending: () => q.length };
  }
  it("ne tourne que s'il y a des abonnés, et s'arrête fenêtre cachée", () => {
    const { tk, run, pending } = fakeClock();
    expect(tk.running).toBe(false);
    let n = 0;
    const off = tk.add(() => n++);
    run(5);
    expect(n).toBe(5);
    tk.setHidden(true);
    expect(pending()).toBe(0);
    run(5);
    expect(n).toBe(5);
    tk.setHidden(false);
    run(2);
    expect(n).toBe(7);
    off();
    expect(tk.running).toBe(false);
  });
  it("statistiques d'images", () => {
    const s = new FrameStats();
    for (let i = 0; i < 100; i++) s.push(i < 95 ? 16.7 : 50);
    expect(s.fps).toBeGreaterThan(50);
    expect(s.long).toBe(5);
  });
});

describe("progression réelle", () => {
  it("ne recule jamais, ne dépasse jamais le réel, n'atteint 1 qu'à la fin", () => {
    const f = new ProgressFollower();
    f.set(0.5);
    let v = 0;
    for (let i = 0; i < 200; i++) {
      const nv = f.step(16.7);
      expect(nv).toBeGreaterThanOrEqual(v);
      expect(nv).toBeLessThanOrEqual(0.5);
      v = nv;
    }
    f.set(0.2); // retour en arrière ignoré
    expect(f.step(16.7)).toBeGreaterThanOrEqual(v);
    f.set(1);
    for (let i = 0; i < 300; i++) f.step(16.7);
    expect(f.finished).toBe(false);
    f.complete();
    for (let i = 0; i < 300; i++) f.step(16.7);
    expect(f.finished).toBe(true);
  });
  it("mode interpolé (strokeEnd) : chaque palier en 389 ms EaseInEaseOut, depuis la valeur affichée", () => {
    const f = new ProgressFollower();
    f.setTween({ durationMs: 389, easing: curves.inOut });
    const dt = 389 / 10;
    f.set(0.5);
    let v = 0;
    for (let i = 1; i <= 10; i++) {
      // Échantillons répétés à la même valeur (événements dans une règle) : pas de redémarrage.
      f.set(0.5);
      const nv = f.step(dt);
      expect(nv).toBeGreaterThanOrEqual(v);
      expect(nv).toBeLessThanOrEqual(0.5);
      if (i === 5) expect(nv).toBeCloseTo(0.25, 6); // courbe symétrique : mi-temps = mi-course
      v = nv;
    }
    expect(v).toBeCloseTo(0.5, 6); // 389 ms (à l'arrondi de 10 × 38,9 près)
    expect(f.step(dt)).toBe(0.5); // temps borné à la durée : cible exacte
    // Nouveau palier en cours de route : repart de la valeur affichée, sans saut.
    f.set(0.8);
    f.step(dt);
    f.step(dt);
    const shown = f.step(dt);
    f.set(0.9);
    const after = f.step(dt);
    expect(after).toBeGreaterThanOrEqual(shown);
    expect(after - shown).toBeLessThan(0.05 * (0.9 - shown)); // départ lent (ease-in)
    for (let i = 0; i < 9; i++) f.step(dt);
    expect(f.step(dt)).toBe(0.9);
    expect(f.finished).toBe(false);
    f.set(0.2); // retour en arrière ignoré
    expect(f.step(dt)).toBe(0.9);
    f.complete();
    for (let i = 0; i < 9; i++) expect(f.step(dt)).toBeLessThan(1);
    expect(f.finished).toBe(false); // pas avant la fin de la courbe (ScanFeed cesse alors d'avancer)
    f.step(dt);
    expect(f.step(dt)).toBe(1);
    expect(f.finished).toBe(true);
  });
  it("débit", () => {
    const r = new RateMeter(100);
    for (let t = 0; t <= 2000; t += 100) r.sample(t * 10, t);
    expect(r.rate).toBeGreaterThan(9000);
  });
});

describe("événements du moteur", () => {
  it("fraction monotone sur une trace réelle, terminée par onDone", () => {
    const t = trace as unknown as ScanTrace;
    expect(t.kind).toBe("cleanpeak-scan-trace");
    let last = 0;
    let done = false;
    const r = new TraceReplayer(t, (p) => {
      const f = scanFraction(p);
      expect(f).toBeGreaterThanOrEqual(last - 1e-9);
      last = f;
    }, () => (done = true), 4);
    for (let i = 0; i < 2000 && !done; i++) r.step(16.7);
    expect(done).toBe(true);
    expect(last).toBeLessThanOrEqual(1);
  });
});

describe("qualité", () => {
  it("niveau initial et rétrogradation sans remontée", () => {
    expect(initialTier({ reducedMotion: true })).toBe("reduced");
    expect(initialTier({ reducedMotion: false, cores: 2 })).toBe("low");
    expect(initialTier({ reducedMotion: false, cores: 16, memoryGb: 16 })).toBe("full");
    const g = new QualityGovernor("full");
    const s = new FrameStats();
    for (let i = 0; i < 100; i++) s.push(40);
    g.observe(s);
    expect(g.tier).toBe("balanced");
    for (let i = 0; i < 100; i++) s.push(10);
    g.observe(s);
    expect(g.tier).toBe("balanced");
  });
});

describe("horloge : observateurs passifs", () => {
  it("un observateur ne garde pas l'horloge éveillée", () => {
    const cbs: ((t: number) => void)[] = [];
    const t = new Ticker((cb) => (cbs.push(cb), cbs.length), () => {}, null);
    let seen = 0;
    t.observe(() => seen++);
    expect(t.running).toBe(false);
    const off = t.add(() => {});
    expect(t.running).toBe(true);
    cbs.shift()!(16);
    expect(seen).toBe(1);
    off();
    expect(t.running).toBe(false);
  });
});
