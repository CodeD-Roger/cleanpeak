// Scène CleanPeak originale : coupe géologique abstraite — ardoise, graphite, cuivre, turquoise.
// Front lumineux = progression réelle lissée ; grain précalculé par couche (OffscreenCanvas) ;
// fragments → compartiment quarantaine en phase "done". Canvas 2D, sans bibliothèque de rendu.

import { useEffect, useRef, useState } from "react";
import { useFeed, useFrame } from "../../motion-engine";
import { curves } from "../../motion-engine/easing";
import type { SceneDef, SceneProps } from "../types";

// ── Palette ardoise originale ──────────────────────────────────────────────────
const COLS: [number, number, number][] = [
  [0x1e, 0x24, 0x33], // ardoise foncée
  [0x2d, 0x34, 0x47], // graphite
  [0x8b, 0x5e, 0x3c], // cuivre
  [0x2a, 0x7c, 0x6f], // turquoise ardoise
  [0x25, 0x2c, 0x3e], // ardoise variante
  [0x35, 0x3e, 0x57], // graphite clair
  [0x1a, 0x1f, 0x2e], // ardoise très foncée
  [0x6b, 0x48, 0x2e], // cuivre sombre
];

// ── Fonctions pures exportées (testables sans DOM) ────────────────────────────

/** Hash 2D sans bibliothèque — sortie dans [0, 1), déterministe. */
export function hash2(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

/** Générateur LCG déterministe. */
export function seededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export interface LayerGeom {
  colorIdx: number;
  /** y de départ en fraction de la hauteur totale (0..1). */
  yFrac: number;
  /** Hauteur en fraction de la hauteur totale (0..1). */
  hFrac: number;
}

/** Couches avec hauteurs légèrement variables, somme des hFrac = 1. */
export function buildLayers(count: number): LayerGeom[] {
  const rng = seededRng(42);
  const raw = Array.from({ length: count }, () => 0.7 + rng() * 0.6);
  const total = raw.reduce((a, b) => a + b, 0);
  const fracs = raw.map((v) => v / total);
  let y = 0;
  return fracs.map((h, i) => {
    const g: LayerGeom = { colorIdx: i % COLS.length, yFrac: y, hFrac: h };
    y += h;
    return g;
  });
}

export interface FragmentDef {
  layerIdx: number;
  xFrac: number;
  wFrac: number;
  hFrac: number;
}

/** Positions de fragments déterministes (seed fixe). */
export function buildFragments(layers: LayerGeom[], count: number): FragmentDef[] {
  const rng = seededRng(137);
  return Array.from({ length: count }, (_, i) => ({
    layerIdx: i % Math.max(1, layers.length),
    xFrac: 0.1 + rng() * 0.5,
    wFrac: 0.04 + rng() * 0.08,
    hFrac: 0.3 + rng() * 0.4,
  }));
}

/** Données RGBA du grain — pure, sans DOM, testable. */
export function buildGrainData(
  w: number,
  h: number,
  color: [number, number, number],
  grainAmt: number,
): Uint8ClampedArray<ArrayBuffer> {
  const wi = Math.max(1, Math.round(w));
  const hi = Math.max(1, Math.round(h));
  const d = new Uint8ClampedArray(wi * hi * 4) as Uint8ClampedArray<ArrayBuffer>;
  for (let py = 0; py < hi; py++) {
    for (let px = 0; px < wi; px++) {
      const n = hash2(px, py);
      const off = (py * wi + px) * 4;
      for (let c = 0; c < 3; c++) {
        d[off + c] = Math.round(Math.max(0, Math.min(255, color[c] + (n - 0.5) * grainAmt * 60)));
      }
      d[off + 3] = 255;
    }
  }
  return d;
}

/** ImageData de grain précalculé (utilise buildGrainData + ImageData DOM). */
export function buildGrain(
  w: number,
  h: number,
  color: [number, number, number],
  grainAmt: number,
): ImageData {
  const wi = Math.max(1, Math.round(w));
  const hi = Math.max(1, Math.round(h));
  return new ImageData(buildGrainData(wi, hi, color, grainAmt), wi, hi);
}

// ── Composant ──────────────────────────────────────────────────────────────────

interface FragmentState extends FragmentDef {
  startMs: number;
  originX: number;
  targetX: number;
  originY: number;
  absW: number;
  absH: number;
}

function MineralStrata({ params, feed, caps }: SceneProps) {
  useFeed(feed);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const grainRef = useRef<OffscreenCanvas[]>([]);
  const layersRef = useRef<LayerGeom[]>([]);
  const sizeRef = useRef({ w: 0, h: 0 });
  const fragmentsRef = useRef<FragmentState[]>([]);
  const prevPhaseRef = useRef<string>(feed.phase);
  const idleTimerRef = useRef(0);
  const [active, setActive] = useState(true);

  const layerCount = Number(params.layers);
  const grainAmt = Number(params.grain);
  const haloParam = Number(params.halo);
  const fragCount = Number(params.fragments);
  const speed = Number(params.speed);

  const rebuildGrain = (w: number, h: number, lc: number, ga: number, motion: boolean) => {
    const layers = buildLayers(lc);
    layersRef.current = layers;
    sizeRef.current = { w, h };
    if (!motion || ga === 0) {
      grainRef.current = [];
      return;
    }
    const canvases: OffscreenCanvas[] = [];
    for (const l of layers) {
      const lh = Math.max(1, Math.round(l.hFrac * h));
      try {
        const oc = new OffscreenCanvas(Math.max(1, w), lh);
        const oc2d = oc.getContext("2d");
        if (oc2d) {
          oc2d.putImageData(buildGrain(w, lh, COLS[l.colorIdx], ga), 0, 0);
        }
        canvases.push(oc);
      } catch {
        // OffscreenCanvas absent (env de test) → pas de grain
      }
    }
    grainRef.current = canvases;
  };

  // Initialisation canvas + ResizeObserver
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const obs = new ResizeObserver((entries) => {
      for (const e of entries) {
        const dpr = window.devicePixelRatio || 1;
        const w = Math.round(e.contentRect.width * dpr);
        const h = Math.round(e.contentRect.height * dpr);
        canvas.width = w;
        canvas.height = h;
        rebuildGrain(w, h, layerCount, grainAmt, caps.motion);
        fragmentsRef.current = [];
        prevPhaseRef.current = "idle";
      }
    });
    obs.observe(canvas);
    return () => obs.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layerCount, grainAmt, caps.motion]);

  // Reconstruire le grain quand les paramètres changent sans resize
  useEffect(() => {
    const { w, h } = sizeRef.current;
    if (w > 0 && h > 0) {
      rebuildGrain(w, h, layerCount, grainAmt, caps.motion);
      fragmentsRef.current = [];
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layerCount, grainAmt, caps.motion]);

  // Réactiver quand la phase quitte idle
  useEffect(() => {
    if (feed.phase !== "idle") {
      setActive(true);
      idleTimerRef.current = 0;
    }
  }, [feed.phase]);

  useFrame((dtMs, nowMs) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { w, h } = sizeRef.current;
    if (w === 0 || h === 0) return;

    const phase = feed.phase;

    // Suspension après 2 s d'inactivité
    if (phase === "idle") {
      idleTimerRef.current += dtMs;
      if (idleTimerRef.current > 2000) {
        setActive(false);
        return;
      }
    } else {
      idleTimerRef.current = 0;
    }

    // Transition → scanning : vider les fragments
    if (prevPhaseRef.current !== "scanning" && phase === "scanning") {
      fragmentsRef.current = [];
    }

    // Transition → done : créer les fragments
    if (prevPhaseRef.current !== "done" && phase === "done") {
      const layers = layersRef.current;
      const defs = buildFragments(layers, fragCount);
      fragmentsRef.current = defs.map((def, idx) => {
        const lGeom = layers[def.layerIdx];
        const ly = Math.round(lGeom.yFrac * h);
        const lh = Math.max(1, Math.round(lGeom.hFrac * h));
        const absW = Math.round(def.wFrac * w);
        const absH = Math.round(def.hFrac * lh);
        const originX = Math.round(def.xFrac * (w - absW));
        // Deux colonnes dans le compartiment
        const slotX = w - 54 + (idx % 2) * 22;
        return {
          ...def,
          startMs: nowMs + idx * 55,
          originX,
          targetX: slotX,
          originY: ly + Math.round((lh - absH) / 2),
          absW,
          absH,
        };
      });
    }
    prevPhaseRef.current = phase;

    // ── Effacer ────────────────────────────────────────────────────────────────
    ctx.clearRect(0, 0, w, h);

    const frontX = feed.display * w;
    const haloIntensity = phase === "scanning" ? Math.min(1, feed.rate.rate / 60000) : 0;
    const fadeW = Math.min(100, w * 0.1) * speed;

    // ── Couches ────────────────────────────────────────────────────────────────
    const layers = layersRef.current;
    const grains = grainRef.current;

    layers.forEach((l, i) => {
      const ly = Math.round(l.yFrac * h);
      const lh = Math.max(1, Math.round(l.hFrac * h));
      const col = COLS[l.colorIdx];

      if (caps.motion && grains[i]) {
        // Grain pleine largeur, puis recouvrement à droite du front avec couleur plate
        ctx.drawImage(grains[i], 0, ly);
        const flatStart = Math.max(0, frontX);
        if (flatStart > 0 && flatStart < w) {
          // Fondu grain → plat sur fadeW px
          const grdStart = Math.max(0, flatStart - fadeW);
          const grd = ctx.createLinearGradient(grdStart, 0, flatStart, 0);
          grd.addColorStop(0, `rgba(${col[0]},${col[1]},${col[2]},0)`);
          grd.addColorStop(1, `rgb(${col[0]},${col[1]},${col[2]})`);
          ctx.fillStyle = grd;
          ctx.fillRect(grdStart, ly, flatStart - grdStart, lh);
        }
        // Zone plate à droite du front
        if (flatStart < w) {
          ctx.fillStyle = `rgb(${col[0]},${col[1]},${col[2]})`;
          ctx.fillRect(flatStart, ly, w - flatStart, lh);
        }
      } else {
        // Tier low / reduced : couleur plate uniquement
        ctx.fillStyle = `rgb(${col[0]},${col[1]},${col[2]})`;
        ctx.fillRect(0, ly, w, lh);
      }

      // Fissure entre couches
      if (i < layers.length - 1) {
        ctx.strokeStyle = "rgba(0,0,0,0.28)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, ly + lh);
        ctx.lineTo(w, ly + lh);
        ctx.stroke();
      }
    });

    // ── Front lumineux ─────────────────────────────────────────────────────────
    if (phase === "scanning" && frontX > 0 && frontX < w) {
      if (!caps.motion) {
        // Tier reduced : rien (aucun mouvement)
      } else if (!caps.blur) {
        // Tier low : barre fine opaque
        const alpha = haloParam * 0.55;
        ctx.fillStyle = `rgba(200,212,232,${alpha.toFixed(3)})`;
        ctx.fillRect(Math.max(0, frontX - 3), 0, 6, h);
      } else {
        // Tier full / balanced : halo dégradé modulé par le débit
        const haloW = 100;
        const alpha = haloParam * (0.35 + haloIntensity * 0.4);
        const x0 = Math.max(0, frontX - haloW);
        const x1 = Math.min(w, frontX + haloW);
        const grd = ctx.createLinearGradient(x0, 0, x1, 0);
        grd.addColorStop(0, "rgba(200,212,232,0)");
        grd.addColorStop(0.35, `rgba(200,212,232,${(alpha * 0.5).toFixed(3)})`);
        grd.addColorStop(0.5, `rgba(200,212,232,${alpha.toFixed(3)})`);
        grd.addColorStop(0.65, `rgba(200,212,232,${(alpha * 0.5).toFixed(3)})`);
        grd.addColorStop(1, "rgba(200,212,232,0)");
        ctx.fillStyle = grd;
        ctx.fillRect(x0, 0, x1 - x0, h);
      }
    }

    // ── Lumière de fin ─────────────────────────────────────────────────────────
    if (phase === "done" && caps.motion) {
      ctx.fillStyle = "rgba(200,212,232,0.05)";
      ctx.fillRect(0, 0, w, h);
    }

    // ── Compartiment quarantaine + fragments ───────────────────────────────────
    if (fragmentsRef.current.length > 0 && caps.motion) {
      const compX = w - 60;
      const FRAG_DUR = 350;

      // Cadre en tirets cuivre
      ctx.strokeStyle = "rgba(212,137,90,0.5)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(compX, 16, 52, h - 32);
      ctx.setLineDash([]);

      fragmentsRef.current.forEach((frag) => {
        const elapsed = nowMs - frag.startMs;
        const t = Math.max(0, Math.min(1, elapsed / FRAG_DUR));
        const eased = curves.exit(t);
        const curX = frag.originX + (frag.targetX - frag.originX) * eased;
        const col = COLS[layers[frag.layerIdx].colorIdx];

        ctx.fillStyle = `rgb(${col[0]},${col[1]},${col[2]})`;
        ctx.fillRect(Math.round(curX), frag.originY, frag.absW, frag.absH);
        ctx.strokeStyle = "rgba(212,137,90,0.75)";
        ctx.lineWidth = 1;
        ctx.strokeRect(Math.round(curX), frag.originY, frag.absW, frag.absH);
      });
    }
  }, active);

  return (
    <canvas
      ref={canvasRef}
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
      aria-hidden
    />
  );
}

export const mineralStrata: SceneDef = {
  id: "cleanpeak-mineral-strata",
  group: "CleanMyMac (original)",
  title: "Strates minérales",
  note: "Coupe géologique abstraite : ardoise, graphite, cuivre, turquoise. Front lumineux = progression réelle lissée (jamais en avance) ; grain précalculé par couche ; fragments → quarantaine en fin d'analyse.",
  schema: {
    layers:    { kind: "number", label: "Couches",        min: 3, max: 8,   step: 1 },
    grain:     { kind: "number", label: "Grain",          min: 0, max: 1,   step: 0.05 },
    halo:      { kind: "number", label: "Halo du front",  min: 0, max: 1,   step: 0.05 },
    fragments: { kind: "number", label: "Fragments",      min: 0, max: 6,   step: 1 },
    speed:     { kind: "number", label: "Vitesse révél.", min: 0.5, max: 2, step: 0.1 },
  },
  defaults: { layers: 6, grain: 0.6, halo: 0.7, fragments: 4, speed: 1 },
  Component: MineralStrata,
};
