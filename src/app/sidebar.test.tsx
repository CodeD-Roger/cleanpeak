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
  it("affiche les 9 modules CMM 5 dans la sidebar, dans l'ordre exact", () => {
    const { container } = mount();
    const nav = container.querySelector("nav")!;
    const labels = within(nav)
      .getAllByRole("button")
      .map((b) => b.querySelector(".cp-label")?.textContent?.trim())
      .filter((s): s is string => !!s);
    expect(labels).toEqual([
      "Entretien intelligent",
      "Nettoyage",
      "Protection",
      "Performances",
      "Applications",
      "Mes fichiers inutiles",
      "Télescope",
      "Nettoyage cloud",
      "Mes outils",
    ]);
  });

  it("n'affiche aucun titre de groupe (CMM 5 est à plat, pas de Protection/Speed/Files)", () => {
    const { container } = mount();
    const nav = container.querySelector("nav")!;
    expect(nav.querySelectorAll(".cp-group-title").length).toBe(0);
    // Un seul groupe conteneur, sans titre (filet visuel sous Smart Care).
    expect(nav.querySelector(".cp-group-untitled")).not.toBeNull();
  });
});
