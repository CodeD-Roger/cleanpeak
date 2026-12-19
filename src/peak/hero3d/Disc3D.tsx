// Disque 3D de Nettoyage pendant l'analyse. Sans WebGL 2, contexte perdu, machine faible ou mouvement
// réduit : l'image fixe d'avant, à la même place, sans à-coup (le rendu part de sa pose exacte).

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ticker, useReducedMotion, useTier } from "../../motion-engine";
import { createDisc } from "./disc";
import { pose, rotation } from "./motion";

/** Définition bornée : au-delà, le coût monte sans gain visible. */
const MAX_DPR = 2;

export function Disc3D({ fallback }: { fallback: ReactNode }) {
  const reduced = useReducedMotion();
  const { tier } = useTier();
  const ref = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  const off = failed || reduced || tier === "low" || tier === "reduced";

  useEffect(() => {
    const canvas = ref.current;
    if (off || !canvas) return;
    const r = createDisc(canvas, () => setFailed(true));
    if (!r) {
      setFailed(true);
      return;
    }
    const fit = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      const b = canvas.getBoundingClientRect();
      // Taille de mise en page (sans les transformations de la chorégraphie).
      const w = Math.max(1, Math.round((canvas.clientWidth || b.width) * dpr));
      const h = Math.max(1, Math.round((canvas.clientHeight || b.height) * dpr));
      if (w !== canvas.width || h !== canvas.height) r.resize(w, h);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(canvas);
    let t = 0;
    const frame = (dt: number) => {
      t += dt;
      // Captures (développement seulement) : `window.__T` fixe l'instant du mouvement.
      const forced = import.meta.env.DEV ? (window as { __T?: number }).__T : undefined;
      const p = pose(forced !== undefined && forced >= 0 ? forced : t);
      r.draw(p.x, p.y, p.scale, rotation(p.x, p.y));
    };
    frame(0);
    const stop = ticker.add(frame);
    return () => {
      stop();
      ro.disconnect();
      r.dispose();
    };
  }, [off]);

  if (off) return <>{fallback}</>;
  return <canvas ref={ref} className="hero3d" aria-hidden="true" />;
}
