// Tests contrôleur Smart Care — Vague 2 fidélité modèle.

import { describe, expect, it } from "vitest";
import { ScanFeed, Ticker, strictScanFraction } from "../motion-engine";
import { createCareController, type CareState, type DriverOutcome } from "./controller";
import { HERO_DIAMETER, sizeCanvas } from "./hero";

const ev = (rule_index: number, files_seen = 0, rule_count = 4) => ({
  rule_id: `r${rule_index}`,
  rule_index,
  rule_count,
  files_seen,
  candidates: 1,
  bytes: 10,
});

function setup() {
  const feed = new ScanFeed(new Ticker(() => 0, () => {}, null));
  const states: CareState[] = [];
  let emit: (e: ReturnType<typeof ev>) => void = () => {};
  let finish: (o: DriverOutcome) => void = () => {};
  let starts = 0;
  const c = createCareController({
    feed,
    onState: (s) => states.push(s),
    driver: (onEvent) => {
      starts++;
      emit = onEvent;
      return new Promise((ok) => (finish = ok));
    },
    now: () => 0,
  });
  return {
    c,
    feed,
    states,
    emit: (e: ReturnType<typeof ev>) => emit(e),
    finish: (o: DriverOutcome) => finish(o),
    starts: () => starts,
  };
}

describe("contrôleur Smart Care", () => {
  it("intro → scanning → results, 100 % seulement à la résolution réelle", async () => {
    const s = setup();
    expect(s.c.state).toBe("intro");
    const run = s.c.run();
    // Re-clic ignoré pendant scanning.
    void s.c.run();
    void s.c.run();
    expect(s.starts()).toBe(1);
    s.emit(ev(1));
    expect(s.feed.follower.real).toBeCloseTo(0.25);
    s.emit(ev(3, 1e9)); // dernière règle quasi finie : jamais 1 avant la fin
    expect(s.feed.follower.real).toBeLessThan(1);
    s.finish("done");
    await run;
    expect(s.c.state).toBe("results");
    expect(s.feed.follower.real).toBe(1);
    expect(s.states).toEqual(["scanning", "results"]);
  });

  it("reset depuis results ramène à intro ; refuse pendant scanning", async () => {
    const s = setup();
    const run = s.c.run();
    s.c.reset(); // ignoré : scanning
    expect(s.c.state).toBe("scanning");
    s.finish("done");
    await run;
    expect(s.c.state).toBe("results");
    s.c.reset();
    expect(s.c.state).toBe("intro");
    expect(s.states.at(-1)).toBe("intro");
  });

  it("cancelled et error permettent une reprise ; busy expose l'indicateur", async () => {
    const s = setup();
    const r1 = s.c.run();
    s.finish("cancelled");
    await r1;
    expect(s.c.state).toBe("cancelled");
    const r2 = s.c.run();
    s.finish("busy");
    await r2;
    expect(s.c.state).toBe("error");
    expect(s.c.busy).toBe(true);
    const r3 = s.c.run();
    s.finish("done");
    await r3;
    expect(s.c.state).toBe("results");
    expect(s.c.busy).toBe(false);
  });

  it("événements tardifs ignorés après fin et après dispose()", async () => {
    const s = setup();
    const run = s.c.run();
    s.emit(ev(1));
    s.finish("cancelled");
    await run;
    s.emit(ev(2));
    expect(s.feed.last).toBeNull(); // feed.reset() en fin d'analyse non-done
    const again = s.c.run();
    s.c.dispose();
    s.emit(ev(3));
    s.finish("done");
    await again;
    expect(s.feed.last).toBeNull();
  });

  it("pilote qui lève → état error sans crash", async () => {
    const feed = new ScanFeed(new Ticker(() => 0, () => {}, null));
    const c = createCareController({
      feed,
      onState: () => {},
      driver: async () => {
        throw new Error("boom");
      },
    });
    await c.run();
    expect(c.state).toBe("error");
  });

  it("fraction stricte : indéterminé tant qu'aucune règle n'est terminée", () => {
    expect(strictScanFraction(ev(0, 1e9))).toBe(0);
    expect(strictScanFraction(ev(2, 1e9))).toBe(0.5);
    expect(strictScanFraction(ev(0, 5, 0))).toBeNull();
  });

  it("hero canvas : sizeCanvas applique le DPR et renvoie une taille physique entière", () => {
    const c = document.createElement("canvas");
    const dpr = sizeCanvas(c, HERO_DIAMETER);
    expect(dpr).toBeGreaterThanOrEqual(1);
    expect(c.width).toBe(Math.round(HERO_DIAMETER * dpr));
    expect(c.height).toBe(Math.round(HERO_DIAMETER * dpr));
    expect(c.style.width).toBe(`${HERO_DIAMETER}px`);
  });
});
