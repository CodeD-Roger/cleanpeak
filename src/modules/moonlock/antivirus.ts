// Analyse antivirus (Defender ou ClamAV) tenue hors de l'écran : elle survit au changement de module,
// et l'écran la retrouve telle quelle (avancement, verdict). Seul « Stop » l'arrête.

import { useSyncExternalStore } from "react";
import { ApiError, api } from "../../bridge/api";
import type { ClamOptions, ClamScan, DefenderScan } from "../../bridge/types";
import { clamVerdict, defenderVerdict, type ScanChoice, type Verdict } from "./facts";

export type AvState =
  | { s: "idle" }
  | { s: "scanning"; choice: ScanChoice; current: string; count: number }
  | { s: "result"; at: number; verdict: Verdict; names: string[]; clam: ClamScan | null }
  /** `message` absent : Defender a rendu une analyse interrompue. */
  | { s: "error"; message: string | null };

export class AntivirusRun {
  private state: AvState = { s: "idle" };
  private listeners = new Set<() => void>();
  /** Arrêt demandé avant que le moteur ait reçu la commande (il remet son drapeau à zéro au départ). */
  private halted = false;
  constructor(private defender: () => Promise<DefenderScan | null>) {}
  snapshot = () => this.state;
  subscribe = (f: () => void) => {
    this.listeners.add(f);
    return () => {
      this.listeners.delete(f);
    };
  };
  private set(s: AvState) {
    this.state = s;
    this.listeners.forEach((f) => f());
  }
  /** Verdict affiché, ou erreur : retour à l'écran de choix. */
  reset() {
    if (this.state.s !== "scanning") this.set({ s: "idle" });
  }
  stop(): Promise<void> {
    if (this.state.s !== "scanning") return Promise.resolve();
    this.halted = true;
    return this.state.choice === "defender" ? api.defenderCancel() : api.clamavCancel();
  }
  async start(choice: ScanChoice, options: ClamOptions): Promise<void> {
    if (this.state.s === "scanning") return;
    this.halted = false;
    this.set({ s: "scanning", choice, current: "", count: 0 });
    let un: (() => void) | null = null;
    let next: AvState;
    try {
      if (choice === "defender") {
        const r = await this.defender();
        next = r ? { s: "result", at: Date.now(), verdict: defenderVerdict(r), names: r.threats.map((x) => x.name), clam: null } : { s: "error", message: null };
      } else {
        un = await api.onClamavProgress((p) => {
          if (p.operation !== "scan" || this.state.s !== "scanning") return;
          this.set({ ...this.state, current: p.current, count: p.scanned });
        });
        if (this.halted) next = { s: "idle" };
        else {
          const r = await api.clamavScan(choice, options);
          next = { s: "result", at: Date.now(), verdict: clamVerdict(r), names: [], clam: r };
        }
      }
    } catch (e) {
      // Sélecteur de dossier refermé : retour au choix, ce n'est pas une erreur.
      next = e instanceof ApiError && e.code === "cancelled" ? { s: "idle" } : { s: "error", message: e instanceof Error ? e.message : String(e) };
    } finally {
      un?.();
    }
    this.set(next);
  }
}

export const useAntivirus = (run: AntivirusRun) => useSyncExternalStore(run.subscribe, run.snapshot);
