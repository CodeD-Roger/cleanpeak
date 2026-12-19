// Contrôleur Smart Care — machine d'états indépendante de l'interface.
//
// Équivalent fonctionnel du contrôleur Smart Scan (modèle) adapté à Smart Care (modèle) :
//   intro → scanning → results. modèle ajoute une subtilité : Smart Care orchestre des
//   sous-analyses (Junk, Applications, Performance, Protection — spec §1.7). Le sous-
//   titre affiché pendant la progression suit le `rule_id` courant (bascule en 490 ms).
//
// Contrat : un pilote s'abonne AVANT le lancement, pousse ses événements, résout à la fin
// avec l'issue réelle (`done`/`cancelled`/`error`/`busy`). Le contrôleur :
//   - garantit une seule analyse à la fois (reclics ignorés) ;
//   - ignore les événements tardifs (après fin, après démontage) ;
//   - ne force PAS 100 % avant la résolution (c'est ScanFeed qui s'en occupe) ;
//   - propose un reset vers l'intro depuis results/cancelled/error.

import type { ScanFeed, ScanProgressEvent } from "../motion-engine";

export type CareState = "intro" | "scanning" | "results" | "cancelled" | "error";
export type DriverOutcome = "done" | "cancelled" | "error" | "busy";
export type ScanDriver = (onEvent: (e: ScanProgressEvent) => void) => Promise<DriverOutcome>;

export interface CareController {
  readonly state: CareState;
  /** Fin « busy » : une analyse était déjà en cours ailleurs. */
  readonly busy: boolean;
  /** Lance depuis intro / cancelled / error. Sans effet pendant scanning / results. */
  run(): Promise<void>;
  /** Retour à l'intro après une fin. Sans effet pendant scanning. */
  reset(): void;
  /** Démontage : plus aucun changement d'état ne sera notifié. */
  dispose(): void;
}

export function createCareController(opts: {
  driver: ScanDriver;
  feed: ScanFeed;
  onState: (s: CareState) => void;
  now?: () => number;
}): CareController {
  const { driver, feed, onState } = opts;
  const now = opts.now ?? (() => performance.now());
  let state: CareState = "intro";
  let busy = false;
  let token = 0;
  let disposed = false;

  const set = (s: CareState) => {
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
