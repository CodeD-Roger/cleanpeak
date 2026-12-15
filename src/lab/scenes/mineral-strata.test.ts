import { describe, expect, it } from "vitest";
import { buildFragments, buildGrainData, buildLayers, hash2, seededRng } from "./MineralStrata";

describe("strates minérales – fonctions pures", () => {
  it("hash2 : sortie dans [0, 1) et déterministe", () => {
    for (let x = 0; x < 8; x++) {
      for (let y = 0; y < 8; y++) {
        const v = hash2(x, y);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThan(1);
        expect(v).toBe(hash2(x, y));
      }
    }
  });

  it("seededRng : séquences déterministes dans [0, 1)", () => {
    const rng1 = seededRng(42);
    const rng2 = seededRng(42);
    for (let i = 0; i < 20; i++) {
      const v = rng1();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      expect(rng2()).toBe(v);
    }
    expect(seededRng(1)()).not.toBe(seededRng(2)());
  });

  it("buildLayers : count correct, somme hFrac ≈ 1, yFrac croissant", () => {
    for (const count of [3, 5, 6, 8]) {
      const layers = buildLayers(count);
      expect(layers.length).toBe(count);
      const sum = layers.reduce((s, l) => s + l.hFrac, 0);
      expect(sum).toBeCloseTo(1, 10);
      let prev = 0;
      for (const l of layers) {
        expect(l.yFrac).toBeCloseTo(prev, 10);
        expect(l.colorIdx).toBeGreaterThanOrEqual(0);
        expect(l.hFrac).toBeGreaterThan(0);
        prev += l.hFrac;
      }
    }
  });

  it("buildLayers : reproductible (même seed)", () => {
    const a = buildLayers(6);
    const b = buildLayers(6);
    for (let i = 0; i < a.length; i++) {
      expect(a[i].hFrac).toBe(b[i].hFrac);
      expect(a[i].colorIdx).toBe(b[i].colorIdx);
    }
  });

  it("buildFragments : count, positions dans les bornes, déterministe", () => {
    const layers = buildLayers(6);
    const frags = buildFragments(layers, 4);
    expect(frags.length).toBe(4);
    for (const f of frags) {
      expect(f.xFrac).toBeGreaterThanOrEqual(0.1);
      expect(f.xFrac).toBeLessThan(0.65);
      expect(f.wFrac).toBeGreaterThan(0);
      expect(f.hFrac).toBeGreaterThan(0);
      expect(f.hFrac).toBeLessThanOrEqual(1);
      expect(f.layerIdx).toBeGreaterThanOrEqual(0);
      expect(f.layerIdx).toBeLessThan(layers.length);
    }
    // Reproductible
    const frags2 = buildFragments(layers, 4);
    for (let i = 0; i < frags.length; i++) {
      expect(frags2[i].xFrac).toBe(frags[i].xFrac);
    }
  });

  it("buildFragments : count=0 renvoie []", () => {
    expect(buildFragments(buildLayers(6), 0)).toHaveLength(0);
  });

  it("buildGrainData : taille correcte, valeurs dans [0, 255], alpha = 255", () => {
    const color: [number, number, number] = [0x2d, 0x34, 0x47];
    const d = buildGrainData(16, 8, color, 0.6);
    expect(d.length).toBe(16 * 8 * 4);
    for (let i = 0; i < d.length; i += 4) {
      expect(d[i]).toBeGreaterThanOrEqual(0);
      expect(d[i]).toBeLessThanOrEqual(255);
      expect(d[i + 3]).toBe(255);
    }
  });

  it("buildGrainData : grainAmt=0 → couleur exacte", () => {
    const color: [number, number, number] = [0x2d, 0x34, 0x47];
    const d = buildGrainData(4, 4, color, 0);
    for (let i = 0; i < d.length; i += 4) {
      expect(d[i]).toBe(color[0]);
      expect(d[i + 1]).toBe(color[1]);
      expect(d[i + 2]).toBe(color[2]);
    }
  });
});
