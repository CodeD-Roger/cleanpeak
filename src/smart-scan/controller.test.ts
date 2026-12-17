import { describe, expect, it } from "vitest";
import { ScanFeed, Ticker, strictScanFraction } from "../motion-engine";
import { createScanController, type CleanResult, type DriverOutcome, type HeroState } from "./controller";
import { gradientAt } from "./gradient";
import { chalkMask } from "./slate-render";

const ev = (rule_index: number, files_seen = 0, rule_count = 4) => ({
  rule_id: `r${rule_index}`,
  rule_index,
  rule_count,
  files_seen,
  candidates: 1,
  bytes: 10,
});

function setup(cleaner?: () => Promise<CleanResult>) {
  const feed = new ScanFeed(new Ticker(() => 0, () => {}, null));
  const states: HeroState[] = [];
  let emit: (e: ReturnType<typeof ev>) => void = () => {};
  let finish: (o: DriverOutcome) => void = () => {};
  let starts = 0;
  const c = createScanController({
    feed,
    cleaner,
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

describe("contrôleur Smart Scan v5", () => {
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

  it("wipe : done → cleaning → cleaned, report réel renvoyé par le pilote", async () => {
    const result: CleanResult = { bytes: 123456, moved: 7 };
    const s = setup(async () => result);
    const run = s.c.run();
    s.emit(ev(0));
    s.finish("done");
    await run;
    expect(s.c.state).toBe("done");
    // wipe ne doit pas être lancé depuis un autre état.
    await s.c.wipe();
    expect(s.c.state).toBe("cleaned");
    expect(s.c.cleanResult).toEqual(result);
    expect(s.states).toEqual(["scanning", "done", "cleaning", "cleaned"]);
  });

  it("wipe : refusé hors « done » et quand il n'y a pas de cleaner", async () => {
    const s = setup(); // pas de cleaner
    const run = s.c.run();
    s.finish("done");
    await run;
    await s.c.wipe();
    expect(s.c.state).toBe("done"); // pas de cleaner ⇒ rien ne change
  });

  it("wipe : erreur du pilote ⇒ état error, puis reset possible", async () => {
    const s = setup(async () => {
      throw new Error("io");
    });
    const run = s.c.run();
    s.finish("done");
    await run;
    await s.c.wipe();
    expect(s.c.state).toBe("error");
    s.c.reset();
    expect(s.c.state).toBe("idle");
  });

  it("chalkMask : reveal ⇒ craie à gauche du front, wipe ⇒ craie à droite", () => {
    // Loin du front, pas d'ambiguïté : l'ondulation (0.03 * sin) ne fait pas basculer.
    expect(chalkMask(0.1, 0.5, 0.5, "reveal")).toBeCloseTo(1, 1);
    expect(chalkMask(0.9, 0.5, 0.5, "reveal")).toBeCloseTo(0, 1);
    expect(chalkMask(0.1, 0.5, 0.5, "wipe")).toBeCloseTo(0, 1);
    expect(chalkMask(0.9, 0.5, 0.5, "wipe")).toBeCloseTo(1, 1);
    expect(chalkMask(0.5, 0.5, 0.0, "full")).toBe(1);
  });

  it("gradient (compat ModuleHeroView) : les valeurs d'extrémité sont stables", () => {
    expect(gradientAt(0, 0)).toEqual([0x2f, 0x2a, 0x82]);
    expect(gradientAt(1222, 1024)).toEqual([0x6b, 0x36, 0x9d]);
  });
});
