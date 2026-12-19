import { describe, expect, it } from "vitest";
import { AMPLITUDE, REST, pose, rotation } from "./motion";

describe("disque 3D : mouvement", () => {
  it("part exactement de la pose de l'image fixe", () => {
    expect(pose(0)).toEqual({ x: REST.x, y: REST.y, scale: 1 });
  });
  it("reste dans l'amplitude prévue et ne saute jamais", () => {
    let prev = pose(0);
    for (let t = 16; t < 30_000; t += 16) {
      const p = pose(t);
      expect(Math.hypot(p.x - REST.x, p.y - REST.y)).toBeLessThanOrEqual(AMPLITUDE * 1.18 * 1.1 + 1e-9);
      expect(Math.abs(p.x - prev.x) + Math.abs(p.y - prev.y)).toBeLessThan(0.02);
      prev = p;
    }
  });
  it("donne une rotation orthonormée", () => {
    const m = rotation(0.4, -0.3);
    const col = (i: number) => [m[i * 3], m[i * 3 + 1], m[i * 3 + 2]];
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++) {
        const d = col(i).reduce((s, v, k) => s + v * col(j)[k], 0);
        expect(d).toBeCloseTo(i === j ? 1 : 0, 6);
      }
  });
});
