// Petit rond de chargement commun : un tour complet et régulier, animé par le compositeur (il continue
// même si l'interface est occupée). Recréé (changement d'étape, de carte), il reprend à l'angle où en
// sont tous les autres au lieu de repartir de zéro : aucun à-coup visible.

import { useLayoutEffect, useRef } from "react";
import "./spin.css";

/** Durée d'un tour, identique à `spin.css`. */
export const SPIN_MS = 1000;

export function Spin({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    // Phase calée sur l'horloge de la page : deux ronds affichés à des moments différents tournent ensemble.
    ref.current?.style.setProperty("--spin-phase", `${-(performance.now() % SPIN_MS)}ms`);
  }, []);
  return <i ref={ref} className={`cp-spin ${className}`} aria-hidden="true" />;
}
