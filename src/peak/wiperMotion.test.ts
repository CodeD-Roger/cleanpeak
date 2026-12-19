import { describe, expect, it } from "vitest";
import { BLADE_PIVOT, frames, pose, sweep, SWEEP_MS } from "./wiperMotion";

describe("essuie-glace", () => {
  it("part de la position de l'image fixe et y revient exactement", () => {
    expect(pose(0)).toEqual({ arm: [1, 0, 0, 1], blade: 0, joint: [...BLADE_PIVOT] });
    expect(sweep(0)).toBe(0);
    expect(sweep(SWEEP_MS)).toBe(0);
    const f = frames();
    expect(f.arm.at(-1)!.transform).toBe(f.arm[0]!.transform);
  });
  it("passe par les articulations relevées", () => {
    for (const [a, x, y] of [[30, 590.265, 251.202], [60, 450.077, 263.764], [95, 280.035, 255.07], [125, 173.351, 252.886]] as const) {
      const [jx, jy] = pose(a).joint;
      expect(Math.hypot(jx - x, jy - y)).toBeLessThan(0.5);
    }
  });
  it("l'articulation va toujours vers la gauche à l'aller", () => {
    let last = Infinity;
    for (let a = 0; a <= 125; a += 2.5) {
      const x = pose(a).joint[0];
      expect(x).toBeLessThan(last);
      last = x;
    }
  });
});
