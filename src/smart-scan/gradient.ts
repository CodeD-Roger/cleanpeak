// Fond indigo / rose / violet de la maquette : neuf rangées de sept couleurs relevées sur
// design.png (repère 1222 × 1024 de la zone principale), interpolées une seule fois dans une
// petite toile étirée par le navigateur. Aucun rendu en continu.

const XS = [0, 176, 322, 572, 856, 1036, 1222];
const ROWS: [number, string][] = [
  [0, "2f2a82 3c3491 5243a4 7f68c6 787ddd 6d84df 677edc"],
  [120, "392683 53379a 7d4fad b581c5 a790e0 8794e7 7d87e3"],
  [240, "492a8b 8248a5 c368ac df82ad d791cc b395e1 b98cd4"],
  [365, "613499 af5aa6 ea81a7 f190a2 ec97bf ce96d5 dd90c7"],
  [466, "773e9f bf65ab e576a9 f7819d ef8eb4 e593c6 f18bb1"],
  [590, "763d9f b15bab cf6ead e37ba8 e57db2 ea84b6 d075ba"],
  [700, "66369a 994fab b45fb0 cf79b6 c96fba c76ebc ad61bc"],
  [844, "562d8f 7a40a5 8f4cb0 af60b6 9f57bb 9552b9 8647af"],
  [1024, "543090 5e3196 6d379e 7d42aa 7535a5 6f37a1 6b369d"],
];

const rgb = (hex: string) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Couleur [r,g,b] du fond au point (x, y) du repère maquette. Fonction pure (testée). */
export function gradientAt(x: number, y: number): number[] {
  const row = (str: string) => {
    const cols = str.split(" ").map(rgb);
    const j = Math.max(1, XS.findIndex((v) => v >= x));
    const t = Math.min(1, Math.max(0, (x - XS[j - 1]) / (XS[j] - XS[j - 1])));
    return cols[j].map((c, k) => lerp(cols[j - 1][k], c, t));
  };
  const i = Math.max(1, ROWS.findIndex(([pos]) => pos >= y));
  const t = Math.min(1, Math.max(0, (y - ROWS[i - 1][0]) / (ROWS[i][0] - ROWS[i - 1][0])));
  const a = row(ROWS[i - 1][1]);
  const b = row(ROWS[i][1]);
  return a.map((c, k) => lerp(c, b[k], t));
}

/** Peint le fond dans `canvas` (basse définition : le dégradé est lisse, le navigateur l'étire). */
export function paintGradient(canvas: HTMLCanvasElement, w = 306, h = 256): void {
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D indisponible");
  const img = ctx.createImageData(w, h);
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const [r, g, b] = gradientAt(((px + 0.5) * 1222) / w, ((py + 0.5) * 1024) / h);
      const o = (py * w + px) * 4;
      img.data[o] = r;
      img.data[o + 1] = g;
      img.data[o + 2] = b;
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}
