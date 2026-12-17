// Fond « ardoise » des vues modulaires (phase 6, exercice 2.4 — identité CleanPeak).
//
// Remplace le dégradé rose/mauve de `smart-scan/gradient.ts` pour les six modules en volume :
// une peinture d'ardoise (deux ocres de gris profond interpolés verticalement), discrètement
// teintée de l'accent du module (lagon, rouille, malachite, cuivre…) et bordée d'une vignette
// douce. Aucune peinture en continu : on peint une fois sur le canevas, le navigateur étire.
//
// Les scènes WebGL (shaders ChatGPT, non modifiées) ont `clearColor(0,0,0,0)` et un fragment
// de « film » qui n'écrit qu'une ombre semi-transparente (R,G,B = 0.103, 0.024, 0.22) : cette
// ombre se pose naturellement au-dessus de l'ardoise sans conflit de ton.
//
// Les valeurs RGB correspondent aux jetons `--cp-*` d'identity.css ; dupliquées ici parce que
// le contexte Canvas 2D ne résout pas les variables CSS. Si ces jetons changent, mettre cette
// table à jour (test `backdrop.test.ts` vérifie l'harmonie visuelle, pas l'égalité exacte).

/** Palette de référence : chaque couleur = [r, g, b] 0..255. */
export const SLATE = {
  deep:    [10, 13, 18],   // --cp-ardoise-990 : coins de vignette
  bottom:  [16, 20, 27],   // --cp-ardoise-950 : bas de rampe
  middle:  [20, 24, 31],   // --cp-ardoise-900 : milieu
  top:     [27, 32, 41],   // --cp-ardoise-800 : haut de rampe (lueur douce)
  chalk:   [236, 230, 218], // --cp-craie-50  : halo central de vignette
} as const;

/** Accents « terre » du manifeste (identity.css §5), en RGB pour Canvas 2D.
 *  Alignés sur ACCENTS/M3D_ACCENTS de src/modules/accents.ts. */
export const ACCENT_RGB = {
  cuivre:    [184, 116, 74],  // --cp-cuivre-500
  lagon:     [90, 143, 168],  // --cp-lagon-500
  malachite: [90, 154, 119],  // --cp-malachite-500
  soufre:    [201, 162, 74],  // --cp-soufre-500
  rouille:   [184, 81, 56],   // --cp-rouille-500
} as const;

export type AccentName = keyof typeof ACCENT_RGB;

/** Accent d'ardoise par identifiant de module (miroir de M3D_ACCENTS). */
export const MODULE_TINT: Record<string, AccentName> = {
  attachments:  "lagon",
  trash:        "rouille",
  threats:      "rouille",
  privacy:      "lagon",
  maintenance:  "malachite",
  optimization: "malachite",
};

type RGB = readonly [number, number, number] | number[];

const clamp255 = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Mélange `rgb × (1 − amount)` + `tint × amount`. Fonction pure (testée). */
export function mixTint(rgb: RGB, tint: RGB, amount: number): [number, number, number] {
  const a = Math.max(0, Math.min(1, amount));
  return [
    lerp(rgb[0], tint[0], a),
    lerp(rgb[1], tint[1], a),
    lerp(rgb[2], tint[2], a),
  ];
}

/** Couleur du fond ardoise au point (x, y) dans le repère 1222 × 1024, teinté par `accent`.
 *  Fonction pure (testée), indépendante de Canvas. */
export function slateAt(x: number, y: number, accent: AccentName | null): [number, number, number] {
  // Rampe verticale ardoise (3 arrêts : top → middle → bottom).
  const w = 1222;
  const h = 1024;
  const ty = Math.max(0, Math.min(1, y / h));
  let base: [number, number, number];
  if (ty < 0.45) {
    const t = ty / 0.45;
    base = [
      lerp(SLATE.top[0], SLATE.middle[0], t),
      lerp(SLATE.top[1], SLATE.middle[1], t),
      lerp(SLATE.top[2], SLATE.middle[2], t),
    ];
  } else {
    const t = (ty - 0.45) / 0.55;
    base = [
      lerp(SLATE.middle[0], SLATE.bottom[0], t),
      lerp(SLATE.middle[1], SLATE.bottom[1], t),
      lerp(SLATE.middle[2], SLATE.bottom[2], t),
    ];
  }

  // Teinte d'accent en haut-droite (quart lumineux), à faible densité : 8 % au pic, nulle au loin.
  if (accent) {
    const tint = ACCENT_RGB[accent];
    const dx = (x - w * 0.78) / (w * 0.55);
    const dy = (y - h * 0.18) / (h * 0.55);
    const d2 = dx * dx + dy * dy;
    const falloff = Math.exp(-d2 * 1.8);  // large nuée
    base = mixTint(base, tint, 0.08 * falloff);
  }

  // Vignette : les coins basculent vers `deep`, pour concentrer le regard sur la scène.
  const cx = (x - w / 2) / (w / 2);
  const cy = (y - h / 2) / (h / 2);
  const r = Math.sqrt(cx * cx + cy * cy);
  const vignette = Math.max(0, Math.min(1, (r - 0.55) / 0.55));  // 0 au centre, 1 aux coins
  if (vignette > 0) base = mixTint(base, SLATE.deep, 0.55 * vignette);

  // Léger halo de « craie » au centre très discret (lumière de la scène).
  const halo = Math.exp(-(cx * cx + cy * cy) * 2.8) * 0.045;
  if (halo > 0) base = mixTint(base, SLATE.chalk, halo);

  return base;
}

/** Peint le fond ardoise dans `canvas`. Basse définition : le dégradé est doux, le navigateur
 *  l'étire. `accent` vaut `null` pour un fond strictement neutre (hors modules). */
export function paintSlate(canvas: HTMLCanvasElement, accent: AccentName | null, w = 306, h = 256): void {
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D indisponible");
  const img = ctx.createImageData(w, h);
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const x = ((px + 0.5) * 1222) / w;
      const y = ((py + 0.5) * 1024) / h;
      const rgb = slateAt(x, y, accent);
      const o = (py * w + px) * 4;
      img.data[o] = clamp255(rgb[0]);
      img.data[o + 1] = clamp255(rgb[1]);
      img.data[o + 2] = clamp255(rgb[2]);
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}
