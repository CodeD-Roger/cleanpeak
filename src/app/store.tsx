import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "../bridge/api";
import type { AppInfo, CleanupOutcome, ScanProgress, ScanReport } from "../bridge/types";

export type Route =
  | "home"
  | "system-junk"
  | "mail"
  | "photos"
  | "trash"
  | "laof"
  | "malware"
  | "privacy"
  | "maintenance"
  | "optimization"
  | "apps"
  | "updater"
  | "extensions"
  | "files"
  | "shredder";

export type ScanStatus = "idle" | "running" | "done" | "cancelled" | "error";

export interface ScanState {
  status: ScanStatus;
  report: ScanReport | null;
  progress: ScanProgress | null;
  error: unknown;
  selection: Set<string>;
  receivedAt: number | null;
}

/** Sélection par défaut : seulement les règles à risque faible. */
export function defaultSelection(report: ScanReport): Set<string> {
  const low = new Set(report.rules.filter((r) => r.risk === "low").map((r) => r.id));
  return new Set(report.candidates.filter((c) => low.has(c.rule_id)).map((c) => c.id));
}

interface Store {
  info: AppInfo;
  demo: boolean;
  route: Route;
  go: (r: Route) => void;
  scan: ScanState;
  startScan: () => Promise<void>;
  cancelScan: () => void;
  setSelection: (s: Set<string>) => void;
  clean: () => Promise<CleanupOutcome>;
  planExpired: () => boolean;
}

const Ctx = createContext<Store | null>(null);

export function StoreProvider({ info, demo, children }: { info: AppInfo; demo: boolean; children: ReactNode }) {
  const [route, setRoute] = useState<Route>("home");
  const [scan, setScan] = useState<ScanState>({
    status: "idle",
    report: null,
    progress: null,
    error: null,
    selection: new Set(),
    receivedAt: null,
  });
  const running = useRef(false);

  const startScan = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setScan((s) => ({ ...s, status: "running", progress: null, error: null }));
    const unlisten = await api.onScanProgress((p) => setScan((s) => ({ ...s, progress: p })));
    try {
      const report = await api.scanStart();
      setScan({
        status: report.cancelled ? "cancelled" : "done",
        report: report.cancelled ? null : report,
        progress: null,
        error: null,
        selection: report.cancelled ? new Set() : defaultSelection(report),
        receivedAt: Date.now(),
      });
    } catch (error) {
      setScan((s) => ({ ...s, status: "error", error }));
    } finally {
      unlisten();
      running.current = false;
    }
  }, []);

  const cancelScan = useCallback(() => {
    void api.scanCancel();
  }, []);

  const setSelection = useCallback((selection: Set<string>) => setScan((s) => ({ ...s, selection })), []);

  const planExpired = useCallback(() => {
    const r = scan.report;
    if (!r || scan.receivedAt == null) return true;
    return Date.now() - scan.receivedAt > r.expires_in_secs * 1000;
  }, [scan.report, scan.receivedAt]);

  const clean = useCallback(async () => {
    const r = scan.report;
    if (!r) throw new Error("no scan");
    const outcome = await api.cleanupExecute(r.session_id, [...scan.selection]);
    // Le plan est consommé côté moteur : on l'oublie aussi côté interface, sauf si une
    // nouvelle analyse l'a remplacé entre-temps.
    setScan((s) =>
      s.report?.session_id === r.session_id
        ? { status: "idle", report: null, progress: null, error: null, selection: new Set(), receivedAt: null }
        : s,
    );
    return outcome;
  }, [scan.report, scan.selection]);

  const value = useMemo<Store>(
    () => ({ info, demo, route, go: setRoute, scan, startScan, cancelScan, setSelection, clean, planExpired }),
    [info, demo, route, scan, startScan, cancelScan, setSelection, clean, planExpired],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error("StoreProvider manquant");
  return s;
}
