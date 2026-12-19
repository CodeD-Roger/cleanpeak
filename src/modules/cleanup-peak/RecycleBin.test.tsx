import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { api } from "../../bridge/api";
import { RecycleBinPanel, binVisible, useRecycleBin } from "./RecycleBin";
import { labelFor } from "./labels";

function Probe({ blocked = null }: { blocked?: string | null }) {
  const state = useRecycleBin(true);
  return binVisible(state) ? (
    <RecycleBinPanel card={false} state={state} blocked={blocked} tr={(k, v) => labelFor(k, "fr", v)} locale="fr" />
  ) : (
    <p>rien</p>
  );
}

describe("Nettoyage — Corbeille", () => {
  beforeAll(() => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
    };
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("vide : rien à l'écran", async () => {
    vi.spyOn(api, "recycleBinStatus").mockResolvedValue({ items: 0, bytes: 0 });
    render(<Probe />);
    await waitFor(() => expect(api.recycleBinStatus).toHaveBeenCalled());
    expect(screen.getByText("rien")).toBeTruthy();
  });

  it("rien n'est vidé sans confirmation, puis exactement ce qui a été montré", async () => {
    const seen = { items: 3, bytes: 2048 };
    vi.spyOn(api, "recycleBinStatus").mockResolvedValue(seen);
    const empty = vi.spyOn(api, "recycleBinEmpty").mockResolvedValue({ items: 0, bytes: 0 });
    render(<Probe />);
    fireEvent.click(await screen.findByText("Vider la Corbeille"));
    expect(empty).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Vider définitivement"));
    await screen.findByText(/Corbeille vidée/);
    expect(empty).toHaveBeenCalledExactlyOnceWith(seen);
    expect(screen.queryByText("Vider la Corbeille")).toBeNull();
  });

  it("refus du moteur : message affiché et contenu relu", async () => {
    vi.spyOn(api, "recycleBinStatus").mockResolvedValueOnce({ items: 1, bytes: 10 }).mockResolvedValue({ items: 2, bytes: 4096 });
    vi.spyOn(api, "recycleBinEmpty").mockRejectedValue(new Error("a changé"));
    render(<Probe />);
    fireEvent.click(await screen.findByText("Vider la Corbeille"));
    fireEvent.click(screen.getByText("Vider définitivement"));
    expect((await screen.findByRole("alert")).textContent).toContain("a changé");
    await waitFor(() => expect(api.recycleBinStatus).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(/Corbeille vidée/)).toBeNull();
  });

  it("lecture impossible : dite, jamais présentée comme vide ; bouton inactif si bloqué", async () => {
    vi.spyOn(api, "recycleBinStatus").mockRejectedValueOnce(new Error("illisible")).mockResolvedValue({ items: 1, bytes: 1 });
    const { unmount } = render(<Probe />);
    expect((await screen.findByRole("alert")).textContent).toContain("illisible");
    unmount();
    render(<Probe blocked="Mode démo" />);
    expect((await screen.findByText<HTMLButtonElement>("Vider la Corbeille")).disabled).toBe(true);
  });
});
