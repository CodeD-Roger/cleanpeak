// Contrôleur Storage / My Clutter — machine d'états indépendante de l'interface.
//
// CMM 5 « My Clutter » (`OrganizeModule`, spec `ui-specs-cmm5-complet.md §6`) détecte
// quatre catégories de fichiers encombrants : fichiers volumineux (LAOF — Large / Old /
// Orphan Files), doublons, images similaires, téléchargements oubliés. En FR le module
// s'appelle « Mes fichiers inutiles ». Côté app Windows, la route s'appelle `storage`.
//
// Le flux reproduit celui d'Applications / Performance / Protection : intro → scanning →
// results, plus un état `unavailable` dédié à l'alpha CleanPeak Windows : l'analyse par
// hash lourde de MyClutter (spec §6.5 : « analyse longue, lecture hash de nombreux
// fichiers ») n'est pas encore câblée côté backend Rust. La règle projet « bouton actif =
// fonction réelle » impose donc que le CTA Aperçu soit DÉSACTIVÉ tant qu'un pilote
// (`ScanDriver`) n'est pas injecté.
//
// NB : l'ancien `src/modules/Storage.tsx` — qui pilote la vue par dossier via
// `api.storageScan` — n'est pas réutilisé ici. Il reste sur disque mais n'est plus
// importé (règle projet : ne pas supprimer sans accord). La reprise CMM 5 orient utilisateur
// par catégorie (fichiers volumineux / doublons / similaires / téléchargements) et non
// par arborescence, en cohérence avec My Clutter.
//
// Si un pilote arrive plus tard (futur `api.scanClutter` ou équivalent), le contrôleur
// applique la logique Protection : garantit une seule analyse à la fois, ignore les
// événements tardifs, ne force pas 100 % avant la résolution réelle (ScanFeed s'en charge).

import type { ScanFeed, ScanProgressEvent } from "../../motion-engine";

export type StorageState =
  | "intro"
  | "scanning"
  | "results"
  | "cancelled"
  | "error"
  | "unavailable";

export type DriverOutcome = "done" | "cancelled" | "error" | "busy";
export type ScanDriver = (onEvent: (e: ScanProgressEvent) => void) => Promise<DriverOutcome>;

/** Catégories My Clutter (spec §6.4) — ordre d'affichage dans l'intro. */
export const CLUTTER_CATEGORIES = ["large", "duplicates", "similar", "downloads"] as const;
export type ClutterCategoryId = (typeof CLUTTER_CATEGORIES)[number];

export interface StorageController {
  readonly state: StorageState;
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

export function createStorageController(opts: {
  /** Pilote d'analyse réel. Absent → état « unavailable » dès le premier `run()`. */
  driver?: ScanDriver | null;
  feed: ScanFeed;
  onState: (s: StorageState) => void;
  now?: () => number;
}): StorageController {
  const { driver, feed, onState } = opts;
  const now = opts.now ?? (() => performance.now());
  let state: StorageState = "intro";
  let busy = false;
  let token = 0;
  let disposed = false;

  const set = (s: StorageState) => {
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
        // Pas d'inventaire MyClutter câblé en alpha : état dédié, aucun événement simulé.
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
