// Vague 2 fidélité — reproduction modèle (ui-specs-v5-complet.md §0).
// La sidebar modèle affiche 9 modules à plat (Smart Care en tête, puis 8 scan modules) ;
// pas de titres de groupe Protection/Speed/Files (fusion modèle → modèle). Assistant,
// 10e module officiel, n'a pas d'icône sidebar extraite du bundle (§10.2) — absent.

import { describe, expect, it, vi } from "vitest";
import { act, render, waitFor, within } from "@testing-library/react";
import { api } from "../bridge/api";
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

describe("sidebar — reproduction modèle", () => {
  it("affiche les 8 modules du kit presse modèle dans l'ordre, puis Mon activité et Assistant en pied, et Batterie sur un portable", async () => {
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
    expect(labelsOf(container.querySelector(".cp-foot")!)).toEqual(["Mon activité", "Assistant"]);
    await waitFor(() => expect(labelsOf(container.querySelector(".cp-foot")!)).toEqual(["Batterie", "Mon activité", "Assistant"]));
  });

  it("ne montre pas Batterie sur un PC fixe", async () => {
    const read = vi.spyOn(api, "batteryStatus").mockResolvedValue({ cells: [], maker: "Acme", resume: null, model: null, capability: "none", controls: null, holding: false, limit: "unsupported", detail: null, chosen: null, full_once: false, reapply_error: null });
    const { container } = mount();
    await waitFor(() => expect(read).toHaveBeenCalled());
    await act(async () => {});
    expect(container.querySelector(".cp-foot")!.textContent).not.toContain("Batterie");
    read.mockRestore();
  });

  it("n'affiche ni titre de groupe ni logo (kit presse smartCare.intro.jpg)", () => {
    const { container } = mount();
    expect(container.querySelectorAll(".cp-group-title, .cp-group, .cp-brand").length).toBe(0);
  });

  it("aucune entrée du menu n'est inactive", () => {
    const { container } = mount();
    for (const b of container.querySelectorAll("button")) expect(b.getAttribute("aria-disabled")).toBeNull();
  });
});
