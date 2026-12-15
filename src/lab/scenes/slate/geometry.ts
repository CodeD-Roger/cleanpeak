// Géométrie de l'ardoise : pavé à coins arrondis et arête chanfreinée en quart de cercle.
// Fonctions pures (testables sans WebGL). Repère objet : x largeur, z profondeur, y hauteur ;
// face supérieure à y = h, centrée en (0, 0).

export interface SlabMesh {
  /** x, y, z par sommet */
  positions: Float32Array;
  /** normales unitaires */
  normals: Float32Array;
  indices: Uint16Array;
}

export interface SlabSpec {
  width: number;
  depth: number;
  height: number;
  /** rayon des coins vus de dessus */
  corner: number;
  /** rayon du chanfrein de l'arête supérieure (≤ corner, ≤ height) */
  bevel: number;
  /** segments par quart de coin */
  cornerSegs?: number;
  /** anneaux du chanfrein */
  bevelSegs?: number;
}

/** Contour à coins arrondis (sens trigonométrique), avec la normale extérieure 2D de chaque point. */
export function roundedOutline(w: number, d: number, r: number, segs: number): { p: [number, number][]; n: [number, number][] } {
  const p: [number, number][] = [];
  const n: [number, number][] = [];
  const cx = w / 2 - r;
  const cz = d / 2 - r;
  const centers: [number, number, number][] = [
    [cx, cz, 0],
    [-cx, cz, Math.PI / 2],
    [-cx, -cz, Math.PI],
    [cx, -cz, (3 * Math.PI) / 2],
  ];
  for (const [ox, oz, a0] of centers)
    for (let i = 0; i <= segs; i++) {
      const a = a0 + (i / segs) * (Math.PI / 2);
      const c = Math.cos(a);
      const s = Math.sin(a);
      p.push([ox + c * r, oz + s * r]);
      n.push([c, s]);
    }
  return { p, n };
}

export function buildSlab(s: SlabSpec): SlabMesh {
  const cs = s.cornerSegs ?? 8;
  const bs = s.bevelSegs ?? 5;
  const bevel = Math.min(s.bevel, s.corner, s.height);
  const { p: outline, n: onorm } = roundedOutline(s.width, s.depth, s.corner, cs);
  const N = outline.length;
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  const vert = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => {
    pos.push(x, y, z);
    nor.push(nx, ny, nz);
    return pos.length / 3 - 1;
  };

  // Anneaux : du bord intérieur de la face supérieure (retrait = bevel) jusqu'au bas du chant.
  // Le chanfrein est un quart de cercle de rayon `bevel` : angle 0 → normale verticale,
  // angle π/2 → normale horizontale.
  const rings: number[] = [];
  for (let k = 0; k <= bs; k++) {
    const a = (k / bs) * (Math.PI / 2);
    const inset = bevel * (1 - Math.sin(a));
    const y = s.height - bevel * (1 - Math.cos(a));
    const ny = Math.cos(a);
    const nh = Math.sin(a);
    rings.push(pos.length / 3);
    for (let i = 0; i < N; i++) {
      const [x, z] = outline[i];
      const [ox, oz] = onorm[i];
      vert(x - ox * inset, y, z - oz * inset, ox * nh, ny, oz * nh);
    }
  }
  // chant vertical : doublon de l'anneau bas du chanfrein (normale horizontale) puis bas
  for (const y of [s.height - bevel, 0]) {
    rings.push(pos.length / 3);
    for (let i = 0; i < N; i++) vert(outline[i][0], y, outline[i][1], onorm[i][0], 0, onorm[i][1]);
  }
  // Face supérieure : éventail depuis le centre (contour convexe).
  const c = vert(0, s.height, 0, 0, 1, 0);
  const top = rings[0];
  for (let i = 0; i < N; i++) idx.push(c, top + ((i + 1) % N), top + i);
  // Bandes entre anneaux successifs (on saute la jonction chanfrein → chant, doublée exprès
  // pour garder une normale nette sur l'arête).
  for (let r = 0; r < rings.length - 1; r++) {
    if (r === bs) continue;
    const A = rings[r];
    const B = rings[r + 1];
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      idx.push(A + i, A + j, B + i, B + i, A + j, B + j);
    }
  }
  if (pos.length / 3 > 65535) throw new Error("ardoise : trop de sommets pour des indices 16 bits");
  return { positions: new Float32Array(pos), normals: new Float32Array(nor), indices: new Uint16Array(idx) };
}
