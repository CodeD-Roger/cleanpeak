import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { api } from "../../bridge/api";
import type { AppInfo } from "../../bridge/types";
import { StoreProvider } from "../../app/store";
import { I18nProvider } from "../../i18n";
import { ApplicationsLive, ClutterLive, PerformanceLive, ProtectionLive, SpaceLensLive, ToolsView } from ".";

const info = (on: boolean): AppInfo => ({
  version: "t",
  contract: 1,
  capabilities: { os: "t", cleanup: on, apps: on, startup: on, security: on, panels: on },
  engine_error: null,
  prefs_warning: null,
  locale: null,
  theme: null,
});
const mount = (el: ReactElement, on = true) =>
  render(
    <I18nProvider locale="fr">
      <StoreProvider info={info(on)} demo={false}>
        {el}
      </StoreProvider>
    </I18nProvider>,
  );
const scan = () => fireEvent.click(screen.getByRole("button", { name: "Analyser" }));

describe("modules branchés sur le moteur", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it.each([
    ["Protection", <ProtectionLive />, "securityStatus"],
    ["Performances", <PerformanceLive />, "startupList"],
    ["Applications", <ApplicationsLive />, "appsList"],
  ] as const)("%s : rien n'est lu avant « Analyser », puis le moteur est appelé", async (_n, el, cmd) => {
    const spy = vi.spyOn(api, cmd);
    mount(el);
    expect(spy).not.toHaveBeenCalled();
    scan();
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
  });

  it("une erreur du moteur est affichée, pas une liste vide", async () => {
    vi.spyOn(api, "appsList").mockRejectedValue(new Error("registre illisible"));
    mount(<ApplicationsLive />);
    scan();
    expect(await screen.findByText("registre illisible")).toBeTruthy();
  });

  it("système sans la fonction : bouton inactif", () => {
    mount(<ApplicationsLive />, false);
    expect((screen.getByRole("button", { name: "Analyser" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("Mes fichiers inutiles et Télescope analysent le dossier personnel, sur tous les systèmes", async () => {
    const spy = vi.spyOn(api, "storageScan");
    const a = mount(<ClutterLive />, false);
    scan();
    expect(await screen.findByText("vacances-2025.mp4", {}, { timeout: 3000 })).toBeTruthy();
    a.unmount();
    mount(<SpaceLensLive />, false);
    scan();
    expect(await screen.findByText("AppData", {}, { timeout: 3000 })).toBeTruthy();
    expect(spy.mock.calls).toEqual([["home"], ["home"]]);
  });

  it("quitter la vue pendant l'analyse du stockage l'arrête", async () => {
    vi.spyOn(api, "storageScan").mockReturnValue(new Promise(() => {}));
    const cancel = vi.spyOn(api, "storageCancel").mockResolvedValue(undefined);
    const v = mount(<SpaceLensLive />);
    scan();
    await waitFor(() => expect(api.storageScan).toHaveBeenCalled());
    v.unmount();
    await waitFor(() => expect(cancel).toHaveBeenCalledTimes(1));
  });

  it("Mes outils ouvre chaque panneau Windows, et les désactive ailleurs", () => {
    const open = vi.spyOn(api, "openPanel").mockResolvedValue(undefined);
    const v = mount(<ToolsView />);
    for (const n of ["Stockage", "Corbeille", "Applications installées", "Applications au démarrage", "Sécurité Windows"])
      fireEvent.click(screen.getByRole("button", { name: n }));
    expect(open.mock.calls.flat()).toEqual(["storage_settings", "recycle_bin", "installed_apps", "startup_apps", "windows_security"]);
    v.unmount();
    mount(<ToolsView />, false);
    expect((screen.getByRole("button", { name: "Corbeille" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
