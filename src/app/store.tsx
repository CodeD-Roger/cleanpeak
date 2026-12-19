import { withoutFiles } from "./scanHealth";
import { MoonlockNavigation } from "../modules/moonlock/navigation";
import { Analyses, expired } from "./analyses";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, ApiError } from "../bridge/api";
import type { AppInfo, CleanStep, CleanupOutcome, DeletionMode, ScanProgress, ScanReport } from "../bridge/types";

/**
 * Routes de l'app. Les six modules en volume (`src/modules-3d/`) n'ont pas encore de moteur :
 * leur vue est un aperçu étiqueté qui ne lit ni ne modifie rien. Les autres modules à venir du
 * menu ne sont pas des routes.
 */
export type Route =
  | "home"
  | "attachments"
  | "trash"
  | "threats"
  | "privacy"
  | "maintenance"
  | "optimization"
  | "cleanup"
  | "storage"
  | "spacelens"
  | "cloud"
  | "battery"
  | "activity"
  | "assistant"
  | "monitor"
  | "apps"
  | "startup"
  | "security"
  | "recovery"
  | "settings";

/** Issue d'une analyse : « busy » = une analyse tournait déjà, rien n'a été lancé. */
export type ScanOutcome = "done" | "cancelled" | "error" | "busy";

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

type Folder = { target: "home" | "picked"; path: string | null };

interface Store {
  analyses: Analyses;
  folder: Folder;
  setFolder: (folder: Folder) => void;
  invalidatePlan: () => void;
  /** Ne plus jamais proposer ces fichiers (exclusions de Réglages) ; le plan en cours reste valable. */
  ignore: (ids: string[]) => Promise<void>;
  info: AppInfo;
  demo: boolean;
  route: Route;
  go: (r: Route) => void;
  scan: ScanState;
  /** `onProgress` reçoit les événements réels de CETTE analyse seulement (abonné avant le lancement). */
  startScan: (onProgress?: (p: ScanProgress) => void) => Promise<ScanOutcome>;
  cancelScan: () => void;
  setSelection: (s: Set<string>) => void;
  /** `mode` = celui AFFICHÉ sur le bouton confirmé par l'utilisateur, transmis tel quel. */
  /** `ids` : instantané confirmé (suppression définitive) ; sinon la sélection courante. */
  clean: (mode: DeletionMode, ids?: string[]) => Promise<CleanupOutcome>;
  /** Un nettoyage est en cours, lancé depuis n'importe quelle vue : toutes les vues désactivent
   *  leurs actions de nettoyage (audit Codex 2026-12-18 : l'exécution n'était pas partagée). */
  cleaning: boolean;
  /** Avancement réel du nettoyage en cours, puis du dernier terminé. */
  cleanSteps: CleanStep[];
  stopClean: () => void;
  /** Mode de suppression relu dans les Réglages À L'INSTANT (avant toute exécution) : le mode
   *  affiché par une vue peut être périmé si Réglages a changé entre-temps (M12). */
  freshDeletionMode: () => Promise<DeletionMode>;
  planExpired: () => boolean;
}

const Ctx = createContext<Store | null>(null);

export function StoreProvider({ info, demo, children }: { info: AppInfo; demo: boolean; children: ReactNode }) {
  const [folder, setFolder] = useState<Folder>({ target: "home", path: null });
  const [analyses] = useState(() => new Analyses());
  const [route, setRoute] = useState<Route>("home");
  const [scan, setScan] = useState<ScanState>({
    status: "idle",
    report: null,
    progress: null,
    error: null,
    selection: new Set(),
    receivedAt: null,
  });

  // Une seule analyse à la fois, PARTAGÉE : un appel pendant une analyse en cours s'y abonne
  // (vue quittée puis rouverte) au lieu d'en lancer une seconde. Chaque abonné reçoit le dernier
  // événement connu puis la suite, et est retiré à la fin : aucun événement tardif.
  const inflight = useRef<Promise<ScanOutcome> | null>(null);
  const listeners = useRef(new Set<(p: ScanProgress) => void>());
  /** Dernier événement connu PAR RÈGLE (ordre d'arrivée) : rejoué à un abonné qui arrive en cours. */
  const byRule = useRef(new Map<string, ScanProgress>());
  const generation = useRef(0);
  const cancelRequested = useRef(false);

  const cleaningRef = useRef(false);
  const activePlan = useRef<ScanReport | null>(null);
  const rulesVersion = useRef(0);
  const invalidatePlan = useCallback(() => {
    rulesVersion.current++;
    activePlan.current = null;
    setScan(s => ({ ...s }));
  }, []);

  const startScan = useCallback((onProgress?: (p: ScanProgress) => void): Promise<ScanOutcome> => {
    if (cleaningRef.current) return Promise.resolve("busy");
    if (onProgress) {
      listeners.current.add(onProgress);
      if (inflight.current) for (const p of byRule.current.values()) onProgress(p);
    }
    if (!inflight.current) {
      inflight.current = (async (): Promise<ScanOutcome> => {
        const gen = ++generation.current;
        const version = rulesVersion.current;
        activePlan.current = null;
        byRule.current = new Map();
        cancelRequested.current = false;
        setScan((s) => ({ ...s, status: "running", report: null, receivedAt: null, selection: new Set(), progress: null, error: null }));
        let unlisten: (() => void) | null = null;
        try {
          // Abonnement AVANT le lancement : aucun événement de cette analyse n'est perdu.
          unlisten = await api.onScanProgress((p) => {
            if (gen !== generation.current) return; // rappel tardif d'une analyse précédente
            byRule.current.delete(p.rule_id);
            byRule.current.set(p.rule_id, p);
            setScan((s) => ({ ...s, progress: p }));
            for (const l of listeners.current) l(p);
          });
          // « Arrêter » pendant l'abonnement : le moteur remettrait le drapeau à zéro au lancement.
          if (cancelRequested.current) {
            setScan((s) => ({ ...s, status: "cancelled", report: null, progress: null, selection: new Set(), receivedAt: Date.now() }));
            return "cancelled";
          }
          const report = await api.scanStart();
          if (!report.cancelled && version === rulesVersion.current) activePlan.current = report;
          analyses.refreshHistory();
          setScan({
            status: report.cancelled ? "cancelled" : "done",
            report: report.cancelled ? null : report,
            progress: null,
            error: null,
            selection: report.cancelled ? new Set() : defaultSelection(report),
            receivedAt: Date.now(),
          });
          return report.cancelled ? "cancelled" : "done";
        } catch (error) {
          setScan((s) => ({ ...s, status: "error", error }));
          return error instanceof ApiError && error.code === "busy" ? "busy" : "error";
        } finally {
          generation.current++;
          unlisten?.();
          byRule.current = new Map();
          inflight.current = null;
        }
      })();
    }
    return inflight.current.finally(() => {
      if (onProgress) listeners.current.delete(onProgress);
    });
  }, [analyses]);

  const cancelScan = useCallback(() => {
    if (!inflight.current) return;
    cancelRequested.current = true;
    api.scanCancel().catch((error: unknown) => setScan((s) => ({ ...s, error })));
  }, []);

  const setSelection = useCallback((selection: Set<string>) => setScan((s) => ({ ...s, selection })), []);

  const ignore = useCallback(async (ids: string[]) => {
    const r = scan.report;
    if (!r || cleaningRef.current) return;
    await api.candidateIgnore(r.session_id, ids);
    setScan((s) => {
      if (s.report?.session_id !== r.session_id) return s;
      const next = withoutFiles(s.report, ids);
      if (activePlan.current?.session_id === r.session_id) activePlan.current = next;
      const selection = new Set(s.selection);
      for (const id of ids) selection.delete(id);
      return { ...s, report: next, selection };
    });
  }, [scan.report]);

  // Réveiller aussi les vues laissées ouvertes à l’échéance. Le contrôle
  // au moment d’exécuter reste nécessaire, notamment après une veille.
  useEffect(() => {
    const { report, receivedAt } = scan;
    if (!report || receivedAt == null) return;
    const id = window.setTimeout(() => {
      if (activePlan.current === report) invalidatePlan();
    }, Math.max(0, receivedAt + report.expires_in_secs * 1000 - Date.now()));
    return () => window.clearTimeout(id);
  }, [scan.report, scan.receivedAt, invalidatePlan]);

  const planExpired = useCallback(() => {
    const r = scan.report;
    if (!r || activePlan.current !== r || scan.receivedAt == null) return true;
    return expired(scan.receivedAt, r.expires_in_secs);
  }, [scan.report, scan.receivedAt]);

  const [cleaning, setCleaning] = useState(false);
  const [cleanSteps, setCleanSteps] = useState<CleanStep[]>([]);
  const stopRequested = useRef(false);
  const clean = useCallback(async (mode: DeletionMode, ids?: string[]) => {
    const r = scan.report;
    if (!r || planExpired()) throw new Error("Analyse expirée, recommencez l’analyse.");
    if (cleaningRef.current) throw new Error("cleanup already running");
    cleaningRef.current = true;
    stopRequested.current = false;
    setCleaning(true);
    setCleanSteps([]);
    let submitted = false;
    let unlisten: (() => void) | null = null;
    try {
      unlisten = await api.onCleanProgress(setCleanSteps);
      if (stopRequested.current) throw new ApiError({ code: "cancelled", message: "Nettoyage arrêté avant le premier fichier" });
      if (planExpired()) throw new Error("Analyse expirée, recommencez l’analyse.");
      submitted = true;
      activePlan.current = null;
      return await api.cleanupExecute(r.session_id, ids ?? [...scan.selection], mode);
    } finally {
      unlisten?.();
      cleaningRef.current = false;
      setCleaning(false);
      // Le moteur retire le plan AVANT la validation des candidats, même en cas d’erreur.
      if (submitted) {
        analyses.refreshHistory(true);
        setScan(s => s.report?.session_id === r.session_id
          ? { status: "idle", report: null, progress: null, error: null, selection: new Set(), receivedAt: null }
          : s);
      }
    }
  }, [scan.report, scan.selection, planExpired, analyses]);

  const stopClean = useCallback(() => {
    stopRequested.current = true;
    api.cleanupCancel().catch((e: unknown) => console.error("cleanup_cancel", e));
  }, []);

  const freshDeletionMode = useCallback(() => api.settingsGet().then((s) => s.deletion_mode), []);

  const value = useMemo<Store>(
    () => ({ analyses, folder, setFolder, invalidatePlan, ignore, info, demo, route, go: setRoute, scan, startScan, cancelScan, setSelection, clean, cleaning, cleanSteps, stopClean, freshDeletionMode, planExpired }),
    [analyses, folder, invalidatePlan, ignore, info, demo, route, scan, startScan, cancelScan, setSelection, clean, cleaning, cleanSteps, stopClean, freshDeletionMode, planExpired],
  );
  return <Ctx.Provider value={value}><MoonlockNavigation>{children}</MoonlockNavigation></Ctx.Provider>;
}

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error("StoreProvider manquant");
  return s;
}
