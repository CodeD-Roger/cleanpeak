import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { api } from "../../bridge/api";
import type { AppInfo, SecurityStatus } from "../../bridge/types";
import { StoreProvider } from "../../app/store";
import { I18nProvider } from "../../i18n";
import { activityOf, diskHealth } from "./Activity";
import { filterApps, filterFiles, packBubbles } from "./facts";
import { Security } from "../Security";
import { Startup } from "../Startup";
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
    fireEvent.click(await screen.findByRole("button", { name: "Examiner les plus gros" }, { timeout: 3000 }));
    expect(screen.getByText("vacances-2025.mp4")).toBeTruthy();
    a.unmount();
    mount(<SpaceLensLive />, false);
    scan();
    expect(await screen.findByRole("button", { name: /^AppData,/ }, { timeout: 3000 })).toBeTruthy();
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

describe("faits affichés par les cartes", () => {
  it("bulles : jamais de chevauchement, toutes dans le cadre", () => {
    for (const sizes of [[5], [10, 9, 8, 1, 0], [100, 40, 40, 20, 5, 5, 1, 1, 1], Array(9).fill(3)]) {
      const b = packBubbles(sizes);
      expect(b.length).toBe(sizes.length);
      b.forEach((p, i) => {
        expect(Math.min(p.x - p.r, p.y - p.r)).toBeGreaterThan(-0.001);
        expect(Math.max(p.x + p.r, p.y + p.r)).toBeLessThan(100.001);
        for (const q of b.slice(i + 1)) expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThanOrEqual(p.r + q.r);
      });
    }
  });
  it("applications récentes : date absente ou invalide jamais comptée", () => {
    const now = Date.UTC(2026, 11, 18);
    const mk = (install_date: string | null) => ({ id: "x", name: "x", publisher: null, version: null, install_date, estimated_size: null, source: "user" as const });
    expect(filterApps([mk("20261201"), mk("20250101"), mk(null), mk("abc")], "recent", now).length).toBe(1);
    expect(filterApps([mk(null)], "heavy", now)).toEqual([]);
  });
  it("fichiers anciens : date inconnue jamais comptée", () => {
    const f = (modified: number | null) => ({ id: 0, name: "a.zip", folder: "", size: 1, modified });
    expect(filterFiles([f(null), f(1), f(Date.now() / 1000)], "old").length).toBe(1);
    expect(filterFiles([f(null)], "archives").length).toBe(1);
  });
  it("activité : totaux du journal, disque inconnu = pas d'état inventé", () => {
    const e = (kind: "scan" | "cleanup", bytes_moved: number) => ({ id: "", at: 5, kind, status: "ok" as const, files: 1, bytes_selected: 0, bytes_moved, bytes_freed: 0, skipped: [], error: null });
    expect(activityOf([e("scan", 0), e("cleanup", 7), e("cleanup", 3)])).toMatchObject({ scans: 1, cleanups: 2, cleanedBytes: 10, freedBytes: 0, since: 5 });
    expect(activityOf([])).toMatchObject({ since: null, lastScan: null });
    expect(diskHealth(null)).toBeNull();
  });
});

describe("interrupteur de démarrage", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });
  const entry = { id: "run_user:A", name: "A", command: "a.exe", source: "run_user" as const, enabled: true as boolean | null };
  it("affiche l'état relu par Windows, et une erreur laisse l'état d'avant", async () => {
    const onChange = vi.fn();
    const set = vi.spyOn(api, "startupSetEnabled").mockResolvedValueOnce({ ...entry, enabled: false });
    mount(<Startup initial={[entry]} onChange={onChange} />);
    const sw = () => screen.getByRole("switch");
    fireEvent.click(sw());
    await waitFor(() => expect(sw().getAttribute("aria-checked")).toBe("false"));
    expect(set).toHaveBeenCalledWith("run_user:A", false);
    expect(onChange).toHaveBeenCalledOnce();
    set.mockRejectedValueOnce(new Error("droits administrateur"));
    fireEvent.click(sw());
    expect(await screen.findByText(/droits administrateur/)).toBeTruthy();
    expect(sw().getAttribute("aria-checked")).toBe("false");
  });
});

describe("analyse antivirus par Defender", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });
  const status = (): SecurityStatus => ({
    antivirus: [],
    firewall: [],
    errors: [],
    checked_at: 1,
    defender: { antivirus_enabled: true, realtime_enabled: true, signature_age_days: 0, quick_scan_age_days: 0, signature_version: null },
  });
  it.each([
    [{ cancelled: false, threats: [] }, /aucune menace/],
    [{ cancelled: true, threats: [] }, /Analyse arrêtée/],
    [{ cancelled: false, threats: [{ name: "EICAR", active: true }] }, /1 menace\(s\) à traiter/],
    [{ cancelled: false, threats: [{ name: "EICAR", active: false }] }, /traitée\(s\) par/],
  ])("résultat %j", async (result, text) => {
    vi.spyOn(api, "securityStatus").mockResolvedValue(status());
    const scan = vi.spyOn(api, "defenderScan").mockResolvedValue(result);
    mount(<Security initial={status()} scanNow />);
    expect(await screen.findByText(text)).toBeTruthy();
    expect(scan).toHaveBeenCalledTimes(1);
  });
  it("un échec est affiché, jamais « aucune menace »", async () => {
    vi.spyOn(api, "defenderScan").mockRejectedValue(new Error("Defender arrêté"));
    mount(<Security initial={status()} scanNow />);
    expect(await screen.findByText(/Defender arrêté/)).toBeTruthy();
    expect(screen.queryByText(/aucune menace/)).toBeNull();
  });
});
