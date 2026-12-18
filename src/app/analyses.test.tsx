import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Analyses, Analysis, expired, useAnalysis } from "./analyses";
import { StoreProvider, useStore } from "./store";
import { api } from "../bridge/api";
import type { AppInfo, ScanReport } from "../bridge/types";

afterEach(() => vi.restoreAllMocks());

describe("Mémoire des analyses", () => {
  it("partage la promesse, continue sans vue et reprend sans relire", async () => {
    const entry = new Analysis<number>();
    let finish!: (n: number) => void;
    const load = vi.fn((progress: (s: string) => void) => {
      progress("42 fichiers");
      return new Promise<number>(resolve => { finish = resolve; });
    });
    const first = renderHook(() => useAnalysis(entry));
    let pending!: Promise<number | null>;
    await act(async () => { pending = entry.read(load); });
    expect(first.result.current).toMatchObject({ s: "scanning", progress: "42 fichiers" });
    first.unmount();
    expect(entry.read(load)).toBe(pending);
    finish(42);
    await pending;
    const next = renderHook(() => useAnalysis(entry));
    expect(next.result.current).toMatchObject({ s: "results", data: 42 });
    expect(await entry.read(load)).toBe(42);
    expect(load).toHaveBeenCalledTimes(1);
    next.unmount();
  });

  it("une action modifie la source et Recommencer ne vide que son module", async () => {
    const a = new Analyses();
    await a.applications.read(async () => ({ apps: [], removed: [] }));
    await a.startup.read(async () => []);
    const initial = a.applications.at;
    const changed = { apps: [], removed: [] };
    a.applications.update(() => changed);
    expect(await a.applications.read(() => Promise.reject("relecture"))).toBe(changed);
    expect(a.applications.at).toBe(initial);
    const restart = a.applications.read(async () => ({ apps: [], removed: [] }), { restart: true });
    expect(a.applications.data).toBeNull();
    expect(a.startup.data).toEqual([]);
    expect(await restart).not.toBe(changed);
  });

  it("écarte la réponse tardive après Stop et conserve les erreurs", async () => {
    const entry = new Analysis<string>();
    let finish!: (s: string) => void;
    const old = entry.read(() => new Promise(resolve => { finish = resolve; }));
    await Promise.resolve();
    entry.stop();
    await entry.read(async () => "récent");
    finish("ancien");
    await old;
    expect(entry.data).toBe("récent");
    await expect(entry.read(async () => { throw new Error("refus"); }, { restart: true })).rejects.toThrow("refus");
    expect(entry.snapshot().s).toBe("error");
  });

  it("garde le rapport expiré visible mais refuse son exécution avant l’IPC", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1000);
    vi.spyOn(api, "onScanProgress").mockResolvedValue(() => {});
    vi.spyOn(api, "scanStart").mockResolvedValue({ session_id: "abc", expires_in_secs: 1800, candidates: [], rules: [] } as unknown as ScanReport);
    const execute = vi.spyOn(api, "cleanupExecute");
    const hook = renderHook(useStore, { wrapper: ({ children }) => <StoreProvider info={{} as AppInfo} demo={false}>{children}</StoreProvider> });
    await act(async () => { await hook.result.current.startScan(); });
    expect(hook.result.current.planExpired()).toBe(false);
    now.mockReturnValue(1801000);
    expect(expired(1000)).toBe(true);
    expect(hook.result.current.planExpired()).toBe(true);
    expect(hook.result.current.scan.report?.session_id).toBe("abc");
    await expect(hook.result.current.clean("quarantine")).rejects.toThrow("expirée");
    expect(execute).not.toHaveBeenCalled();
    hook.unmount();
  });
});
