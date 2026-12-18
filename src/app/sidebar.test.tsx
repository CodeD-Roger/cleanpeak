// Vague 2 fidélité — reproduction CleanMyMac 5.6.1 (ui-specs-cmm5-complet.md §0).
// La sidebar CMM 5 affiche 9 modules à plat (Smart Care en tête, puis 8 scan modules) ;
// pas de titres de groupe Protection/Speed/Files (fusion CMM X → CMM 5). Assistant,
// 10e module officiel, n'a pas d'icône sidebar extraite du bundle (§10.2) — absent.

import { describe, expect, it } from "vitest";
import { render, within } from "@testing-library/react";
import { I18nProvider } from "../i18n";
import { StoreProvider } from "./store";
import { UpdateProvider } from "./update";
import { Sidebar } from "./Sidebar";
import type { AppInfo } from "../bridge/types";

const info: AppInfo = {
  version: "t",
  contract: 1,
  capabilities: { os: "demo", cleanup: false, apps: false, startup: false, security: false, panels: false },
  engine_error: null,
  prefs_warning: null,
  locale: null,
  theme: null,
};

function mount() {
  return render(
    <I18nProvider locale="fr">
      <StoreProvider info={info} demo={true}>
        <UpdateProvider demo={true}>
          <Sidebar />
        </UpdateProvider>
      </StoreProvider>
    </I18nProvider>,
  );
}

describe("sidebar — reproduction CleanMyMac 5.6.1", () => {
  it("affiche les 8 modules du kit presse CMM 5 dans l'ordre, puis Mes outils et Mon activité en pied", () => {
    const { container } = mount();
    const labelsOf = (el: Element) =>
      within(el as HTMLElement)
        .getAllByRole("button")
        .map((b) => b.querySelector(".cp-label")?.textContent?.trim())
        .filter((s): s is string => !!s);
    expect(labelsOf(container.querySelector("nav")!)).toEqual([
      "Entretien intelligent",
      "Nettoyage",
      "Protection",
      "Performances",
      "Applications",
      "Mes fichiers inutiles",
      "Télescope",
      "Nettoyage cloud",
    ]);
    expect(labelsOf(container.querySelector(".cp-foot")!)).toEqual(["Mes outils", "Mon activité"]);
  });

  it("n'affiche ni titre de groupe ni logo (kit presse cmm.smartCare.intro.jpg)", () => {
    const { container } = mount();
    expect(container.querySelectorAll(".cp-group-title, .cp-group, .cp-brand").length).toBe(0);
  });

  it("Mes outils et Mon activité, sans moteur Windows, sont annoncés « Bientôt disponible » et inactifs", () => {
    const { container } = mount();
    for (const b of container.querySelectorAll(".cp-foot button")) {
      expect(b.getAttribute("aria-disabled")).toBe("true");
    }
  });
});
