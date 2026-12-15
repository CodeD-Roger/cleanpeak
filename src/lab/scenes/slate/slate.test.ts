import { describe, expect, it } from "vitest";
import { DONE_SETTLE_MS, donePose, REST, reducedPose, resetPose, scanningPose, TIMING } from "./choreography";
import { Dust, mulberry32 } from "./dust";
import { buildSlab, roundedOutline } from "./geometry";

describe("géométrie de l'ardoise", () => {
  const spec = { width: 2, depth: 1.3, height: 0.07, corner: 0.085, bevel: 0.026, cornerSegs: 6, bevelSegs: 4 };
  const m = buildSlab(spec);

  it("normales unitaires et indices valides", () => {
    const n = m.positions.length / 3;
    for (let i = 0; i < n; i++) {
      const l = Math.hypot(m.normals[i * 3], m.normals[i * 3 + 1], m.normals[i * 3 + 2]);
      expect(l).toBeCloseTo(1, 5);
    }
    for (const i of m.indices) expect(i).toBeLessThan(n);
    expect(m.indices.length % 3).toBe(0);
  });

  it("tient dans la boîte annoncée", () => {
    for (let i = 0; i < m.positions.length; i += 3) {
      expect(Math.abs(m.positions[i])).toBeLessThanOrEqual(1 + 1e-6);
      expect(m.positions[i + 1]).toBeGreaterThanOrEqual(-1e-6);
      expect(m.positions[i + 1]).toBeLessThanOrEqual(0.07 + 1e-6);
      expect(Math.abs(m.positions[i + 2])).toBeLessThanOrEqual(0.65 + 1e-6);
    }
  });

  it("contour fermé, normales extérieures", () => {
    const { p, n } = roundedOutline(2, 1.3, 0.1, 4);
    for (let i = 0; i < p.length; i++) expect(p[i][0] * n[i][0] + p[i][1] * n[i][1]).toBeGreaterThan(0);
  });
});

describe("poussière", () => {
  it("déterministe et sans fuite : tous les grains finissent par mourir", () => {
    const run = () => {
      const d = new Dust({ capacity: 64, halfW: 1, halfD: 0.65, top: 0.07 });
      d.emit(40.6, (r) => [r() - 0.5, r() - 0.5]);
      for (let i = 0; i < 10; i++) d.step(1 / 60, i / 60);
      return { alive: d.alive, snap: Array.from(d.data.slice(0, 10)), d };
    };
    const a = run();
    const b = run();
    expect(a.alive).toBe(40);
    expect(a.snap).toEqual(b.snap);
    for (let i = 0; i < 400; i++) a.d.step(1 / 60, i / 60);
    expect(a.d.alive).toBe(0);
  });

  it("émission fractionnaire cumulée", () => {
    const d = new Dust({ capacity: 16, halfW: 1, halfD: 1, top: 0 });
    for (let i = 0; i < 10; i++) d.emit(0.3, () => [0, 0]);
    d.step(0.001, 0);
    expect(d.alive).toBe(3);
  });

  it("générateur reproductible", () => {
    const a = mulberry32(1);
    const b = mulberry32(1);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});

describe("chorégraphie", () => {
  it("contexte d'abord, objet ensuite", () => {
    const early = scanningPose(TIMING.liftDelayMs - 1);
    expect(early.light).toBeGreaterThan(0);
    expect(early.lift).toBe(0);
    expect(scanningPose(TIMING.frontInDelayMs).front).toBe(0);
  });

  it("le ressort de soulèvement se pose sans grand dépassement", () => {
    let max = 0;
    for (let t = 0; t < 2000; t += 5) max = Math.max(max, scanningPose(t).lift);
    expect(max).toBeGreaterThan(1);
    expect(max).toBeLessThan(1.05);
    expect(scanningPose(2000).lift).toBeCloseTo(1, 2);
  });

  it("fin : la lumière se pose et le résultat arrive après le reflet", () => {
    const from = scanningPose(3000);
    expect(donePose(TIMING.resultDelayMs - 1, from).result).toBe(0);
    const peak = donePose(TIMING.bloomPeakMs, from).bloom;
    expect(peak).toBeCloseTo(TIMING.bloomGain, 5);
    const end = donePose(DONE_SETTLE_MS, from);
    expect(end.bloom).toBe(0);
    expect(end.result).toBe(1);
    expect(end.front).toBe(0);
    expect(end.glint).toBeGreaterThan(1.2); // hors de la pierre : plus rien de visible
  });

  it("retour au repos et mouvement réduit", () => {
    const from = donePose(DONE_SETTLE_MS, scanningPose(3000));
    expect(resetPose(TIMING.resetMs, from)).toEqual({ ...REST, glint: -0.3 });
    expect(reducedPose("scanning", 1000).lift).toBe(0);
    expect(reducedPose("done", 150).result).toBe(1);
  });
});
