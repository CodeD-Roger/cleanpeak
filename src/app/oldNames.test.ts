import { expect, it } from "vitest";
import { renameOldKeys } from "./oldNames";

it("les préférences de l'ancien nom sont reprises, sans écraser une valeur plus récente", () => {
  localStorage.clear();
  localStorage.setItem("cmm.sound.off", "1");
  localStorage.setItem("cmm.coach", "[\"ancien\"]");
  localStorage.setItem("cleanpeak.coach", "[\"récent\"]");
  localStorage.setItem("autre", "x");
  renameOldKeys();
  expect({ ...localStorage }).toEqual({ "cleanpeak.sound.off": "1", "cleanpeak.coach": "[\"récent\"]", autre: "x" });
  localStorage.clear();
});
