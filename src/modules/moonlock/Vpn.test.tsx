import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { VpnProvider, VpnStatus } from "../../bridge/types";
const mock = vi.hoisted(() => ({
  vpnList: vi.fn(), vpnStatus: vi.fn(), vpnLocations: vi.fn(), vpnConnect: vi.fn(), vpnDisconnect: vi.fn(), vpnOpen: vi.fn(),
}));
vi.mock("../../bridge/api", () => ({ api: mock }));
vi.mock("../../app/store", () => ({ useStore: () => ({ demo: false }) }));
import { Vpn } from "./Vpn";
const provider: VpnProvider = { id: "mullvad", name: "Mullvad", profiles: false, level: "control", can_open: true, default_optimal: false };
beforeEach(() => {
  vi.resetAllMocks(); localStorage.clear();
  mock.vpnList.mockResolvedValue([provider]);
  mock.vpnLocations.mockResolvedValue([{ id: "6672", label: "France" }]);
  mock.vpnStatus.mockResolvedValue({ state: "disconnected", observed_since: null } satisfies VpnStatus);
});
afterEach(cleanup);
it("une erreur de connexion reste visible et ne déclenche jamais le minuteur", async () => {
  mock.vpnConnect.mockRejectedValue(new Error("Session fournisseur expirée"));
  render(<Vpn />);
  await waitFor(() => expect((screen.getByRole("button", { name: "Démarrer" }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: "Démarrer" }));
  await screen.findByText("Session fournisseur expirée");
  expect(screen.queryByText("VPN activé")).toBeNull();
  expect(screen.queryByText(/Connexion constatée depuis/)).toBeNull();
});
it("un état inconnu désactive la connexion et conserve l'ouverture du fournisseur", async () => {
  mock.vpnStatus.mockResolvedValue({ state: "unknown", observed_since: null });
  render(<Vpn />);
  await screen.findByText("État inconnu");
  expect((screen.getByRole("button", { name: "Démarrer" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Ouvrir Mullvad" }));
  await waitFor(() => expect(mock.vpnOpen).toHaveBeenCalledWith("mullvad"));
  expect(mock.vpnConnect).not.toHaveBeenCalled();
});
it("une connexion déjà constatée permet l'arrêt sans connexion préalable", async () => {
  mock.vpnStatus.mockResolvedValue({ state: "connected", observed_since: Math.floor(Date.now()/1000)-65 });
  mock.vpnLocations.mockRejectedValue(new Error("Catalogue temporairement indisponible"));
  render(<Vpn />);
  await screen.findByText("VPN activé");
  expect(screen.getByText(/Connexion constatée depuis 01:/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Arrêter" }));
  await waitFor(() => expect(mock.vpnDisconnect).toHaveBeenCalledWith("mullvad", undefined));
  expect(mock.vpnConnect).not.toHaveBeenCalled();
});
it("un profil système exige une sélection avant la première lecture d'état", async () => {
  mock.vpnList.mockResolvedValue([{ ...provider, id: "system", name: "VPN Windows", profiles: true }]);
  render(<Vpn />);
  await screen.findByText("Choisir un profil VPN");
  expect((screen.getByRole("button", { name: "Démarrer" }) as HTMLButtonElement).disabled).toBe(true);
  expect(mock.vpnStatus).not.toHaveBeenCalled();
});
it("une absence de fournisseur ne lit ni état ni emplacement", async () => {
  mock.vpnList.mockResolvedValue([{ ...provider, level: "absent", can_open: false }]);
  render(<Vpn />);
  await screen.findByText(/Aucun VPN installé détecté/);
  expect(mock.vpnStatus).not.toHaveBeenCalled();
  expect(mock.vpnLocations).not.toHaveBeenCalled();
});
it("la ville vient de la liste du pays et seule sa référence opaque est transmise", async () => {
  const originalShow = HTMLDialogElement.prototype.showModal;
  const originalClose = HTMLDialogElement.prototype.close;
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  try {
    mock.vpnList.mockResolvedValue([{ ...provider, id: "proton", name: "Proton VPN" }]);
    mock.vpnLocations.mockImplementation((_id: string, parent?: string) => Promise.resolve(parent ? [{ id: "4652.5061726973", label: "France, Paris" }] : [{ id: "4652", label: "France", children: true }]));
    render(<Vpn />);
    await waitFor(() => expect((screen.getByRole("button", { name: /Emplacement de l’application/ }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: /Emplacement de l’application/ }));
    fireEvent.click(screen.getByRole("button", { name: "Villes de France" }));
    fireEvent.click(await screen.findByLabelText("France, Paris"));
    expect(mock.vpnLocations).toHaveBeenCalledWith("proton", "4652");
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect((screen.getByRole("button", { name: "Démarrer" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Démarrer" }));
    await waitFor(() => expect(mock.vpnConnect).toHaveBeenCalledWith("proton", "4652.5061726973"));
  } finally {
    cleanup();
    HTMLDialogElement.prototype.showModal = originalShow;
    HTMLDialogElement.prototype.close = originalClose;
  }
});
