import { describe, expect, it } from "vitest";
import { CARDS, runBlocker } from "./SmartCareView";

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
