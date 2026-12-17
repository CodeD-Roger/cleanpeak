// Scène CleanPeak (originale) : anneau d'analyse. Arc = progression réelle lissée ; graduations
// = règles terminées ; halo = débit réel de fichiers lus ; libellé = dossier réellement parcouru.

import { useRef } from "react";
import { useFeed, useFrame } from "../../motion-engine";
import type { SceneDef, SceneProps } from "../types";

function ScanRing({ params, feed, caps }: SceneProps) {
  useFeed(feed);
  const arc = useRef<SVGCircleElement>(null);
  const halo = useRef<SVGCircleElement>(null);
  const pct = useRef<HTMLDivElement>(null);
  const R = 120;
  const C = 2 * Math.PI * R;
  const glow = Number(params.glow);
  useFrame(() => {
    const v = feed.display;
    if (arc.current) arc.current.style.strokeDashoffset = String(C * (1 - v));
    if (pct.current) pct.current.textContent = `${Math.floor(v * 100)} %`;
    if (halo.current) {
      const intensity = feed.phase === "scanning" ? Math.min(1, feed.rate.rate / 50000) : 0;
      halo.current.style.opacity = String(caps.glow ? intensity * glow : 0);
    }
  }, feed.phase !== "idle");
  const rules = feed.last?.rule_count ?? 0;
  return (
    <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center" }}>
      <svg viewBox="-160 -160 320 320" width="62%" style={{ overflow: "visible" }}>
        <defs>
          <linearGradient id="ring" x1="0" x2="1" y1="0" y2="1">
            <stop offset="0" stopColor="#5eead4" />
            <stop offset="1" stopColor="#818cf8" />
          </linearGradient>
          <filter id="blur" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="14" />
          </filter>
        </defs>
        <circle ref={halo} r={R} fill="none" stroke="url(#ring)" strokeWidth={Number(params.width) * 2.4} filter={caps.blur ? "url(#blur)" : undefined} style={{ opacity: 0, transition: "opacity 400ms" }} />
        <circle r={R} fill="none" stroke="rgba(255,255,255,.07)" strokeWidth={Number(params.width)} />
        <circle ref={arc} r={R} fill="none" stroke="url(#ring)" strokeWidth={Number(params.width)} strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C} transform="rotate(-90)" />
        {Array.from({ length: rules }, (_, i) => {
          const a = (i / rules) * 2 * Math.PI - Math.PI / 2;
          const done = i < (feed.last?.rule_index ?? 0) || feed.phase === "done";
          return <circle key={i} cx={Math.cos(a) * (R + 22)} cy={Math.sin(a) * (R + 22)} r={done ? 3.5 : 2} fill={done ? "#5eead4" : "rgba(255,255,255,.25)"} style={{ transition: "all 300ms cubic-bezier(.22,1,.36,1)" }} />;
        })}
      </svg>
      <div style={{ position: "absolute", textAlign: "center" }}>
        <div ref={pct} style={{ font: "600 44px var(--font-display)", fontVariantNumeric: "tabular-nums" }}>0 %</div>
        <div style={{ color: "var(--text-muted)", fontSize: 13, maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {feed.phase === "done" ? `${feed.summary?.candidates ?? 0} candidats` : feed.last?.current ?? feed.last?.rule_id ?? "prêt"}
        </div>
      </div>
    </div>
  );
}

export const scanRing: SceneDef = {
  id: "cleanpeak-scan-ring",
  group: "CleanMyMac (original)",
  title: "Anneau d'analyse",
  note: "Arc = progression réelle lissée (ressort critique, jamais en avance ni en arrière) ; points = règles terminées ; halo = débit réel de fichiers lus.",
  schema: {
    width: { kind: "number", label: "Épaisseur", min: 2, max: 24, step: 1, unit: " px" },
    glow: { kind: "number", label: "Halo", min: 0, max: 1, step: 0.05 },
  },
  defaults: { width: 10, glow: 0.6 },
  Component: ScanRing,
};
