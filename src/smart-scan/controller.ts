// Contrôleur Smart Scan : machine d'états indépendante de l'interface.
//
// Contrat avec le moteur (adapté de `cleanPeakHost.scan` de la maquette) : le pilote s'abonne
// AVANT de lancer, ne transmet que les événements de SA tâche, résout à la fin effective avec
// l'issue réelle, et se désabonne lui-même (voir `startScan` du store). Le contrôleur ajoute :
// - une seule analyse à la fois (double clic, Entrée répétée) ;
// - les événements tardifs (après la fin, après démontage, d'une analyse précédente) ignorés ;
// - 100 % uniquement à la résolution « done » (garanti par `ScanFeed` : jamais devant le réel) ;
// - erreur, annulation et « moteur occupé » mènent à un état distinct, avec reprise possible.

import type { ScanFeed, ScanProgressEvent } from "../motion-engine";

export type HeroState = "idle" | "scanning" | "done" | "cancelled" | "error";
export type DriverOutcome = "done" | "cancelled" | "error" | "busy";
export type ScanDriver = (onEvent: (e: ScanProgressEvent) => void) => Promise<DriverOutcome>;

export interface ScanController {
  readonly state: HeroState;
  /** Fin « busy » : une autre analyse tournait déjà (lancée ailleurs). */
  readonly busy: boolean;
  /** Lance une analyse depuis idle / cancelled / error. Sans effet ailleurs. */
  run(): Promise<void>;
  /** Retour à l'accueil après une fin (done / cancelled / error). */
  reset(): void;
  /** Démontage : plus aucun événement ni changement d'état ne sera pris en compte. */
  dispose(): void;
}

export function createScanController(opts: {
  driver: ScanDriver;
  feed: ScanFeed;
  onState: (s: HeroState) => void;
  now?: () => number;
}): ScanController {
  const { driver, feed, onState } = opts;
  const now = opts.now ?? (() => performance.now());
  let state: HeroState = "idle";
  let busy = false;
  let token = 0;
  let disposed = false;

  const set = (s: HeroState) => {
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
      if (disposed || state === "scanning" || state === "done") return;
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
        set("done");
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
      set("idle");
    },
    dispose() {
      disposed = true;
      token++;
      feed.reset();
    },
  };
}
