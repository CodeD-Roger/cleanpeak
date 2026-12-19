// Tests contrôleur Protection — Vague 3 fidélité modèle.
//
// Couvre les deux branches : avec pilote (flux Smart Care classique) et sans (état
// « unavailable » conformément à la règle « bouton actif = fonction réelle »).

import { describe, expect, it } from "vitest";
import { ScanFeed, Ticker } from "../../motion-engine";
import {
  createProtectionController,
  type DriverOutcome,
  type ProtectionState,
} from "./controller";

const ev = (rule_index: number, files_seen = 0, rule_count = 2) => ({
  // modèle Protection fait 2 passes : malware puis privacy (spec §3.5).
  rule_id: rule_index === 0 ? "malware" : "privacy",
  rule_index,
  rule_count,
  files_seen,
  candidates: 1,
  bytes: 10,
});

function setup(withDriver = true) {
  const feed = new ScanFeed(new Ticker(() => 0, () => {}, null));
  const states: ProtectionState[] = [];
  let emit: (e: ReturnType<typeof ev>) => void = () => {};
  let finish: (o: DriverOutcome) => void = () => {};
  let starts = 0;
  const c = createProtectionController({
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

describe("contrôleur Protection", () => {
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
    s.emit(ev(1)); // malware terminé, privacy démarre
    expect(s.feed.follower.real).toBeCloseTo(0.5);
    s.emit(ev(1, 1e9)); // toujours sur privacy, beaucoup de fichiers vus : jamais 1 avant la fin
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
    const c = createProtectionController({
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
