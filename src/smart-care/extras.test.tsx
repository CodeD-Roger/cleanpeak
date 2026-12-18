import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StoreProvider, useStore } from "../app/store";
import { api } from "../bridge/api";
import type { AppInfo, StorageSummary } from "../bridge/types";
import { EXTRAS, extraValue, useCareExtras, type Extras } from "./extras";

const info = (on: boolean): AppInfo => ({
  version: "t", contract: 1, engine_error: null, prefs_warning: null, locale: null, theme: null,
  capabilities: { os: "t", cleanup: on, apps: on, startup: on, security: on, panels: on },
});
const wrap = (i: AppInfo) => ({ children }: { children: ReactNode }) => (
  <StoreProvider info={i} demo={false}>{children}</StoreProvider>
);
const use = (on = true) => renderHook(() => ({ ...useCareExtras(), go: useStore().go }), { wrapper: wrap(info(on)) });
const states = (e: Extras) => EXTRAS.map((k) => e[k].s);
const t = (k: string, v?: Record<string, unknown>) => k + (v ? JSON.stringify(v) : "");

describe("Entretien intelligent — lectures en parallèle", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("chaque carte a son état ; un échec n'efface pas les autres et n'est jamais « protégé »", async () => {
    vi.spyOn(api, "securityStatus").mockRejectedValue(new Error("refus"));
    vi.spyOn(api, "startupList").mockResolvedValue([]);
    vi.spyOn(api, "appsList").mockResolvedValue([]);
    vi.spyOn(api, "storageScan").mockResolvedValue({ cancelled: true } as StorageSummary);
    const { result } = use();
    act(() => result.current.start());
    expect(states(result.current.extras)).toEqual(["loading", "loading", "loading", "loading"]);
    await waitFor(() => expect(states(result.current.extras)).toEqual(["error", "ready", "ready", "stopped"]));
    const v = extraValue("protection", result.current.extras, t, "fr");
    expect([v.big, v.sub, v.off]).toEqual(["cm.care.error", "refus", true]);
  });

  it("fonctions absentes du système : rien n'est appelé", async () => {
    const calls = [vi.spyOn(api, "securityStatus"), vi.spyOn(api, "startupList"), vi.spyOn(api, "appsList")];
    vi.spyOn(api, "storageScan").mockResolvedValue(null);
    const { result } = use(false);
    act(() => result.current.start());
    await waitFor(() => expect(states(result.current.extras)).toEqual(["unsupported", "unsupported", "unsupported", "stopped"]));
    for (const c of calls) expect(c).not.toHaveBeenCalled();
  });

  it("vue quittée : seul Stop interrompt la lecture", async () => {
    vi.spyOn(api, "storageScan").mockReturnValue(new Promise(() => {}));
    const cancel = vi.spyOn(api, "storageCancel").mockResolvedValue(undefined);
    const { result } = use(false);
    act(() => result.current.go("apps"));
    expect(cancel).not.toHaveBeenCalled();
    act(() => result.current.go("home"));
    act(() => result.current.start());
    act(() => result.current.go("storage"));
    expect(cancel).not.toHaveBeenCalled();
    act(() => result.current.stop());
    expect(cancel).toHaveBeenCalledTimes(1);
  });
});
