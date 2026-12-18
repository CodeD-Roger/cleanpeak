// Illustrations de la Protection d'après la démonstration de Moonlock (1080p) : aucun fichier source
// n'existe, tout est redessiné en vectoriel (octogone aux lunettes, portable et son halo).

import type { ReactNode } from "react";

export function GlassesHero({ calm = false }: { calm?: boolean }) {
  return (
    <svg className="ml-octa" viewBox="0 0 240 216" aria-hidden="true" data-calm={calm || undefined}>
      <defs>
        <linearGradient id="ml-face" x1="0" y1="0" x2="0.15" y2="1">
          <stop offset="0" stopColor="#d46bd6" />
          <stop offset="0.36" stopColor="#8f2b94" />
          <stop offset="0.68" stopColor="#4b0d52" />
          <stop offset="1" stopColor="#5d1463" />
        </linearGradient>
        <linearGradient id="ml-edge" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#c9b6cf" />
          <stop offset="0.4" stopColor="#6b4a70" />
          <stop offset="0.7" stopColor="#2c0832" />
          <stop offset="1" stopColor="#a66fae" />
        </linearGradient>
        <linearGradient id="ml-glass" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f3b9fb" />
          <stop offset="1" stopColor="#c272e8" />
        </linearGradient>
        <radialGradient id="ml-shine" cx="0.4" cy="0.02" r="0.75">
          <stop offset="0" stopColor="#ffd9ff" stopOpacity="0.75" />
          <stop offset="1" stopColor="#ffd9ff" stopOpacity="0" />
        </radialGradient>
        <filter id="ml-soft" x="-20%" y="-20%" width="140%" height="150%">
          <feDropShadow dx="0" dy="5" stdDeviation="4" floodColor="#2b0030" floodOpacity="0.7" />
        </filter>
      </defs>
      <path d="M72 16h96q9 0 15 6l40 44q6 7 5 16l-6 66q-1 8-7 14l-40 36q-6 6-15 6H80q-9 0-15-6l-40-36q-6-6-7-14l-6-66q-1-9 5-16l40-44q6-6 15-6z" fill="url(#ml-edge)" />
      <path d="M75 9h90q9 0 15 6l37 42q6 7 5 15l-6 64q-1 8-7 14l-37 35q-6 5-14 5H82q-8 0-14-5l-37-35q-6-6-7-14l-6-64q-1-8 5-15l37-42q6-6 15-6z" fill="url(#ml-face)" stroke="#ffffff2e" />
      <path d="M75 9h90q9 0 15 6l37 42q6 7 5 15l-2 22Q120 70 20 94l-2-22q-1-8 5-15l37-42q6-6 15-6z" fill="url(#ml-shine)" />
      <g filter="url(#ml-soft)" fill="none" stroke="url(#ml-glass)" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M66 96 88 48q3-6 9-6h6" />
        <path d="M174 96 152 48q-3-6-9-6h-6" />
      </g>
      <g filter="url(#ml-soft)">
        <path fillRule="evenodd" fill="url(#ml-glass)" d="M58 92h52q10 0 10 7 0-7 10-7h52q8 0 7 9l-3 18q-3 17-20 17h-18q-15 0-20-13l-5-13q-3-5-6 0l-5 13q-5 13-20 13H74q-17 0-20-17l-3-18q-1-9 7-9zM74 127l17-24h8l-17 24zM91 127l17-24h4l-13 24zM144 127l17-24h8l-17 24zM161 127l13-18v10l-5 8z" />
      </g>
    </svg>
  );
}

export function LaptopArt() {
  return (
    <svg className="ml-laptop" viewBox="0 0 420 320" aria-hidden="true">
      <defs>
        <linearGradient id="ml-screen" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#e9fbd2" />
          <stop offset="0.5" stopColor="#c8f7b4" />
          <stop offset="1" stopColor="#6fe9dc" />
        </linearGradient>
        <linearGradient id="ml-base" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#8ce7d0" />
          <stop offset="0.35" stopColor="#8f86e6" />
          <stop offset="1" stopColor="#5d59b8" />
        </linearGradient>
        <radialGradient id="ml-haze" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0.72" stopColor="var(--ml-tone)" stopOpacity="0" />
          <stop offset="0.96" stopColor="var(--ml-tone)" stopOpacity="0.32" />
          <stop offset="1" stopColor="var(--ml-tone)" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g className="ml-halo">
        <circle cx="250" cy="126" r="190" fill="url(#ml-haze)" />
        <circle cx="250" cy="126" r="176" fill="none" stroke="var(--ml-tone)" strokeWidth="5" />
        <circle cx="252" cy="126" r="169" fill="none" stroke="var(--ml-tone)" strokeWidth="1.5" opacity="0.6" />
        <circle cx="255" cy="127" r="162" fill="none" stroke="var(--ml-tone)" strokeWidth="1" opacity="0.4" />
      </g>
      <g className="ml-pc">
        <path d="M176 46q1-9 10-9h236v146H170z" fill="#1f2450" />
        <path d="M184 51q0-6 6-6h232v131H178z" fill="url(#ml-screen)" />
        <path d="M170 183h252v14H150z" fill="#3b3f86" />
        <path d="M150 197h272v15H158q-8 0-10-8z" fill="url(#ml-base)" />
      </g>
    </svg>
  );
}

/** Pièce de verre de Moonlock : tranche sombre, face éclairée par le haut, pictogramme en relief. */
function Glass({ id, shape, tones, children }: { id: string; shape: string; tones: { face: string[]; edge: string[]; sign: string[]; shine: string; shade: string }; children: ReactNode }) {
  const stops = (c: string[]) => c.map((x, i) => <stop key={i} offset={i / (c.length - 1)} stopColor={x} />);
  return (
    <svg className="ml-octa" viewBox="0 0 240 216" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-face`} x1="0" y1="0" x2="0.15" y2="1">{stops(tones.face)}</linearGradient>
        <linearGradient id={`${id}-edge`} x1="0" y1="0" x2="1" y2="1">{stops(tones.edge)}</linearGradient>
        <linearGradient id={`${id}-sign`} x1="0" y1="0" x2="0" y2="1">{stops(tones.sign)}</linearGradient>
        <radialGradient id={`${id}-shine`} cx="0.4" cy="0" r="0.72">
          <stop offset="0" stopColor={tones.shine} stopOpacity="0.7" />
          <stop offset="1" stopColor={tones.shine} stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}-glint`} cx="0.86" cy="0.62" r="0.3">
          <stop offset="0" stopColor="#fff" stopOpacity="0.4" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <filter id={`${id}-soft`} x="-20%" y="-20%" width="140%" height="150%">
          <feDropShadow dx="0" dy="5" stdDeviation="4" floodColor={tones.shade} floodOpacity="0.75" />
        </filter>
      </defs>
      <path d={shape} transform="translate(0 9)" fill={`url(#${id}-edge)`} />
      <path d={shape} fill={`url(#${id}-face)`} stroke="#ffffff33" />
      <path d={shape} fill={`url(#${id}-shine)`} />
      <path d={shape} fill={`url(#${id}-glint)`} />
      <g filter={`url(#${id}-soft)`} fill={`url(#${id}-sign)`}>{children}</g>
    </svg>
  );
}

export function UmbrellaHero() {
  return (
    <Glass
      id="ml-um"
      shape="M44 12C70 2 92 12 120 12s50-10 76 0c24 10 30 38 20 62-7 16-7 34 2 52 12 26 4 56-20 66-26 10-46-12-78-12s-52 22-78 12c-24-10-32-40-20-66 9-18 9-36 2-52C14 50 20 22 44 12z"
      tones={{ face: ["#c9c934", "#8c8f12", "#4a4d06", "#5d6110"], edge: ["#d9db8a", "#6c6f1c", "#1d2002", "#a3a83c"], sign: ["#f1f2b4", "#c9cd5a"], shine: "#fbffb0", shade: "#1c2000" }}
    >
      <path d="M66 100c0-33 23-57 51-59v-5q0-3 3-3t3 3v5c28 2 51 26 51 59q-9-9-18 0-9-9-18 0-9-9-18 0-9-9-18 0-9-9-18 0-9-9-18 0z" />
      <path d="M116.500 102h7v42q0 14-13 14t-13-13v-3h7v3q0 6 6 6t6-7z" />
    </Glass>
  );
}

export function LeavesHero() {
  const leaf = (
    <>
      <path d="M-2 62h4V4h-4z" />
      {[8, 22, 36].map((y) => (
        <g key={y}>
          <path d={`M-3 ${y + 12}c-15-1-20-9-20-19 13 0 20 7 20 19z`} />
          <path d={`M3 ${y + 12}c15-1 20-9 20-19-13 0-20 7-20 19z`} />
        </g>
      ))}
      <path d="M0 8c-8-7-8-15 0-23 8 8 8 16 0 23z" />
    </>
  );
  return (
    <Glass
      id="ml-lf"
      shape="M108 8q12-6 24 0l68 24q12 5 13 17l5 84q0 13-11 20l-74 46q-13 7-26 0l-74-46q-11-7-11-20l5-84q1-12 13-17z"
      tones={{ face: ["#9a9ce0", "#5457a8", "#25265f", "#30316f"], edge: ["#c9caf0", "#50529a", "#0d0e33", "#7d80cc"], sign: ["#d3d4ff", "#8b8de0"], shine: "#e4e5ff", shade: "#0b0c33" }}
    >
      <g transform="translate(86 78) rotate(-17)">{leaf}</g>
      <g transform="translate(150 66) rotate(17)">{leaf}</g>
    </Glass>
  );
}
