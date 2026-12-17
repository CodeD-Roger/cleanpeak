import { describe, expect, it } from "vitest";
import { endPhase, sample, totalMs, type Timing } from "./timeline";
import { widenVertex } from "./display";
import { MODULES, MODULE_IDS, isModuleRoute } from "./modules";
import { ACCENT_RGB, MODULE_TINT, mixTint, slateAt, SLATE } from "./backdrop";
import { fr } from "../i18n/fr";

const withAction: Timing = { analysisMs: 3800, holdMs: 733, actionMs: 1767 };
const analysisOnly: Timing = { analysisMs: 4000, holdMs: 733, actionMs: 0 };

describe("chronologie de l'aperçu", () => {
  it("enchaîne analyse, pause et action, puis s'arrête à la phase 2", () => {
    expect(totalMs(withAction)).toBe(6300);
    expect(sample(withAction, 0)).toEqual({ stage: "analysis", phase: 0, progress: 0 });
    expect(sample(withAction, 1900).phase).toBeCloseTo(0.5);
    expect(sample(withAction, 4000)).toMatchObject({ stage: "hold", phase: 1 });
    expect(sample(withAction, 3800 + 733 + 1767 / 2)).toMatchObject({ stage: "action" });
    expect(sample(withAction, 3800 + 733 + 1767 / 2).phase).toBeCloseTo(1.5);
    expect(sample(withAction, 99999)).toEqual({ stage: "done", phase: 2, progress: 1 });
  });

  it("sans action, ignore la pause et finit à la phase 1", () => {
    expect(totalMs(analysisOnly)).toBe(4000);
    expect(endPhase(analysisOnly)).toBe(1);
    expect(sample(analysisOnly, 3999).stage).toBe("analysis");
    expect(sample(analysisOnly, 4000)).toEqual({ stage: "done", phase: 1, progress: 1 });
  });

  it("borne les entrées absurdes", () => {
    expect(sample(withAction, -50).phase).toBe(0);
    expect(sample(withAction, Number.NaN).phase).toBe(0);
    for (let e = 0; e <= 7000; e += 37) {
      const s = sample(withAction, e);
      expect(s.progress).toBeGreaterThanOrEqual(0);
      expect(s.progress).toBeLessThanOrEqual(1);
      expect(s.phase).toBeLessThanOrEqual(2);
    }
  });
});

describe("enveloppe du shader de sommets", () => {
  it("renomme main et corrige la projection horizontale", () => {
    const out = widenVertex("#version 300 es\nvoid main(){\n gl_Position=vec4(0);\n}\n", 1.5);
    expect(out).toContain("void cpScene(){");
    expect(out).toMatch(/void main\(\)\{cpScene\(\);gl_Position\.x\/=1\.5000;\}/);
    expect(out.match(/void main/g)).toHaveLength(1);
  });
  it("refuse un shader sans main", () => {
    expect(() => widenVertex("void other(){}")).toThrow();
  });
});

describe("modules en volume", () => {
  it("chaque module a ses textes, une durée et une image de repos", () => {
    for (const id of MODULE_IDS) {
      const m = MODULES[id];
      expect(isModuleRoute(id)).toBe(true);
      expect(m.timing.analysisMs).toBeGreaterThan(0);
      expect(m.stills.rest).toBeTruthy();
      for (const k of ["title", "text", "analysis", "action", "actionNote"]) expect(fr).toHaveProperty(`m3d.${id}.${k}`);
      if (m.link) expect(fr).toHaveProperty(m.link.key);
    }
    expect(isModuleRoute("cleanup")).toBe(false);
  });

  it("aucun verdict simulé : la détection de menaces s'arrête à la fin de l'analyse", () => {
    expect(MODULES.threats.timing.actionMs).toBe(0);
    expect(MODULES.threats.link).toMatchObject({ kind: "route", route: "security" });
  });

  it("une image de fin existe pour chaque module qui a une action", () => {
    for (const id of MODULE_IDS) {
      const m = MODULES[id];
      expect(!!m.stills.end, id).toBe(m.timing.actionMs > 0);
    }
  });

  it("les shaders sont en ASCII (exigence GLSL ES)", () => {
    for (const id of MODULE_IDS) {
      const { vertex, fragment } = MODULES[id].scene;
      expect(/^[\x00-\x7f]*$/.test(vertex + fragment), id).toBe(true);
      expect(vertex).toMatch(/#version 300 es/);
    }
  });
});

describe("fond ardoise des modules (backdrop)", () => {
  it("chaque module a une teinte d'accent connue de la palette terre", () => {
    for (const id of MODULE_IDS) {
      const name = MODULE_TINT[id];
      expect(name, id).toBeTruthy();
      expect(ACCENT_RGB[name], id).toBeDefined();
    }
  });

  it("mixTint interpole clairement et borne l'amount", () => {
    expect(mixTint([0, 0, 0], [100, 100, 100], 0)).toEqual([0, 0, 0]);
    expect(mixTint([0, 0, 0], [100, 100, 100], 1)).toEqual([100, 100, 100]);
    expect(mixTint([0, 0, 0], [100, 100, 100], 0.5)).toEqual([50, 50, 50]);
    expect(mixTint([0, 0, 0], [100, 100, 100], -1)).toEqual([0, 0, 0]);
    expect(mixTint([0, 0, 0], [100, 100, 100], 2)).toEqual([100, 100, 100]);
  });

  it("le fond reste très sombre partout (jamais de couleur vive)", () => {
    // Un pixel ardoise ne doit jamais sortir du spectre dark : rouge < 90, etc.
    for (const accent of [null, "lagon", "rouille", "malachite"] as const) {
      for (let x = 0; x < 1222; x += 100) {
        for (let y = 0; y < 1024; y += 100) {
          const [r, g, b] = slateAt(x, y, accent);
          expect(r, `(${x},${y}) ${accent}`).toBeLessThan(90);
          expect(g, `(${x},${y}) ${accent}`).toBeLessThan(90);
          expect(b, `(${x},${y}) ${accent}`).toBeLessThan(90);
        }
      }
    }
  });

  it("l'accent se lit nettement plus fort dans le quart haut-droit qu'au centre", () => {
    const nC = slateAt(611, 512, null);
    const rC = slateAt(611, 512, "rouille");
    const nHD = slateAt(950, 180, null);
    const rHD = slateAt(950, 180, "rouille");
    const deltaCentre = rC[0] - nC[0];
    const deltaHD = rHD[0] - nHD[0];
    // Dans le quart haut-droit, la teinte rouille tire le rouge trois fois plus qu'au centre.
    expect(deltaHD).toBeGreaterThan(deltaCentre * 2);
    expect(deltaHD).toBeGreaterThan(5);
  });

  it("les coins sont plus sombres que le centre (vignette)", () => {
    const centre = slateAt(611, 512, null);
    const coin = slateAt(0, 0, null);
    const lumCentre = centre[0] + centre[1] + centre[2];
    const lumCoin = coin[0] + coin[1] + coin[2];
    expect(lumCoin).toBeLessThan(lumCentre);
  });

  it("SLATE expose les tons ardoise de l'identité", () => {
    expect(SLATE.middle).toEqual([20, 24, 31]); // --cp-ardoise-900
  });
});
