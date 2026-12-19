import { cleanup, fireEvent, render, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../../bridge/api";
import { I18nProvider } from "../../i18n";
import { CleanupTools } from "./CleanupTools";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
function mount() {
  return render(<I18nProvider locale="fr"><CleanupTools enabled demo={false} working={() => {}} /></I18nProvider>);
}

it("la dernière sauvegarde exige une seconde confirmation", async () => {
  vi.spyOn(api, "toolScan").mockResolvedValue({
    session: "s", issues: [], rows: [{ id: "a", name: null, blocked: null, modified: null, size: 12,
      device: { name: "Tablette", model: null, version: null, date: null, encrypted: null, last: true, unreadable: false } }],
  });
  const apply = vi.spyOn(api, "toolApply").mockRejectedValue(new Error("verrouillé"));
  const v = mount();
  fireEvent.click(v.getByText("Analyser"));
  const box = await v.findByRole("checkbox");
  expect((box as HTMLInputElement).checked).toBe(false);
  fireEvent.click(box);
  fireEvent.click(v.getByText("Mettre de côté"));
  const dialog = within(v.getByRole("dialog"));
  const button = dialog.getByText("Mettre de côté") as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  expect(apply).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole("checkbox"));
  fireEvent.click(button);
  await v.findByText("verrouillé");
  expect(apply).toHaveBeenCalledWith("s", ["a"], true);
});

it("recherche sans accents et Windows.old sans présélection", async () => {
  vi.spyOn(api, "systemCleaners").mockResolvedValue(["previous"]);
  const run = vi.spyOn(api, "systemClean");
  const v = mount();
  fireEvent.change(v.getByRole("searchbox"), { target: { value: "systeme" } });
  expect(v.queryByText("Broyeur")).toBeNull();
  fireEvent.click(v.getByText("Fichiers système"));
  fireEvent.click(v.getByText("Voir les catégories"));
  const box = await v.findByRole("checkbox", { name: /Windows.old/ });
  expect((box as HTMLInputElement).checked).toBe(false);
  fireEvent.click(box);
  fireEvent.click(v.getByText("Nettoyer avec Windows"));
  const dialog = within(v.getByRole("dialog"));
  expect((dialog.getByText("Nettoyer avec Windows") as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(dialog.getByText("Annuler"));
  expect(run).not.toHaveBeenCalled();
});
