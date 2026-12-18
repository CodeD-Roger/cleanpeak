// Illustrations de la Protection d'après la démonstration de Moonlock (1080p) : aucun fichier source
// n'existe, tout est redessiné en vectoriel (octogone aux lunettes, portable et son halo).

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
