import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Analyses } from "../../app/analyses";
import { api } from "../../bridge/api";
import { I18nProvider } from "../../i18n";
import { BatteryView } from "./index";

const analyses = new Analyses();
vi.mock("../../app/store", () => ({ useStore: () => ({ analyses, route: "battery", demo: false }) }));
vi.mock("../../peak/chrome", () => ({ useChrome: () => {} }));

afterEach(() => {
  cleanup();
  analyses.battery.clear();
  vi.restoreAllMocks();
});

function mount() {
  return render(<I18nProvider locale="fr"><BatteryView /></I18nProvider>);
}

it("filtre la reprise, attend Appliquer et garde le choix confirmé après un refus", async () => {
  const b = await api.batteryStatus();
  vi.spyOn(api, "batteryStatus").mockResolvedValue(b);
  const write = vi.spyOn(api, "batteryLimit").mockRejectedValue(new Error("refus"));
  const view = mount();
  const [start, stop] = await view.findAllByRole("combobox") as HTMLSelectElement[];
  expect(start!.options[start!.options.length - 1]!.value).toBe("75");
  fireEvent.change(stop!, { target: { value: "100" } });
  expect(start!.options[start!.options.length - 1]!.value).toBe("95");
  fireEvent.change(start!, { target: { value: "85" } });
  expect(write).not.toHaveBeenCalled();
  fireEvent.click(view.getByText("Appliquer"));
  await waitFor(() => expect(write).toHaveBeenCalledWith(true, 85, 100, false));
  expect(analyses.battery.data?.chosen).toBe(80);
});

it("n'offre aucune écriture à une machine sans interface", async () => {
  const b = await api.batteryStatus();
  vi.spyOn(api, "batteryStatus").mockResolvedValue({ ...b, maker: "Lenovo", controls: null, capability: "none", limit: "unsupported", chosen: null, resume: null, holding: false });
  const view = mount();
  await view.findByText(/Lenovo Vantage/);
  expect(view.queryByRole("switch")).toBeNull();
  expect(view.queryByRole("combobox")).toBeNull();
});
