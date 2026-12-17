import { describe, expect, it } from "vitest";
import { ScanFeed, Ticker, strictScanFraction } from "../motion-engine";
import { createScanController, type DriverOutcome, type HeroState } from "./controller";
import { gradientAt } from "./gradient";
import { scanPhase, PHASE_REST, PHASE_WAVE_END } from "./SmartScanView";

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
  const states: HeroState[] = [];
  let emit: (e: ReturnType<typeof ev>) => void = () => {};
  let finish: (o: DriverOutcome) => void = () => {};
  let starts = 0;
  const c = createScanController({
    feed,
    onState: (s) => states.push(s),
    driver: (onEvent) => {
      starts++;
      emit = onEvent;
      return new Promise((ok) => (finish = ok));
    },
    now: () => 0,
  });
  return { c, feed, states, emit: (e: ReturnType<typeof ev>) => emit(e), finish: (o: DriverOutcome) => finish(o), starts: () => starts };
}

describe("contrôleur Smart Scan", () => {
  it("une seule analyse malgré les doubles clics, 100 % seulement à la fin réelle", async () => {
    const s = setup();
    const run = s.c.run();
    void s.c.run();
    void s.c.run();
    expect(s.starts()).toBe(1);
    s.emit(ev(1));
    s.emit(ev(0)); // régression ignorée
    expect(s.feed.follower.real).toBeCloseTo(0.25);
    s.emit(ev(3, 1e9)); // dernière règle quasi finie : jamais 1 avant la fin
    expect(s.feed.follower.real).toBeLessThan(1);
    s.finish("done");
    await run;
    expect(s.c.state).toBe("done");
    expect(s.feed.follower.real).toBe(1);
    expect(s.states).toEqual(["scanning", "done"]);
  });

  it("ignore les événements tardifs après la fin et après démontage", async () => {
    const s = setup();
    const run = s.c.run();
    s.emit(ev(1));
    s.finish("cancelled");
    await run;
    expect(s.c.state).toBe("cancelled");
    s.emit(ev(3));
    expect(s.feed.last).toBeNull();
    const again = s.c.run();
    s.c.dispose();
    s.emit(ev(2));
    s.finish("done");
    await again;
    expect(s.feed.last).toBeNull();
    expect(s.states.at(-1)).toBe("scanning");
  });

  it("erreur (ou pilote qui lève) puis reprise", async () => {
    const s = setup();
    const run = s.c.run();
    s.finish("error");
    await run;
    expect(s.c.state).toBe("error");
    const retry = s.c.run();
    expect(s.starts()).toBe(2);
    s.finish("busy");
    await retry;
    expect(s.c.state).toBe("error");
    expect(s.c.busy).toBe(true);
    const failing = createScanController({ feed: s.feed, onState: () => {}, driver: async () => { throw new Error("x"); } });
    await failing.run();
    expect(failing.state).toBe("error");
  });

  it("fraction stricte : règles terminées seulement, indéterminé si le total n'est pas fiable", () => {
    expect(strictScanFraction(ev(0, 1e9))).toBe(0);
    expect(strictScanFraction(ev(3, 1e9))).toBe(0.75);
    expect(strictScanFraction(ev(0, 5, 0))).toBeNull();
  });

  it("phase de la dalle bornée, fond conforme aux relevés de la maquette", () => {
    expect(scanPhase(0)).toBe(PHASE_REST);
    expect(scanPhase(1)).toBe(PHASE_WAVE_END);
    expect(scanPhase(7)).toBe(PHASE_WAVE_END);
    expect(gradientAt(0, 0)).toEqual([0x2f, 0x2a, 0x82]);
    expect(gradientAt(1222, 1024)).toEqual([0x6b, 0x36, 0x9d]);
  });
});
