import { adjustedLevel, afterTrash } from "./storageChanges";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState, type ReactElement } from "react";
import { api } from "../../bridge/api";
import type { AppInfo, CleanupOutcome, DuplicateReport, SecurityStatus } from "../../bridge/types";
import { StoreProvider } from "../../app/store";
import { I18nProvider } from "../../i18n";
import { activityOf, diskHealth } from "./Activity";
import { activeAntivirus, filterApps, filterFiles, packBubbles } from "./facts";
import { LeftoversManager, UpdatesManager, type Removed } from "../AppsManager";
import { ClutterManager, keepOne, withoutFiles } from "../ClutterManager";
import { JobCard, type Job } from "../../peak/job";
import { securityLevel } from "../Home";
import { Security } from "../Security";
import { maintenanceJob, PerformanceManager } from "../PerformanceManager";
import { SystemSheet, reviewable } from "../moonlock/Guide";
import { ScanConfig, TypeMenu, readPrefs } from "../moonlock/ScanType";
import { HABITS, SETTINGS } from "../moonlock/guides";
import { ApplicationsLive, ClutterLive, PerformanceLive, ProtectionLive, SpaceLensLive } from ".";
import { WindowsPanels } from "../WindowsPanels";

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
/** Comme `LiveModule` : la feuille laisse place à la carte d'exécution. */
function Host({ children }: { children: (run: (j: Job) => void) => ReactElement }) {
  const [job, setJob] = useState<Job | null>(null);
  return job ? <JobCard hero="storage" job={job} onEnd={() => {}} onClose={() => setJob(null)} /> : children(setJob);
}
const unfold = () => screen.getAllByRole("button", { name: /^Contenu de/ }).forEach((b) => fireEvent.click(b));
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

  it("quitter la vue laisse continuer l’analyse du stockage", async () => {
    vi.spyOn(api, "storageScan").mockReturnValue(new Promise(() => {}));
    const cancel = vi.spyOn(api, "storageCancel").mockResolvedValue(undefined);
    const v = mount(<SpaceLensLive />);
    scan();
    await waitFor(() => expect(api.storageScan).toHaveBeenCalled());
    v.unmount();
    await new Promise(r => setTimeout(r, 10));
    expect(cancel).not.toHaveBeenCalled();
  });

  it("Réglages ouvre chaque panneau Windows, et les désactive ailleurs", () => {
    const open = vi.spyOn(api, "openPanel").mockResolvedValue(undefined);
    const v = mount(<WindowsPanels />);
    for (const n of ["Stockage", "Corbeille", "Applications installées", "Applications au démarrage", "Sécurité Windows"])
      fireEvent.click(screen.getByRole("button", { name: n }));
    expect(open.mock.calls.flat()).toEqual(["storage_settings", "recycle_bin", "installed_apps", "startup_apps", "windows_security"]);
    v.unmount();
    mount(<WindowsPanels />, false);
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
    const f = (modified: number | null) => ({ id: 0, name: "a.zip", folder: "", size: 1, modified, removable: true });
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
  const entry = { id: "run_user:A", name: "A", command: "a.exe", broken: false, source: "run_user" as const, enabled: true as boolean | null };
  it("affiche l'état relu par Windows, et une erreur laisse l'état d'avant", async () => {
    const onChange = vi.fn();
    const set = vi.spyOn(api, "startupSetEnabled").mockResolvedValueOnce({ ...entry, enabled: false });
    function Keep() {
      const [entries, set] = useState([entry]);
      return <PerformanceManager data={{ entries, tasks: [], tasksError: null }} active="user" onActive={() => {}} run={() => {}} onChange={(e) => (onChange(e), set([e as typeof entry]))} />;
    }
    mount(<Keep />);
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

describe("doublons et Corbeille", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });
  const f = (id: number, name: string, removable = true, size = 10) => ({ id, name, folder: "Images", size, modified: 1, removable });
  const report = (): DuplicateReport => ({
    scan_id: "s1",
    root_display: "C:",
    groups: [{ size: 10, files: [f(0, "a"), f(1, "b")] }, { size: 5, files: [f(2, "c", true, 5), f(3, "d", false, 5), f(4, "e", true, 5)] }],
    wasted_bytes: 20,
    total_groups: 2,
    unreadable: 0,
    truncated: false,
    cancelled: false,
  });
  const box = (n: string) => screen.getByLabelText<HTMLInputElement>(`Choisir ${n} dans Images`);

  const dups = (onGone = vi.fn()) =>
    mount(
      <Host>
        {(run) => <ClutterManager scanId="l0" files={[]} dups={report()} active="dups" onActive={() => {}} run={run} onGone={onGone} />}
      </Host>,
    );

  const group = (n: string) => fireEvent.click(screen.getByTitle(n));
  it("rien n'est coché d'avance ; un exemplaire reste toujours ; un fichier protégé jamais", () => {
    dups();
    const menu = () => screen.getByLabelText<HTMLSelectElement>("Sélectionner :");
    const on = (...l: string[]) => l.filter((n) => box(n).checked);
    expect(on("a", "b")).toEqual([]);
    // Cocher les deux exemplaires : celui qui restait est gardé.
    fireEvent.click(box("a"));
    fireEvent.click(box("b"));
    expect(on("a", "b")).toHaveLength(1);
    group("c");
    expect(on("c", "d", "e")).toEqual([]);
    expect(box("d").disabled).toBe(true);
    // « Sélection intelligente » : le groupe affiché, ou tous.
    fireEvent.change(menu(), { target: { value: "smart" } });
    expect(on("c", "d", "e")).toEqual(["e"]);
    fireEvent.change(menu(), { target: { value: "smart-all" } });
    expect(on("c", "d", "e")).toEqual(["e"]);
    group("a");
    expect(on("a", "b")).toEqual(["b"]);
    fireEvent.change(menu(), { target: { value: "none-all" } });
    expect(on("a", "b")).toEqual([]);
  });
  it("aperçu demandé pour une image seulement ; refusé, l'icône reste", async () => {
    const call = vi.spyOn(api, "duplicatesPreview").mockRejectedValue(new Error("pas une image"));
    const r = report();
    r.groups[0]!.files = [f(0, "x.jpg"), f(1, "y.jpg")];
    mount(<ClutterManager scanId="l0" files={[]} dups={r} active="dups" onActive={() => {}} run={() => {}} onGone={() => {}} />);
    expect(call).not.toHaveBeenCalled();
    group("x.jpg");
    await waitFor(() => expect(call).toHaveBeenCalledTimes(1));
    expect(call).toHaveBeenCalledWith(0, false);
    expect(document.querySelector(".dp-big img")).toBeNull();
    group("c");
    expect(call).toHaveBeenCalledTimes(1);
  });
  it("keepOne : à défaut de connaître l'exemplaire laissé, le plus ancien reste", () => {
    expect([...keepOne(report().groups, new Set(["0", "1"]), new Set())]).toEqual(["1"]);
  });
  it("confirmation obligatoire, puis bilan et retrait des seuls fichiers partis", async () => {
    const onGone = vi.fn();
    const outcome = { contract: 3, operation_id: "x", mode: "recycle_bin", requested: 2, moved: 1, bytes_selected: 20, bytes_moved: 10, bytes_freed: 0, skipped: [{ reason: "last_copy", count: 1 }], warning: null } as CleanupOutcome;
    const call = vi.spyOn(api, "personalTrash").mockResolvedValue({ outcome, gone: [1] });
    dups(onGone);
    fireEvent.click(box("b"));
    group("c");
    fireEvent.click(box("e"));
    fireEvent.click(screen.getByText("Mettre à la Corbeille"));
    expect(call).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByText("Mettre à la Corbeille").at(-1)!);
    expect(await screen.findByText(/dernier exemplaire/)).toBeTruthy();
    expect(screen.getByText("Une partie des fichiers est restée en place")).toBeTruthy();
    expect(call).toHaveBeenCalledWith("duplicates", "s1", [1, 4]);
    expect(call).toHaveBeenCalledTimes(1);
    expect(onGone).toHaveBeenCalledWith("duplicates", [1]);
    fireEvent.click(screen.getByText("Afficher l'historique"));
    expect(screen.getAllByRole("img", { name: "Laissé en place" }).length).toBe(1);
  });
  it("un échec du moteur est un échec, pas un bilan vide", async () => {
    vi.spyOn(api, "personalTrash").mockRejectedValue(new Error("disque parti"));
    dups();
    fireEvent.click(box("b"));
    fireEvent.click(screen.getByText("Mettre à la Corbeille"));
    fireEvent.click(screen.getAllByText("Mettre à la Corbeille").at(-1)!);
    expect(await screen.findByText("disque parti")).toBeTruthy();
    expect(screen.getByText("L'opération n'a pas abouti")).toBeTruthy();
  });
  it("retire les fichiers confirmés des deux listes et du bon dossier, même si les index diffèrent", () => {
    const node = { id: 0, name: "C:", size: 40, files: 4, has_children: true };
    const level = { crumbs: [node], children: [{ ...node, id: 1, name: "Images" }], own_files_count: 0, own_files_bytes: 0 };
    const result = afterTrash({
      files: [f(0, "b"), f(1, "a")], dups: report(), level,
      summary: { files: 4, total_bytes: 40 } as import("../../bridge/types").StorageSummary,
    }, "duplicates", [0]);
    expect(result.files.map(x => x.name)).toEqual(["b"]);
    expect(result.dups?.total_groups).toBe(1);
    expect(result.summary).toMatchObject({ files: 3, total_bytes: 30 });
    const adjusted = adjustedLevel(level, result.gone!);
    expect(adjusted.children[0].size).toBe(30);
    expect(adjusted.crumbs[0].files).toBe(3);
    expect(level.crumbs[0].files).toBe(4);
  });

  it("images similaires : envoyées avec leur propre analyse, une image toujours gardée, chacune son aperçu", async () => {
    const preview = vi.spyOn(api, "duplicatesPreview").mockRejectedValue(new Error("illisible"));
    const call = vi.spyOn(api, "personalTrash").mockRejectedValue(new Error("stop"));
    const r = { ...report(), scan_id: "sim1", groups: [{ size: 30, files: [f(0, "x.jpg", true, 30), f(1, "y.jpg", true, 20)] }], total_groups: 1 };
    mount(<Host>{(run) => <ClutterManager scanId="l0" files={[]} dups={report()} similar={r} active="similar" onActive={() => {}} run={run} onGone={() => {}} />}</Host>);
    await waitFor(() => expect(preview).toHaveBeenCalledWith(1, true));
    fireEvent.click(box("x.jpg"));
    fireEvent.click(box("y.jpg"));
    expect([box("x.jpg").checked, box("y.jpg").checked].filter(Boolean)).toHaveLength(1);
    fireEvent.change(screen.getByLabelText("Sélectionner :"), { target: { value: "smart" } });
    fireEvent.click(screen.getAllByText("Mettre à la Corbeille")[0]!);
    fireEvent.click(screen.getAllByText("Mettre à la Corbeille").at(-1)!);
    await waitFor(() => expect(call).toHaveBeenCalledWith("similar", "sim1", [1]));
  });
  it("withoutFiles : un groupe à un seul exemplaire disparaît, la place gagnée suit", () => {
    const r = withoutFiles(report(), [1, 4]);
    expect(r.groups.map((g) => g.files.length)).toEqual([2]);
    expect([r.total_groups, r.wasted_bytes]).toEqual([1, 5]);
  });
});

describe("restes d'une application désinstallée", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });
  const removal = { removed: true as const, scan_id: "l1", leftovers: [{ id: 0, display_path: "C:\\A", bytes: 10, files: 1 }, { id: 1, display_path: "C:\\B", bytes: 5, files: 2 }], registry: ["Truc", "Acme\\Truc"], leftovers_error: null };
  const list: Removed[] = [{ name: "Truc", removal, at: Date.now() }];
  const show = () => mount(<Host>{(run) => <LeftoversManager removed={list} run={run} onClean={() => {}} />}</Host>);
  it("rien n'est coché ; le mode des Réglages est relu et confirmé ; seuls les dossiers choisis partent", async () => {
    vi.spyOn(api, "settingsGet").mockResolvedValue({ deletion_mode: "permanent" } as Awaited<ReturnType<typeof api.settingsGet>>);
    const outcome = { contract: 3, operation_id: "x", mode: "permanent", requested: 2, moved: 2, bytes_selected: 5, bytes_moved: 5, bytes_freed: 5, skipped: [], warning: null } as CleanupOutcome;
    const call = vi.spyOn(api, "leftoversClean").mockResolvedValue({ outcome, registry_removed: 0, registry_failed: [] });
    show();
    unfold();
    const boxes = screen.getAllByRole<HTMLInputElement>("checkbox");
    expect(boxes.some((b) => b.checked)).toBe(false);
    fireEvent.click(boxes[2]);
    fireEvent.click(screen.getByText("Retirer les restes"));
    expect(await screen.findByText("Suppression définitive")).toBeTruthy();
    expect(call).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByText("Retirer les restes").at(-1)!);
    expect(await screen.findByText(/2 fichier\(s\) supprimés/)).toBeTruthy();
    expect(call).toHaveBeenCalledWith("l1", [1], [], "permanent");
  });
  it("refuse les restes expirés même après validation de la confirmation", async () => {
    const call = vi.spyOn(api, "leftoversClean");
    vi.spyOn(Date, "now").mockReturnValue(list[0].at + 1800000);
    show();
    unfold();
    fireEvent.click(screen.getAllByRole("checkbox")[2]);
    fireEvent.click(screen.getByText("Retirer les restes"));
    await waitFor(() => expect(screen.getAllByText("Retirer les restes")).toHaveLength(2));
    fireEvent.click(screen.getAllByText("Retirer les restes")[1]);
    expect(await screen.findByText(/Résultats expirés/)).toBeTruthy();
    expect(call).not.toHaveBeenCalled();
  });

  it("registre seul : copie annoncée avant, échec affiché après", async () => {
    vi.spyOn(api, "settingsGet").mockResolvedValue({ deletion_mode: "permanent" } as Awaited<ReturnType<typeof api.settingsGet>>);
    const call = vi.spyOn(api, "leftoversClean").mockResolvedValue({ outcome: null, registry_removed: 1, registry_failed: ["Truc laissée en place"] });
    show();
    unfold();
    for (const i of [3, 4]) fireEvent.click(screen.getAllByRole("checkbox")[i]);
    fireEvent.click(screen.getByText("Retirer les restes"));
    expect(await screen.findByText(/une copie de chaque clé est gardée/)).toBeTruthy();
    expect(screen.queryByText("Suppression définitive")).toBeNull();
    fireEvent.click(screen.getAllByText("Retirer les restes").at(-1)!);
    expect(await screen.findByText(/1 clé\(s\) de registre/)).toBeTruthy();
    expect(screen.getByText("Truc laissée en place")).toBeTruthy();
    expect(call).toHaveBeenCalledWith("l1", [], [0, 1], "permanent");
  });
});

describe("antivirus en marche", () => {
  const s = (av: [string, boolean | null][], on: boolean | null, rt: boolean | null): SecurityStatus => ({
    antivirus: av.map(([name, enabled]) => ({ name, enabled, up_to_date: null })),
    firewall: [{ name: "Public", enabled: true }],
    errors: [],
    checked_at: 0,
    defender: { antivirus_enabled: on, realtime_enabled: rt, signature_age_days: null, quick_scan_age_days: null, signature_version: null },
  });
  it.each([
    [s([["Avast", true]], false, false), ["Avast"], "ok"],
    [s([], true, true), ["Microsoft Defender"], "ok"],
    [s([], true, false), [], "check"],
    [s([], null, null), [], "unknown"],
    [s([["Avast", false]], false, false), [], "check"],
    [s([["Avast", false]], true, true), ["Microsoft Defender"], "ok"],
  ])("cas %#", (st, names, level) => {
    expect(activeAntivirus(st)).toEqual(names);
    expect(securityLevel(st)).toBe(level);
  });
});

describe("tâches d'entretien", () => {
  const t = (k: string, v?: Record<string, string | number>) => (v ? `${k} ${JSON.stringify(v)}` : k);
  const task = (id: "dns" | "repair" | "optimize") => ({ id, elevated: true, available: true, minutes: 1 });
  const play = async (stopAfter = 99) => {
    const states: string[] = [];
    const r = await maintenanceJob(t, [task("dns"), task("repair"), task("optimize")]).go({
      set: (id, s) => s !== "run" && states.push(`${id}:${s}`),
      stopped: () => states.length >= stopAfter,
    });
    return [r.ok, ...states];
  };
  afterEach(() => vi.restoreAllMocks());
  it("un refus ou une erreur n'est jamais un succès, et n'empêche pas la suite", async () => {
    const run = vi.spyOn(api, "maintenanceRun");
    run.mockResolvedValueOnce({ id: "dns", ok: false, code: null, detail: "refused" }).mockRejectedValueOnce(new Error("x")).mockResolvedValueOnce({ id: "optimize", ok: true, code: 0, detail: "completed" });
    expect(await play()).toEqual([false, "dns:skip", "repair:fail", "optimize:ok"]);
    run.mockImplementation((id) => Promise.resolve({ id, ok: id !== "repair", code: 0, detail: id === "repair" ? "unverified" : "completed" }));
    expect(await play()).toEqual([true, "dns:ok", "repair:ok", "optimize:ok"]);
    expect(await play(1)).toEqual([false, "dns:ok", "repair:skip", "optimize:skip"]);
  });
});

describe("Protection du système et coach", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });
  const list = () => [
    { id: "firewall" as const, state: "ok" as const, panel: "firewall" as const, detail: null },
    { id: "inactivity_limit" as const, state: "attention" as const, panel: null, detail: null },
    { id: "autoplay" as const, state: "attention" as const, panel: "autoplay" as const, detail: null },
  ];
  it("à revoir d'abord ; un réglage sans mode d'emploi n'est pas compté", () => {
    expect(reviewable(list()).map((s) => s.id)).toEqual(["autoplay", "firewall"]);
  });
  it("français et anglais couvrent les mêmes réglages et conseils", () => {
    expect(Object.keys(SETTINGS.en).sort()).toEqual(Object.keys(SETTINGS.fr).sort());
    expect(HABITS.en.map((h) => [h.id, h.icon])).toEqual(HABITS.fr.map((h) => [h.id, h.icon]));
  });
  it("« Envoyer pour vérifier » relit Windows ; un échec reste affiché sans changer l'état", async () => {
    const onChecked = vi.fn();
    const check = vi.spyOn(api, "hardeningCheck").mockRejectedValueOnce(new Error("lecture refusée"));
    mount(<SystemSheet list={list()} at={0} onChecked={onChecked} />);
    fireEvent.click(screen.getByText("Envoyer pour vérifier"));
    expect(await screen.findByText("lecture refusée")).toBeTruthy();
    expect(onChecked).not.toHaveBeenCalled();
    check.mockResolvedValueOnce(list());
    fireEvent.click(screen.getByText("Envoyer pour vérifier"));
    await waitFor(() => expect(onChecked).toHaveBeenCalledTimes(1));
  });
});

describe("type d'analyse antivirus", () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
  });
  it("le menu s'ouvre, se parcourt au clavier et se referme sur le choix", () => {
    const onChange = vi.fn();
    mount(<TypeMenu value="quick" choices={["defender", "quick", "deep"]} onChange={onChange} onConfigure={() => {}} />);
    const trigger = screen.getByRole("button");
    fireEvent.click(trigger);
    expect(document.activeElement?.textContent).toContain("Rapide · ClamAV");
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    fireEvent.click(document.activeElement!);
    expect(onChange).toHaveBeenCalledWith("deep");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
  it("les options sont gardées ; une sauvegarde abîmée revient aux valeurs par défaut", () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
    mount(<ScanConfig choice="quick" onClose={() => {}} />);
    fireEvent.click(screen.getByRole("switch", { name: "Signaler les programmes indésirables" }));
    expect(readPrefs().options).toEqual({ archives: true, unwanted: true });
    localStorage.setItem("cleanpeak.antivirus", "{");
    expect(readPrefs()).toEqual({ choice: null, options: { archives: true, unwanted: false } });
  });
});

describe("Mises à jour d'applications", () => {
  const app = (id: string, name: string) => ({ id, name, version: "1", available: "2" });
  const data = { supported: true, unreadable: 0, list: [app("A.Edge", "Edge"), app("B.Epic", "Epic"), app("C.Code", "Code")] };
  it("« Tout mettre à jour » prend tout, explique chaque échec, puis écarte ce que Windows ne sait pas faire", async () => {
    localStorage.removeItem("cleanpeak.updates.mismatch");
    const code = (u: number) => u | 0;
    const call = vi.spyOn(api, "appUpdate").mockImplementation(async (id) =>
      id === "A.Edge" ? { ok: false, detail: "mismatch", code: code(0x8a15008e) } : id === "B.Epic" ? { ok: false, detail: "old_version", code: code(0x8a150030) } : { ok: true, detail: "completed", code: 0 },
    );
    const show = () => mount(<Host>{(run) => <UpdatesManager data={data} run={run} onUpdated={() => {}} />}</Host>);
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Tout mettre à jour (3)" }));
    await screen.findByText(/^Edge : Windows ne peut pas la mettre à jour/);
    screen.getByText(/^Epic : l'ancienne version n'a pas pu être retirée/);
    expect(document.body.textContent).not.toMatch(/0x8a15/i);
    expect(call.mock.calls.map((c) => c[0])).toEqual(["A.Edge", "B.Epic", "C.Code"]);
    cleanup();
    show();
    await screen.findByRole("button", { name: "Tout mettre à jour (2)" });
    expect((screen.getByRole("checkbox", { name: "Choisir Edge" }) as HTMLInputElement).disabled).toBe(true);
    call.mockRestore();
    localStorage.removeItem("cleanpeak.updates.mismatch");
  });
});
