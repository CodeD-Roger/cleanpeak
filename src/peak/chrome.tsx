// Habillage de fenêtre modèle piloté par la vue courante.
//
// modèle a deux états de fenêtre (kit presse 2026-12-18, mesures-kit-presse.md §2-3) :
//   - « accueil » d'un module : barre latérale déployée (263 pt, libellés) ;
//   - analyse / résultats / exécution : barre réduite à un rail d'icônes (92 pt), et une barre
//     de titre avec « Recommencer » à gauche et le nom du module centré sur la zone de contenu.
// Le fond de fenêtre (dégradé du module) change aussi entre l'accueil et les résultats.
//
// Chaque vue déclare son habillage avec `useChrome({...})`. Plusieurs vues peuvent être montées
// en même temps (fondu enchaîné) : l'habillage est donc rangé PAR ROUTE, et seul celui de la
// route courante est appliqué par le shell.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Route } from "../app/store";

export interface ChromeSpec {
  analysedAt?: number;
  /** Barre latérale réduite en rail d'icônes. */
  rail?: boolean;
  /** Variante de fond : `intro` (accueil d'un module) ou `results` (analyse, résultats), `moon`
   *  (tableau de bord Protection), `plum` (analyse antivirus), `olive` (réglages de
   *  Windows), `indigo` (coach). */
  bg?: "intro" | "results" | "moon" | "plum" | "olive" | "indigo";
  /** Feuille d'examen ouverte (fond clair sous la barre de titre) : textes de la barre foncés. */
  sheet?: boolean;
  /** Titre centré dans la barre de titre (affiché en mode rail). */
  title?: string;
  /** Bouton « Recommencer » à gauche de la barre de titre. Absent → pas de bouton. */
  back?: { label: string; onClick: () => void; icon?: "chevron" | "restart" };
  /** Pastille d'état sur l'icône du module dans le rail (analyse en cours, terminé). */
  badge?: "progress" | "done" | "attention" | "ready" | null;
  /** Progression 0..1 de la pastille `progress` (camembert), si connue. */
  badgeProgress?: number | null;
  /** Travail demandé par un autre module : pas de pastille sur celui-ci quand il n'est pas ouvert. */
  quiet?: boolean;
}

const NONE: Partial<Record<Route, ChromeSpec>> = {};

interface ChromeStore {
  specs: Partial<Record<Route, ChromeSpec>>;
  set: (route: Route, spec: ChromeSpec | null) => void;
}

const Ctx = createContext<ChromeStore | null>(null);
/** Route de la vue englobante : posée par le shell autour de chaque vue montée. */
const RouteCtx = createContext<Route | null>(null);

export function ChromeProvider({ children }: { children: ReactNode }) {
  const [specs, setSpecs] = useState<Partial<Record<Route, ChromeSpec>>>({});
  // `set` stable (identité constante) : les effets des vues n'en dépendent pas de façon instable.
  const set = useCallback((route: Route, spec: ChromeSpec | null) => {
    setSpecs((s) => {
      if (spec === null) {
        if (!(route in s)) return s;
        const next = { ...s };
        delete next[route];
        return next;
      }
      return { ...s, [route]: spec };
    });
  }, []);
  const store = useMemo<ChromeStore>(() => ({ specs, set }), [specs, set]);
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function ViewRoute({ route, children }: { route: Route; children: ReactNode }) {
  return <RouteCtx.Provider value={route}>{children}</RouteCtx.Provider>;
}

/** Habillage demandé pour une route (lu par le shell). */
export function useChromeOf(route: Route): ChromeSpec {
  const c = useContext(Ctx);
  return c?.specs[route] ?? {};
}

/** Habillage de tous les modules montés, y compris ceux qu'on a quittés (barre latérale). */
export function useChromes(): Partial<Record<Route, ChromeSpec>> {
  return useContext(Ctx)?.specs ?? NONE;
}

/**
 * Déclare l'habillage de la vue englobante. Sans fournisseur (tests unitaires d'une vue seule),
 * l'appel est sans effet.
 */
export function useChrome(spec: ChromeSpec) {
  const c = useContext(Ctx);
  const route = useContext(RouteCtx);
  const set = c?.set;
  // Le rappel change à chaque rendu : on garde le dernier dans une référence et on publie un
  // rappel stable, sinon chaque rendu republierait l'habillage (boucle de rendus).
  const onBack = useRef(spec.back?.onClick);
  onBack.current = spec.back?.onClick;
  const key = JSON.stringify({ ...spec, back: spec.back ? [spec.back.label, spec.back.icon] : null });
  useEffect(() => {
    if (!set || !route) return;
    const published: ChromeSpec = JSON.parse(key);
    published.back = spec.back
      ? { label: spec.back.label, icon: spec.back.icon, onClick: () => onBack.current?.() }
      : undefined;
    set(route, published);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [set, route, key]);
  useEffect(() => {
    if (!set || !route) return;
    return () => set(route, null);
  }, [set, route]);
}
