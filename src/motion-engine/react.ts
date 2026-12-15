// Liaison React : abonnements à l'horloge et au niveau de qualité.

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ticker, type FrameCallback } from "./clock";
import { initialTier, QualityGovernor, readEnv, tiers, type Tier } from "./quality";

export const governor = new QualityGovernor(initialTier(readEnv()));
// La surveillance des performances suit la même horloge en observateur PASSIF : elle ne garde
// jamais l'horloge éveillée (sinon la boucle d'images ne s'arrêterait jamais au repos).
let watching = false;
function watch() {
  if (watching) return;
  watching = true;
  ticker.observe(() => governor.observe(ticker.stats));
}

/** Rappel à chaque image tant que `active` ; suspendu fenêtre cachée. */
export function useFrame(cb: FrameCallback, active = true) {
  const ref = useRef(cb);
  ref.current = cb;
  useEffect(() => {
    if (!active) return;
    return ticker.add((dt, now) => ref.current(dt, now));
  }, [active]);
}

export function useTier(): { tier: Tier; caps: (typeof tiers)[Tier] } {
  const tier = useSyncExternalStore(
    (cb) => {
      watch();
      return governor.subscribe(() => cb());
    },
    () => governor.tier,
  );
  return { tier, caps: tiers[tier] };
}

/** Suit `prefers-reduced-motion` en direct. */
export function useReducedMotion(): boolean {
  const [r, setR] = useState(() => readEnv().reducedMotion);
  useEffect(() => {
    const m = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!m) return;
    const on = () => setR(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return r;
}

import type { ScanFeed } from "./feed";

/** Re-rend à chaque changement d'état discret du flux (phase, règle). */
export function useFeed(feed: ScanFeed): ScanFeed {
  useSyncExternalStore(feed.subscribe, feed.getVersion);
  return feed;
}
