// Mouvement du disque pendant l'analyse, relevé sur la démonstration de CleanMyMac (3 min 37 s) : pas un
// balancement mais une précession, l'axe du disque incliné qui fait lentement le tour, comme une pièce
// qui finit de tourner. Fonctions pures : testées sans WebGL.

/** Pose moyenne : haut du disque légèrement reculé. La précession passe presque de face, comme la démonstration. */
export const REST = { x: -0.17, y: 0.06 };
/** Inclinaison ajoutée autour de la pose de repos (radians) et durée d'un tour de précession (ms). */
export const AMPLITUDE = 0.22;
export const PERIOD = 2900;
/** Montée de l'amplitude au départ : la pose part exactement de l'image fixe. */
export const RAMP = 1100;

const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/** Inclinaison (rotation autour de X puis de Y, radians) et légère respiration d'échelle à `t` ms. */
export function pose(t: number): { x: number; y: number; scale: number } {
  const ramp = ease(t / RAMP);
  // Amplitude qui respire un peu (rapport non entier : jamais deux tours identiques).
  const a = AMPLITUDE * ramp * (1 + 0.18 * Math.sin((2 * Math.PI * t) / 7300));
  const phi = (2 * Math.PI * t) / PERIOD;
  return {
    x: REST.x + a * Math.cos(phi),
    y: REST.y + a * Math.sin(phi) * 1.1,
    scale: 1 + 0.025 * ramp * Math.sin((2 * Math.PI * t) / (PERIOD * 2)),
  };
}

/** Matrice 3×3 (colonnes, pour WebGL) objet → caméra : Ry(y)·Rx(x). */
export function rotation(x: number, y: number): Float32Array {
  const [cx, sx, cy, sy] = [Math.cos(x), Math.sin(x), Math.cos(y), Math.sin(y)];
  // Rx = [1 0 0; 0 cx -sx; 0 sx cx], Ry = [cy 0 sy; 0 1 0; -sy 0 cy] ; M = Ry·Rx
  return new Float32Array([
    cy, 0, -sy, // colonne 0
    sy * sx, cx, cy * sx, // colonne 1
    sy * cx, -sx, cy * cx, // colonne 2
  ]);
}
