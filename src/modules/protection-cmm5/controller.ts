// Contrôleur Protection — machine d'états indépendante de l'interface.
//
// CMM 5 fusionne MalwareRemoval + Privacy dans un seul module Protection (spec
// `ui-specs-cmm5-complet.md §3`). Le flux reproduit celui de Smart Care : intro → scanning
// → results, avec en plus un état « unavailable » dédié à l'alpha CleanPeak Windows :
// aucun moteur Moonlock n'est embarqué, aucun backend privacy n'existe. La règle projet
// « bouton actif = fonction réelle » impose donc que l'action principale soit DÉSACTIVÉE
// tant qu'un pilote (`ScanDriver`) n'est pas câblé.
//
// Si un pilote est passé plus tard (nouveau backend `scanThreats`), le contrôleur reprend
// exactement la logique Smart Care : garantit une seule analyse à la fois, ignore les
// événements tardifs, ne force pas 100 % avant la résolution réelle (ScanFeed s'en charge).

import type { ScanFeed, ScanProgressEvent } from "../../motion-engine";

export type ProtectionState =
  | "intro"
  | "scanning"
  | "results"
  | "cancelled"
  | "error"
  | "unavailable";
export type DriverOutcome = "done" | "cancelled" | "error" | "busy";
export type ScanDriver = (onEvent: (e: ScanProgressEvent) => void) => Promise<DriverOutcome>;

export interface ProtectionController {
  readonly state: ProtectionState;
  /** Fin « busy » : une analyse était déjà en cours ailleurs. */
  readonly busy: boolean;
  /**
   * Lance depuis intro / cancelled / error. Sans pilote → bascule immédiatement en
   * « unavailable » et n'appelle rien (règle « bouton actif = fonction réelle »).
   */
  run(): Promise<void>;
  /** Retour à l'intro depuis results / cancelled / error / unavailable. Pas pendant scanning. */
  reset(): void;
  /** Démontage : plus aucun changement d'état ne sera notifié. */
  dispose(): void;
}

export function createProtectionController(opts: {
  /** Pilote d'analyse réel. Absent → état « unavailable » dès le premier `run()`. */
  driver?: ScanDriver | null;
  feed: ScanFeed;
  onState: (s: ProtectionState) => void;
  now?: () => number;
}): ProtectionController {
  const { driver, feed, onState } = opts;
  const now = opts.now ?? (() => performance.now());
  let state: ProtectionState = "intro";
  let busy = false;
  let token = 0;
  let disposed = false;

  const set = (s: ProtectionState) => {
    state = s;
    if (!disposed) onState(s);
  };

  return {
    get state() {
      return state;
    },
    get busy() {
      return busy;
    },
    async run() {
      if (disposed || state === "scanning" || state === "results") return;
      if (!driver) {
        // Aucun backend Moonlock / Privacy en alpha : état dédié, aucun événement simulé.
        set("unavailable");
        return;
      }
      const mine = ++token;
      busy = false;
      feed.start();
      set("scanning");
      let outcome: DriverOutcome;
      try {
        outcome = await driver((e) => {
          if (mine === token && state === "scanning" && !disposed) feed.push(e, now());
        });
      } catch {
        outcome = "error";
      }
      if (mine !== token || disposed) return;
      if (outcome === "done") {
        const last = feed.last;
        feed.finish({ candidates: last?.candidates ?? 0, bytes: last?.bytes ?? 0 });
        set("results");
        return;
      }
      feed.reset();
      busy = outcome === "busy";
      set(outcome === "cancelled" ? "cancelled" : "error");
    },
    reset() {
      if (state === "scanning") return;
      token++;
      busy = false;
      feed.reset();
      set("intro");
    },
    dispose() {
      disposed = true;
      token++;
      feed.reset();
    },
  };
}
