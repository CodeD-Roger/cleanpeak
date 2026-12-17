// Rendu 2D canvas de l'ardoise (scène `cleanpeak-slate-scan`, v5).
//
// Pourquoi 2D et non WebGL2 ? Deux contraintes de l'exercice 2.3 : la narration prime sur la
// virtuosité graphique, et ce poste rend WebGL2 à ~1 i/s via SwiftShader (impossible d'auditer
// visuellement). Un rendu canvas 2D procédural, testable et déterministe, est le choix juste
// pour la v5 ; la montée en WebGL2 avec shaders (comme `src/lab/scenes/slate/`) reste prévue
// en sous-tâche 2.5 (polish).
//
// Deux couches :
//   - l'ardoise (schiste) : ton ardoise-990 → ardoise-700, grain bas (bruit de valeur précalculé)
//   - la craie : grain haut teinté craie-100 / craie-200, masqué par un faisceau narratif.
//
// Trois modes narratifs :
//   - « reveal » (scan) : la craie est visible SOUS le front qui balaie — elle apparaît.
//   - « full »   (done) : la craie est visible partout, uniformément.
//   - « wipe »   (cleaning) : la craie est visible APRÈS le front qui balaie — elle disparaît.
// Aucune donnée simulée : les trois modes sont pilotés par le front réel (feed.display pour le
// scan, un décompte local 0..1 pour le nettoyage, car l'IPC de nettoyage n'émet pas de
// progression par règle).

export interface SlateView {
  /** Redessine à partir des trois paramètres narratifs (idempotent, pas d'horloge interne). */
  draw(front: number, chalkAmount: number, mode: "reveal" | "full" | "wipe"): void;
  /** Adapte la résolution interne à la taille affichée (DPR). */
  resize(): void;
  dispose(): void;
}

/** Bruit de valeur 2D déterministe, précalculé une fois. Résolution basse (128 × 128), étiré. */
function makeNoise(size: number, seed: number): Float32Array {
  const n = new Float32Array(size * size);
  // Générateur mulberry32 (déterministe, reproductible pour les tests)
  let s = seed >>> 0;
  const rnd = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < n.length; i++) n[i] = rnd();
  return n;
}

/** fBm : trois octaves de bruit de valeur, pour un grain « pierre ». Résultat 0..1. */
export function fbm(noise: Float32Array, size: number, x: number, y: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  for (let o = 0; o < 3; o++) {
    const fx = ((x * freq) % 1 + 1) % 1;
    const fy = ((y * freq) % 1 + 1) % 1;
    const i = Math.floor(fx * size);
    const j = Math.floor(fy * size);
    sum += noise[j * size + i] * amp;
    amp *= 0.5;
    freq *= 2;
  }
  return Math.min(1, sum);
}

/** Masque de craie au point (u, v) ∈ [0, 1]² selon le mode et la position du front. */
export function chalkMask(u: number, v: number, front: number, mode: "reveal" | "full" | "wipe"): number {
  // La frontière ondule légèrement (basse fréquence, amplitude 3 % en v), le front n'est jamais
  // une ligne droite nette : plus honnête visuellement, et cohérent avec le ton « artisanal »
  // de l'identité (manifeste ardoise, section « gestes »).
  const wobble = 0.03 * Math.sin(v * Math.PI * 3.1);
  const edge = front + wobble;
  const soft = 0.06; // pénombre
  if (mode === "full") return 1;
  if (mode === "reveal") {
    // craie visible pour u < edge (le front révèle en progressant vers la droite)
    if (u > edge + soft) return 0;
    if (u < edge - soft) return 1;
    return 1 - (u - (edge - soft)) / (2 * soft);
  }
  // wipe : craie visible pour u > edge (le front essuie en progressant)
  if (u < edge - soft) return 0;
  if (u > edge + soft) return 1;
  return (u - (edge - soft)) / (2 * soft);
}

/** Lecture d'une couleur hex (`#RRGGBB`), utilitaire interne. */
function hex(s: string): [number, number, number] {
  const n = parseInt(s.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// Les tokens identité sont lus sur :root au premier appel. Si la racine n'existe pas (tests
// jsdom sans style), on retombe sur les valeurs documentées de identity.css.
function readToken(name: string, fallback: string): string {
  if (typeof getComputedStyle !== "function" || typeof document === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

export function createSlateView(canvas: HTMLCanvasElement): SlateView {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D indisponible");

  const noise = makeNoise(128, 0x5a1e);
  const chalkNoise = makeNoise(128, 0x3b2c);

  // Tokens résolus une fois à la création.
  const ard990 = hex(readToken("--cp-ardoise-990", "#0A0D12"));
  const ard900 = hex(readToken("--cp-ardoise-900", "#14181F"));
  const ard800 = hex(readToken("--cp-ardoise-800", "#1B2029"));
  const ard700 = hex(readToken("--cp-ardoise-700", "#232A35"));
  const craie100 = hex(readToken("--cp-craie-100", "#D5CFC3"));
  const craie300 = hex(readToken("--cp-craie-300", "#948D7F"));

  let W = 1;
  let H = 1;
  let slateBaked: ImageData | null = null;

  const resize = () => {
    const r = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    W = Math.max(64, Math.round(r.width * dpr));
    H = Math.max(64, Math.round(r.height * dpr));
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
      slateBaked = null;
    }
  };
  resize();

  // Peinture de l'ardoise (fond + grain, bordure arrondie) : cuite une fois par taille.
  const bakeSlate = () => {
    ctx.save();
    ctx.clearRect(0, 0, W, H);
    // Ombre de contact sous l'ardoise.
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    const sw = W * 0.74;
    const sh = H * 0.06;
    ctx.beginPath();
    ctx.ellipse(W / 2, H * 0.84, sw / 2, sh, 0, 0, Math.PI * 2);
    ctx.filter = "blur(18px)";
    ctx.fill();
    ctx.filter = "none";
    // Rectangle ardoise centré, 70 % × 54 %, coins 2 %.
    const slateW = W * 0.72;
    const slateH = H * 0.5;
    const x = (W - slateW) / 2;
    const y = (H - slateH) / 2 - H * 0.02;
    const r = Math.min(slateW, slateH) * 0.03;
    // Dégradé « schiste » (plus clair au centre-haut, plus sombre aux bords).
    const grad = ctx.createLinearGradient(x, y, x, y + slateH);
    grad.addColorStop(0, `rgb(${ard800[0]},${ard800[1]},${ard800[2]})`);
    grad.addColorStop(0.55, `rgb(${ard900[0]},${ard900[1]},${ard900[2]})`);
    grad.addColorStop(1, `rgb(${ard990[0]},${ard990[1]},${ard990[2]})`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    roundRect(ctx, x, y, slateW, slateH, r);
    ctx.fill();
    // Liseré clair en haut, foncé en bas (biseau).
    ctx.lineWidth = 1;
    ctx.strokeStyle = `rgba(${ard700[0]},${ard700[1]},${ard700[2]},0.9)`;
    ctx.stroke();
    // Grain pierre : bruit de valeur superposé à faible opacité (ne noircit pas l'ardoise).
    const img = ctx.getImageData(x, y, slateW, slateH);
    for (let py = 0; py < slateH; py++) {
      for (let px = 0; px < slateW; px++) {
        const u = px / slateW;
        const v = py / slateH;
        const g = fbm(noise, 128, u * 6, v * 6);
        const delta = (g - 0.5) * 18; // ±9 niveaux
        const o = (py * slateW + px) * 4;
        img.data[o] = Math.min(255, Math.max(0, img.data[o] + delta));
        img.data[o + 1] = Math.min(255, Math.max(0, img.data[o + 1] + delta));
        img.data[o + 2] = Math.min(255, Math.max(0, img.data[o + 2] + delta));
      }
    }
    ctx.putImageData(img, x, y);
    ctx.restore();
    slateBaked = ctx.getImageData(0, 0, W, H);
    // Mémorise les coordonnées du rectangle d'ardoise pour la couche craie.
    slateRect = { x, y, w: slateW, h: slateH };
  };

  let slateRect = { x: 0, y: 0, w: 1, h: 1 };

  const paintChalk = (front: number, amount: number, mode: "reveal" | "full" | "wipe") => {
    if (amount <= 0) return;
    const { x, y, w, h } = slateRect;
    const img = ctx.getImageData(x, y, w, h);
    for (let py = 0; py < h; py++) {
      for (let px = 0; px < w; px++) {
        const u = px / w;
        const v = py / h;
        const m = chalkMask(u, v, front, mode);
        if (m <= 0) continue;
        // Densité de craie : bruit haute fréquence (grains) + voile de fond (dépôt uniforme).
        const grain = fbm(chalkNoise, 128, u * 22, v * 22);
        const streak = Math.max(0, fbm(chalkNoise, 128, u * 4 + 0.3, v * 1.5) - 0.42) * 1.6;
        const density = Math.min(1, 0.22 + grain * 0.55 + streak * 0.5) * amount * m;
        const o = (py * w + px) * 4;
        const c1 = density * 0.65;
        const c2 = density * 0.35;
        img.data[o] = Math.min(255, img.data[o] * (1 - density) + craie100[0] * c1 + craie300[0] * c2);
        img.data[o + 1] = Math.min(255, img.data[o + 1] * (1 - density) + craie100[1] * c1 + craie300[1] * c2);
        img.data[o + 2] = Math.min(255, img.data[o + 2] * (1 - density) + craie100[2] * c1 + craie300[2] * c2);
      }
    }
    ctx.putImageData(img, x, y);
  };

  const paintFrontGlow = (front: number, mode: "reveal" | "full" | "wipe") => {
    if (mode === "full") return;
    const { x, y, w, h } = slateRect;
    const fx = x + front * w;
    const g = ctx.createLinearGradient(fx - w * 0.04, 0, fx + w * 0.04, 0);
    g.addColorStop(0, "rgba(230, 182, 151, 0)"); // cuivre-200
    g.addColorStop(0.5, "rgba(230, 182, 151, 0.42)");
    g.addColorStop(1, "rgba(230, 182, 151, 0)");
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    ctx.fillStyle = g;
    ctx.beginPath();
    roundRect(ctx, x, y, w, h, Math.min(w, h) * 0.03);
    ctx.clip();
    ctx.fillRect(x, y - 4, w, h + 8);
    ctx.restore();
  };

  return {
    resize,
    draw(front, chalkAmount, mode) {
      if (!slateBaked) bakeSlate();
      ctx.putImageData(slateBaked!, 0, 0);
      paintChalk(front, chalkAmount, mode);
      paintFrontGlow(front, mode);
    },
    dispose() {
      slateBaked = null;
    },
  };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
