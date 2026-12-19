import { describe, expect, it } from "vitest";
import { nextUnseen, working } from "./activity";

const busy = { badge: "progress", bg: "results" } as const;
const ready = { badge: "ready", bg: "results" } as const;

describe("barre latérale : travaux en cours et résultats non vus", () => {
  it("un travail terminé ailleurs reste « non vu » jusqu'à la visite du module", () => {
    const u = nextUnseen({}, { security: busy }, { security: ready }, "home");
    expect(u).toEqual({ security: "done" });
    expect(nextUnseen(u, { security: ready }, { security: ready }, "home")).toBe(u);
    expect(nextUnseen(u, { security: ready }, { security: ready }, "security")).toEqual({});
  });
  it("rien à signaler si on regardait le module, ou s'il n'avait pas travaillé", () => {
    const none = {};
    expect(nextUnseen(none, { apps: busy }, { apps: ready }, "apps")).toBe(none);
    expect(nextUnseen(none, { apps: ready }, { apps: ready }, "home")).toBe(none);
    expect(nextUnseen(none, { apps: busy }, {}, "home")).toBe(none);
  });
  it("une erreur se voit autrement, un nouveau départ efface l'ancien résultat", () => {
    expect(nextUnseen({}, { storage: busy }, { storage: { bg: "intro" } }, "home")).toEqual({ storage: "failed" });
    expect(nextUnseen({ storage: "done" }, { storage: ready }, { storage: busy }, "home")).toEqual({});
  });
  it("les lectures faites pour l'Entretien intelligent ne comptent pas comme un travail du module", () => {
    expect(working({ ...busy, quiet: true })).toBe(false);
    expect(nextUnseen({}, { apps: { ...busy, quiet: true } }, { apps: ready }, "cleanup")).toEqual({});
  });
});
