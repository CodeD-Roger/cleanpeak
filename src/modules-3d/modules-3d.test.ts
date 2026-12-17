import { describe, expect, it } from "vitest";
import { endPhase, sample, totalMs, type Timing } from "./timeline";
import { widenVertex } from "./display";
import { MODULES, MODULE_IDS, isModuleRoute } from "./modules";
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
