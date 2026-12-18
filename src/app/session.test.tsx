import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../bridge/api";
import { I18nProvider } from "../i18n";
import { Shell } from "./App";
import { StoreProvider } from "./store";
import { UpdateProvider } from "./update";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("Entretien → Examiner reprend les sources, y compris au retour d’un examen et après Recommencer", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  const info = await api.appInfo();
  const apps = vi.spyOn(api, "appsList");
  const storage = vi.spyOn(api, "storageScan");
  const duplicates = vi.spyOn(api, "duplicatesScan");
  const cleanupScan = vi.spyOn(api, "scanStart").mockResolvedValue({
    session_id: "test", rules: [], candidates: [], total_bytes: 0, expires_in_secs: 1800,
    cancelled: false, warnings: [], skipped: [],
  } as unknown as Awaited<ReturnType<typeof api.scanStart>>);
  const { container } = render(
    <I18nProvider locale="fr">
      <StoreProvider info={info} demo>
        <UpdateProvider demo><Shell /></UpdateProvider>
      </StoreProvider>
    </I18nProvider>,
  );
  const view = ".cp-view:not(.cp-view-out)";
  const click = (selector: string) => {
    const button = container.querySelector(selector);
    expect(button, selector).toBeTruthy();
    fireEvent.click(button!);
  };
  const nav = (label: string) => click(`.cp-side button[title="${label}"]`);
  click(`${view} .cm-scan-btn`);
  await waitFor(() => expect(container.querySelector(`${view} .scg-applications .scg-review`)).toBeTruthy(), { timeout: 3000 });
  click(`${view} .scg-applications .scg-review`);
  click(`${view} .lb-all`);
  nav("Télescope");
  expect(container.querySelector(`${view} .sl`)).toBeTruthy();
  nav("Mes fichiers inutiles");
  expect(container.querySelector(`${view} .lb`)).toBeTruthy();
  nav("Applications");
  expect(container.querySelector(`${view} .mg`)).toBeTruthy();
  click(".cm-back");
  expect(container.querySelector("[data-analysed-at]")).toBeTruthy();
  expect(apps).toHaveBeenCalledTimes(1);
  click(".cm-back");
  await waitFor(() => expect(apps).toHaveBeenCalledTimes(2));
  nav("Entretien intelligent");
  expect(container.querySelector(`${view} .scg-applications .scg-review`)).toBeTruthy();
  expect(cleanupScan).toHaveBeenCalledTimes(1);
  expect(storage).toHaveBeenCalledTimes(1);
  expect(duplicates).toHaveBeenCalledTimes(1);
});
