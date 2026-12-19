// Contrôleur Performance — machine d'états indépendante de l'interface.
//
// modèle Performance (spec `ui-specs-v5-complet.md §4`) regroupe trois familles :
//   - tâches d'entretien (`maintenance_tasks` : vidage DNS, purge RAM, réparation permissions…),
//   - éléments d'ouverture (`login_items` : SMLoginItem) — toggle, pas de suppression (§4.7),
//   - éléments d'arrière-plan (`background_items` : launch daemons / agents) — toggle aussi.
//
// Le flux reproduit celui de Smart Care / Protection : intro → scanning → results, avec
// en plus un état `unavailable` dédié à l'alpha CleanPeak Windows : aucun moteur de tâches
// n'est embarqué, aucune API de login/background items n'existe côté bridge. La règle projet
// « bouton actif = fonction réelle » impose donc que l'action principale soit DÉSACTIVÉE
// tant qu'un pilote (`ScanDriver`) n'est pas câblé. Toggle des items = fonction réelle
// aussi : sans pilote `toggleDriver`, les commutateurs restent désactivés (voir §4.7 :
// toggle SANS suppression).
//
// Si un pilote est passé plus tard (nouveau backend `scanPerformance`), le contrôleur reprend
// exactement la logique Protection : garantit une seule analyse à la fois, ignore les
// événements tardifs, ne force pas 100 % avant la résolution réelle (ScanFeed s'en charge).

import type { ScanFeed, ScanProgressEvent } from "../../motion-engine";

export type PerformanceState =
  | "intro"
  | "scanning"
  | "results"
  | "cancelled"
  | "error"
  | "unavailable";

export type DriverOutcome = "done" | "cancelled" | "error" | "busy";
export type ScanDriver = (onEvent: (e: ScanProgressEvent) => void) => Promise<DriverOutcome>;

/** Catégories modèle (spec §4.4) — ordre d'affichage dans l'intro. */
export const PERF_CATEGORIES = ["maintenance", "login", "background"] as const;
export type PerfCategoryId = (typeof PERF_CATEGORIES)[number];

export interface PerformanceController {
  readonly state: PerformanceState;
  /** Fin « busy » : une analyse était déjà en cours ailleurs. */
  readonly busy: boolean;
  /**
   * Lance depuis intro / cancelled / error. Sans pilote → bascule immédiatement en
   * « unavailable » et n'appelle rien (règle « bouton actif = fonction réelle »).
   */
  run(): Promise<void>;
  /** Retour à l'intro depuis results / cancelled / error / unavailable. Refuse pendant scanning. */
  reset(): void;
  /** Démontage : plus aucun changement d'état ne sera notifié. */
  dispose(): void;
}

export function createPerformanceController(opts: {
  /** Pilote d'analyse réel. Absent → état « unavailable » dès le premier `run()`. */
  driver?: ScanDriver | null;
  feed: ScanFeed;
  onState: (s: PerformanceState) => void;
  now?: () => number;
}): PerformanceController {
  const { driver, feed, onState } = opts;
  const now = opts.now ?? (() => performance.now());
  let state: PerformanceState = "intro";
  let busy = false;
  let token = 0;
  let disposed = false;

  const set = (s: PerformanceState) => {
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
        // Aucun backend Performance en alpha : état dédié, aucun événement simulé.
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
