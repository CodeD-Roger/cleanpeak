// Contrôleur Junk Cleanup modèle — machine d'états indépendante de l'interface.
//
// Trois phases modèle (spec §2.4 / §2.5 / §2.6) :
//   intro      → vue d'accueil du module (titre, sous-titre, CTA « Analyser »)
//   scanning   → vue progression (anneau 280 px déterminé, arc 389 ms EaseInEaseOut par
//                événement, sous-titre dynamique suivant `rule_id` courant)
//   results    → vue résultats (catégories + groupes, sélection, CTA « Nettoyer »)
//   cleaning   → nettoyage en cours (après confirmation)
//   done       → résumé « X fichiers déplacés, Y libéré » (spec post-cleanup)
//   cancelled / error
//
// Contrat (même esprit que Smart Care) :
//   - Un pilote `driver` est appelé pour lancer l'analyse. Il s'abonne AVANT le démarrage,
//     pousse ses événements, résout à la fin avec l'issue réelle.
//   - Un pilote `cleaner` est appelé pour exécuter le nettoyage. Résout avec l'outcome ou lève.
//   - Une seule opération à la fois : reclics ignorés.
//   - Événements tardifs (après fin, après dispose) ignorés.
//   - `ScanFeed.finish` reçoit l'issue réelle (jamais 100 % avant résolution).

import type { CleanupOutcome } from "../../bridge/types";
import type { ScanFeed, ScanProgressEvent } from "../../motion-engine";

export type CleanupPhase =
  | "intro"
  | "scanning"
  | "results"
  | "cleaning"
  | "done"
  | "cancelled"
  | "error";

export type ScanDriverOutcome = "done" | "cancelled" | "error" | "busy";
export type ScanDriver = (
  onEvent: (e: ScanProgressEvent) => void,
) => Promise<ScanDriverOutcome>;
export type CleanDriver = () => Promise<CleanupOutcome>;

export interface CleanupController {
  readonly phase: CleanupPhase;
  /** Fin « busy » : une analyse était déjà en cours ailleurs. */
  readonly busy: boolean;
  /** Dernière erreur de pilote (scan ou clean). */
  readonly lastError: unknown;
  /** Résumé de nettoyage, disponible seulement en phase `done`. */
  readonly outcome: CleanupOutcome | null;
  /** Lance l'analyse depuis intro / cancelled / error. Sans effet pendant scanning/results/cleaning. */
  scan(): Promise<void>;
  /** Exécute le nettoyage depuis results. Sans effet dans toute autre phase. */
  clean(): Promise<void>;
  /** Retour à l'intro depuis results / cancelled / error / done. Refuse pendant scanning / cleaning. */
  reset(): void;
  /**
   * Reprend une analyse déjà terminée ailleurs (Smart Care) : intro / cancelled / error → results
   * sans relancer d'analyse. Sans effet dans toute autre phase.
   */
  adopt(totals: { candidates: number; bytes: number }): void;
  /** Démontage : plus aucun changement n'est notifié. */
  dispose(): void;
}

export function createCleanupController(opts: {
  feed: ScanFeed;
  scanDriver: ScanDriver;
  cleanDriver: CleanDriver;
  onPhase: (p: CleanupPhase) => void;
  now?: () => number;
}): CleanupController {
  const { feed, scanDriver, cleanDriver, onPhase } = opts;
  const now = opts.now ?? (() => performance.now());
  let phase: CleanupPhase = "intro";
  let busy = false;
  let lastError: unknown = null;
  let outcome: CleanupOutcome | null = null;
  let token = 0;
  let disposed = false;

  const set = (p: CleanupPhase) => {
    phase = p;
    if (!disposed) onPhase(p);
  };

  return {
    get phase() {
      return phase;
    },
    get busy() {
      return busy;
    },
    get lastError() {
      return lastError;
    },
    get outcome() {
      return outcome;
    },
    async scan() {
      if (disposed) return;
      if (phase === "scanning" || phase === "results" || phase === "cleaning") return;
      const mine = ++token;
      busy = false;
      lastError = null;
      outcome = null;
      feed.start();
      set("scanning");
      let result: ScanDriverOutcome;
      try {
        result = await scanDriver((e) => {
          if (mine === token && phase === "scanning" && !disposed) feed.push(e, now());
        });
      } catch (err) {
        lastError = err;
        result = "error";
      }
      if (mine !== token || disposed) return;
      if (result === "done") {
        const last = feed.last;
        feed.finish({ candidates: last?.candidates ?? 0, bytes: last?.bytes ?? 0 });
        set("results");
        return;
      }
      feed.reset();
      busy = result === "busy";
      set(result === "cancelled" ? "cancelled" : "error");
    },
    async clean() {
      if (disposed || phase !== "results") return;
      const mine = ++token;
      lastError = null;
      set("cleaning");
      try {
        const o = await cleanDriver();
        if (mine !== token || disposed) return;
        outcome = o;
        set("done");
      } catch (err) {
        if (mine !== token || disposed) return;
        lastError = err;
        set("error");
      }
    },
    reset() {
      if (phase === "scanning" || phase === "cleaning") return;
      token++;
      busy = false;
      lastError = null;
      outcome = null;
      feed.reset();
      set("intro");
    },
    adopt(totals) {
      if (disposed || (phase !== "intro" && phase !== "cancelled" && phase !== "error")) return;
      token++;
      busy = false;
      lastError = null;
      outcome = null;
      feed.start();
      feed.finish(totals);
      set("results");
    },
    dispose() {
      disposed = true;
      token++;
      feed.reset();
    },
  };
}
