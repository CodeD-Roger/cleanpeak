// Phase 6 — reproduction fidèle CleanMyMac X 4.15.15 (ui-specs.md §2.2).
// Vérifie la structure de la barre latérale : 15 modules dans l'ordre CMM X, un seul groupe
// nommé par Protection / Vitesse / Fichiers, premier groupe sans titre sous Smart Scan.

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

describe("sidebar — reproduction CleanMyMac X 4.15.15", () => {
  it("affiche les 15 modules CMM X dans l'ordre exact", () => {
    const { container } = mount();
    const nav = container.querySelector("nav")!;
    const labels = within(nav)
      .getAllByRole("button")
      .map((b) => b.querySelector(".cp-label")?.textContent?.trim())
      .filter((s): s is string => !!s);
    expect(labels).toEqual([
      "Smart Scan",
      // Groupe sans titre (Cleanup CMM X)
      "Fichiers système",
      "Pièces jointes",
      "Photos inutiles",
      "Corbeilles",
      "Fichiers volumineux",
      // Protection
      "Détection de menaces",
      "Confidentialité",
      // Vitesse (Speed)
      "Maintenance",
      "Optimisation",
      // Fichiers (Files)
      "Désinstallation",
      "Mises à jour",
      "Extensions",
      "Doublons",
      "Broyeur",
    ]);
  });

  it("nomme les trois groupes Protection / Vitesse / Fichiers (Cleanup sans titre)", () => {
    const { container } = mount();
    const nav = container.querySelector("nav")!;
    const titles = Array.from(nav.querySelectorAll(".cp-group-title")).map((n) => n.textContent?.trim());
    expect(titles).toEqual(["Protection", "Vitesse", "Fichiers"]);
    // Au moins un groupe sans titre (le premier, « Cleanup » en CMM X).
    expect(nav.querySelector(".cp-group-untitled")).not.toBeNull();
  });
});
