import { describe, expect, it } from "vitest";
import { CARDS, arcOf, runBlocker } from "./SmartCareView";

const ok = { demo: false, canClean: true, expired: false, included: true, selected: 3, modeReady: true };

describe("Smart Care — bouton Exécuter", () => {
  it("actif seulement avec un vrai moteur, un plan valable, une sélection et le mode lu", () => {
    expect(runBlocker(ok)).toBeNull();
  });
  it("donne le motif d'inactivité, dans l'ordre de priorité", () => {
    expect(runBlocker({ ...ok, demo: true, canClean: false })).toBe("demo");
    expect(runBlocker({ ...ok, canClean: false })).toBe("cap");
    expect(runBlocker({ ...ok, expired: true })).toBe("expired");
    expect(runBlocker({ ...ok, included: false })).toBe("nothing");
    expect(runBlocker({ ...ok, selected: 0 })).toBe("nothing");
    expect(runBlocker({ ...ok, modeReady: false })).toBe("mode");
  });
  it("garde les 5 cartes CMM 5 dans l'ordre du kit presse", () => {
    expect(CARDS).toEqual(["cleanup", "protection", "performance", "applications", "myclutter"]);
  });
});

describe("Smart Care — arc du bouton", () => {
  it("avance sans jamais reculer du nettoyage à la dernière carte, et n'atteint 100 % qu'à la fin", () => {
    const steps = [arcOf(0, 0), arcOf(0, 0.5), arcOf(0, 1), arcOf(1, 0), arcOf(2, 0), arcOf(3, 0), arcOf(4, 0)];
    for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeGreaterThanOrEqual(steps[i - 1]);
    expect(steps[6]).toBeLessThan(1);
  });
});
