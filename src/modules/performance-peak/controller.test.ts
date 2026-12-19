// Tests contrôleur Performance — Vague 3 fidélité modèle.
//
// Couvre les deux branches : avec pilote (flux Smart Care classique) et sans (état
// « unavailable » conformément à la règle « bouton actif = fonction réelle »).

import { describe, expect, it } from "vitest";
import { ScanFeed, Ticker } from "../../motion-engine";
import {
  createPerformanceController,
  PERF_CATEGORIES,
  type DriverOutcome,
  type PerformanceState,
} from "./controller";

const ev = (rule_index: number, files_seen = 0, rule_count = 3) => ({
  // modèle Performance a 3 catégories (spec §4.4) : maintenance, login, background.
  rule_id: PERF_CATEGORIES[rule_index] ?? "maintenance",
  rule_index,
  rule_count,
  files_seen,
  candidates: 1,
  bytes: 10,
});

function setup(withDriver = true) {
  const feed = new ScanFeed(new Ticker(() => 0, () => {}, null));
  const states: PerformanceState[] = [];
  let emit: (e: ReturnType<typeof ev>) => void = () => {};
  let finish: (o: DriverOutcome) => void = () => {};
  let starts = 0;
  const c = createPerformanceController({
    feed,
    onState: (s) => states.push(s),
    driver: withDriver
      ? (onEvent) => {
          starts++;
          emit = onEvent;
          return new Promise((ok) => (finish = ok));
        }
      : null,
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

describe("contrôleur Performance", () => {
  it("expose les trois catégories modèle dans l'ordre maintenance → login → background", () => {
    expect(PERF_CATEGORIES).toEqual(["maintenance", "login", "background"]);
  });

  it("sans pilote : bascule en 'unavailable' au premier run, pas d'événement", async () => {
    const s = setup(false);
    expect(s.c.state).toBe("intro");
    await s.c.run();
    expect(s.c.state).toBe("unavailable");
    expect(s.states).toEqual(["unavailable"]);
    // reset depuis unavailable ramène à intro.
    s.c.reset();
    expect(s.c.state).toBe("intro");
    expect(s.states.at(-1)).toBe("intro");
  });

  it("avec pilote : intro → scanning → results, 100 % seulement à la résolution réelle", async () => {
    const s = setup();
    expect(s.c.state).toBe("intro");
    const run = s.c.run();
    // Re-clic ignoré pendant scanning.
    void s.c.run();
    void s.c.run();
    expect(s.starts()).toBe(1);
    s.emit(ev(1)); // maintenance terminée, login commence (rule_count=3, rule_index=1)
    expect(s.feed.follower.real).toBeCloseTo(1 / 3);
    s.emit(ev(2, 1e9)); // background, beaucoup de fichiers vus : jamais 1 avant la fin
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
    s.emit(ev(1));
    expect(s.feed.last).toBeNull(); // feed.reset() en fin non-done
    const again = s.c.run();
    s.c.dispose();
    s.emit(ev(1));
    s.finish("done");
    await again;
    expect(s.feed.last).toBeNull();
  });

  it("pilote qui lève → état error sans crash", async () => {
    const feed = new ScanFeed(new Ticker(() => 0, () => {}, null));
    const c = createPerformanceController({
      feed,
      onState: () => {},
      driver: async () => {
        throw new Error("boom");
      },
    });
    await c.run();
    expect(c.state).toBe("error");
  });
});
