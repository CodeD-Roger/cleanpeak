import { api } from "../bridge/api";
import { useSyncExternalStore } from "react";
import type { AppUpdates, BatteryStatus, Hardware, FolderFiles, DefenderScan, DuplicateReport, FileView, HistoryPage, InstalledApp, QuarantineList, SecurityStatus, StartupEntry, StorageLevel, StorageSummary, SystemSnapshot } from "../bridge/types";
import type { Removed } from "../modules/AppsManager";
import type { PerformanceData } from "../modules/PerformanceManager";
import type { ProtectionData } from "../modules/moonlock/facts";
import type { FolderTarget } from "../modules/live/folder";
import { Chat } from "../modules/assistant/chat";
import { AntivirusRun } from "../modules/moonlock/antivirus";

export type Phase<T> =
  | { s: "intro" }
  | { s: "scanning"; progress: string; data?: T }
  | { s: "results"; data: T; at: number }
  | { s: "error"; error: unknown };

export type Loader<T> = (progress: (text: string) => void, show: (data: T) => void) => Promise<T | null>;

export function expired(at: number, seconds = 1800) {
  const age = Date.now() - at;
  return age < 0 || age >= seconds * 1000;
}

/** Le propriétaire est le StoreProvider. Un abonnement ne possède ni la promesse ni son arrêt. */
export class Analysis<T> {
  private phase: Phase<T> = { s: "intro" };
  private listeners = new Set<() => void>();
  private pending?: Promise<T | null>;
  private generation = 0;
  private cancel?: () => Promise<void>;
  /** Écran ouvert dans le module (examen, tableau de bord…), retrouvé au retour. */
  view: string | null = null;
  snapshot = () => this.phase;
  subscribe = (notify: () => void) => {
    this.listeners.add(notify);
    return () => { this.listeners.delete(notify); };
  };
  private publish(p: Phase<T>) {
    this.phase = p;
    this.listeners.forEach((f) => f());
  }
  clear() {
    this.view = null;
    this.generation++;
    this.pending = this.cancel = undefined;
    this.publish({ s: "intro" });
  }
  update(f: (data: T) => T) {
    if (this.phase.s === "results") this.publish({ ...this.phase, data: f(this.phase.data) });
  }
  get data() {
    return this.phase.s === "results" ? this.phase.data : null;
  }
  get at() {
    return this.phase.s === "results" ? this.phase.at : undefined;
  }
  read(load: Loader<T>, options: { restart?: boolean; stop?: () => Promise<void>; minimum?: number } = {}): Promise<T | null> {
    if (this.pending) return this.pending;
    if (!options.restart && this.phase.s === "results") return Promise.resolve(this.phase.data);
    const id = ++this.generation;
    this.cancel = options.stop;
    const until = performance.now() + (options.minimum ?? 0);
    const patch = (change: { data?: T; progress?: string }) => {
      if (id === this.generation && this.phase.s === "scanning") this.publish({ ...this.phase, ...change });
    };
    this.publish({ s: "scanning", progress: "" });
    this.pending = Promise.resolve().then(async () => {
      if (id !== this.generation) return null;
      try {
        const data = await load(
          (progress) => patch({ progress }),
          (part) => setTimeout(() => patch({ data: part }), Math.max(0, until - performance.now())),
        );
        const at = Date.now();
        const wait = until - performance.now();
        if (data !== null && wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
        if (id !== this.generation) return null;
        this.publish(data === null ? { s: "intro" } : { s: "results", data, at });
        return data;
      } catch (error) {
        if (id === this.generation) this.publish({ s: "error", error });
        throw error;
      } finally {
        if (id === this.generation) this.pending = this.cancel = undefined;
      }
    });
    return this.pending;
  }
  /** L'erreur reste publiée dans la phase de cette lecture. */
  start(...args: Parameters<Analysis<T>["read"]>) {
    void this.read(...args).catch((error: unknown) => console.error("analyse", error));
  }
  stop = () => {
    if (!this.pending) return;
    if (!this.cancel) return this.clear();
    const id = this.generation;
    this.cancel().catch((error: unknown) => {
      if (id !== this.generation) return;
      this.clear();
      this.publish({ s: "error", error });
    });
  };
}

export function useAnalysis<T>(entry: Analysis<T>) {
  return useSyncExternalStore(entry.subscribe, entry.snapshot);
}

export type Tree = { gone?: FileView[]; summary: StorageSummary; files: FileView[]; level: StorageLevel };
export type ClutterDups = Tree & { dups: DuplicateReport | null; similar?: DuplicateReport | null; downloads?: FolderFiles | null; /** Téléchargements illisibles : dit à l'écran. */ downloadsError?: string | null };
export type AppsData = { apps: InstalledApp[]; removed: Removed[]; /** Applications du Store illisibles : dit à l'écran. */ storeError?: string | null };

export class Analyses {
  applications = new Analysis<AppsData>();
  /** Mises à jour proposées par winget : lues à part, elles peuvent prendre une minute. */
  updates = new Analysis<AppUpdates>();
  performance = new Analysis<PerformanceData>();
  protection = new Analysis<ProtectionData>();
  spacelens = new Analysis<Tree>();
  myclutter = new Analysis<ClutterDups>();
  target: FolderTarget | "explorer" = "home";
  security = new Analysis<SecurityStatus>();
  defender = new Analysis<DefenderScan>();
  startup = new Analysis<StartupEntry[]>();
  history = new Analysis<HistoryPage>();
  snapshot = new Analysis<SystemSnapshot>();
  hardware = new Analysis<Hardware>();
  battery = new Analysis<BatteryStatus>();
  quarantine = new Analysis<QuarantineList>();
  chat = new Chat();
  antivirus = new AntivirusRun(() => this.scanDefender());

  constructor() {
    // Ces deux lectures sont aussi actualisables depuis l’Assistant ou les détails.
    this.security.subscribe(() => {
      const security = this.security.data;
      if (security) this.protection.update(d => ({ ...d, security }));
    });
    this.startup.subscribe(() => {
      const entries = this.startup.data;
      if (entries) this.performance.update(d => ({ ...d, entries }));
    });
  }

  scanDefender() {
    return this.defender.read(async () => {
      const result = await api.defenderScan();
      if (!result.cancelled) this.security.start(api.securityStatus, { restart: true });
      return result;
    }, { restart: true, stop: api.defenderCancel });
  }

  refreshHistory(filesChanged = false) {
    if (this.history.snapshot().s !== "intro") {
      this.history.clear();
      this.history.start(api.historyList);
    }
    if (!filesChanged) return;
    if (this.quarantine.snapshot().s !== "intro") {
      this.quarantine.clear();
      this.quarantine.start(api.quarantineList);
    }
    if (this.snapshot.snapshot().s !== "intro") {
      this.snapshot.clear();
      this.snapshot.start(api.systemSnapshot);
    }
  }
}
