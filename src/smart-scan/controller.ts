// Contrôleur Smart Scan : machine d'états indépendante de l'interface.
//
// Narration ardoise à quatre phases (exercice 2.3, décision CodeD-Roger 2026-12-17) :
//   idle → scanning → done → (cleaning → cleaned) | cancelled | error
// « done » = l'analyse a révélé la craie ; « cleaning » = l'essuyage réel (quarantaine IPC) ;
// « cleaned » = l'ardoise est propre, les octets mis en quarantaine sont rapportés.
//
// Contrat avec le moteur (adapté de `cleanPeakHost.scan` de la maquette) : le pilote s'abonne
// AVANT de lancer, ne transmet que les événements de SA tâche, résout à la fin effective avec
// l'issue réelle, et se désabonne lui-même (voir `startScan` du store). Le contrôleur ajoute :
// - une seule analyse à la fois (double clic, Entrée répétée) ;
// - les événements tardifs (après la fin, après démontage, d'une analyse précédente) ignorés ;
// - 100 % uniquement à la résolution « done » (garanti par `ScanFeed` : jamais devant le réel) ;
// - erreur, annulation et « moteur occupé » mènent à un état distinct, avec reprise possible ;
// - `clean()` lancé depuis « done » enchaîne sur « cleaning » puis « cleaned ».

import type { ScanFeed, ScanProgressEvent } from "../motion-engine";

export type HeroState = "idle" | "scanning" | "done" | "cleaning" | "cleaned" | "cancelled" | "error";
export type DriverOutcome = "done" | "cancelled" | "error" | "busy";
export type ScanDriver = (onEvent: (e: ScanProgressEvent) => void) => Promise<DriverOutcome>;

/** Résultat réel d'un nettoyage : octets effectivement mis en quarantaine (le moteur cite déjà `bytes_moved`). */
export interface CleanResult {
  bytes: number;
  moved: number;
}

export type CleanDriver = () => Promise<CleanResult>;

export interface ScanController {
  readonly state: HeroState;
  /** Fin « busy » : une autre analyse tournait déjà (lancée ailleurs). */
  readonly busy: boolean;
  /** Dernier résultat de nettoyage (octets mis en quarantaine), affiché dans « cleaned ». */
  readonly cleanResult: CleanResult | null;
  /** Lance une analyse depuis idle / cancelled / error / cleaned. Sans effet ailleurs. */
  run(): Promise<void>;
  /** Lance l'essuyage réel depuis « done » (délègue au pilote qui appelle l'IPC). */
  wipe(): Promise<void>;
  /** Retour à l'accueil après une fin (done / cancelled / error / cleaned). */
  reset(): void;
  /** Démontage : plus aucun événement ni changement d'état ne sera pris en compte. */
  dispose(): void;
}

export function createScanController(opts: {
  driver: ScanDriver;
  cleaner?: CleanDriver;
  feed: ScanFeed;
  onState: (s: HeroState) => void;
  now?: () => number;
}): ScanController {
  const { driver, cleaner, feed, onState } = opts;
  const now = opts.now ?? (() => performance.now());
  let state: HeroState = "idle";
  let busy = false;
  let token = 0;
  let disposed = false;
  let lastClean: CleanResult | null = null;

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
    get cleanResult() {
      return lastClean;
    },
    async run() {
      if (disposed || state === "scanning" || state === "done" || state === "cleaning") return;
      const mine = ++token;
      busy = false;
      lastClean = null;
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
    async wipe() {
      if (disposed || state !== "done" || !cleaner) return;
      const mine = ++token;
      set("cleaning");
      try {
        const result = await cleaner();
        if (mine !== token || disposed) return;
        lastClean = result;
        set("cleaned");
      } catch {
        if (mine !== token || disposed) return;
        set("error");
      }
    },
    reset() {
      if (state === "scanning" || state === "cleaning") return;
      token++;
      busy = false;
      lastClean = null;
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
