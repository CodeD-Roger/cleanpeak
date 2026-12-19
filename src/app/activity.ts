// Travaux en cours et résultats non vus, pour la barre latérale. Un module quitté reste monté et continue
// de publier son habillage : s'il travaillait et s'arrête pendant qu'un autre écran est ouvert, son
// résultat est « non vu » jusqu'à la prochaine visite.

import { useEffect, useRef, useState } from "react";
import type { ChromeSpec } from "../peak/chrome";
import type { Route } from "./store";

export type Specs = Partial<Record<Route, ChromeSpec>>;
/** `failed` : revenu à son accueil sans résultat (erreur), à dire aussi. */
export type Unseen = Partial<Record<Route, "done" | "failed">>;

/** Lancé dans ce module : une lecture faite pour l'Entretien intelligent compte pour lui seul. */
export const working = (s: ChromeSpec | undefined) => s?.badge === "progress" && !s.quiet;

/** Renvoie `unseen` lui-même si rien ne change. */
export function nextUnseen(unseen: Unseen, before: Specs, now: Specs, route: Route): Unseen {
  const next = { ...unseen };
  let changed = false;
  const put = (r: Route, v: Unseen[Route]) => {
    if (next[r] === v) return;
    if (v) next[r] = v;
    else delete next[r];
    changed = true;
  };
  for (const r of Object.keys(before) as Route[]) {
    if (r !== route && working(before[r]) && now[r] && !working(now[r])) put(r, now[r]!.bg === "intro" ? "failed" : "done");
  }
  // Reparti de plus belle : le résultat précédent n'a plus à être vu.
  for (const r of Object.keys(next) as Route[]) if (r === route || working(now[r])) put(r, undefined);
  return changed ? next : unseen;
}

export function useUnseen(specs: Specs, route: Route): Unseen {
  const [unseen, setUnseen] = useState<Unseen>({});
  const before = useRef(specs);
  useEffect(() => {
    const was = before.current;
    before.current = specs;
    setUnseen((u) => nextUnseen(u, was, specs, route));
  }, [specs, route]);
  return unseen;
}
