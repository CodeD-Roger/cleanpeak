// Cinématique de l'essuie-glace de l'écran bleu (calques de 800 × 800, poses relevées sur l'image
// d'origine). Le bras tourne autour de son pivot avec raccourci de perspective ; la lame suit l'articulation.

export const ARM_PIVOT = [422.5, 103.5] as const;
export const BLADE_PIVOT = [685.5, 223.5] as const;

/** Commande (degrés, sens horaire) → [a, b, c, d] de la matrice CSS du bras, rotation de la lame. */
const POSES: [number, number, number, number, number, number][] = [
  [0, 1, 0, 0, 1, 0],
  [30, 0.802274, 0.153269, -0.360279, 0.894931, 5.956],
  [60, 0.495881, 0.433972, -0.856998, 0.384408, 15.017],
  [95, -0.145885, 0.761304, -0.86748, -0.405444, 26.009],
  [125, -0.570635, 0.826148, -0.825599, -0.565758, 32.905],
];

/** Interpolation monotone par morceaux (Hermite), pour un geste sans à-coups entre les poses. */
export function pose(angle: number): { arm: [number, number, number, number]; blade: number; joint: [number, number] } {
  const x = Math.min(125, Math.max(0, angle));
  let i = 0;
  while (i < POSES.length - 2 && x > POSES[i + 1]![0]) i++;
  const p = (k: number) => POSES[Math.min(POSES.length - 1, Math.max(0, k))]!;
  const [a, b] = [p(i), p(i + 1)];
  const h = b[0] - a[0];
  const s = (x - a[0]) / h;
  const at = (c: number) => {
    const slope = (k: number) => {
      const [q, r] = [p(k - 1), p(k + 1)];
      return (r[c]! - q[c]!) / (r[0] - q[0]);
    };
    const s2 = s * s;
    const s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * a[c]! + (s3 - 2 * s2 + s) * h * slope(i) + (3 * s2 - 2 * s3) * b[c]! + (s3 - s2) * h * slope(i + 1);
  };
  const arm: [number, number, number, number] = [at(1), at(2), at(3), at(4)];
  const dx = BLADE_PIVOT[0] - ARM_PIVOT[0];
  const dy = BLADE_PIVOT[1] - ARM_PIVOT[1];
  return { arm, blade: at(5), joint: [ARM_PIVOT[0] + arm[0] * dx + arm[2] * dy, ARM_PIVOT[1] + arm[1] * dx + arm[3] * dy] };
}

export const LEFT_MS = 750;
export const HOLD_MS = 150;
export const BACK_MS = 700;
export const SWEEP_MS = LEFT_MS + HOLD_MS + BACK_MS;

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);

/** Angle du bras à l'instant `t` (ms) : droite → gauche, arrêt bref, retour à la position d'origine. */
export function sweep(t: number): number {
  if (t <= 0 || t >= SWEEP_MS) return 0;
  if (t < LEFT_MS) return 125 * ease(t / LEFT_MS);
  if (t < LEFT_MS + HOLD_MS) return 125;
  return 125 * (1 - ease((t - LEFT_MS - HOLD_MS) / BACK_MS));
}

export function frames(): { arm: Keyframe[]; blade: Keyframe[] } {
  const n = 64;
  const arm: Keyframe[] = [];
  const blade: Keyframe[] = [];
  for (let i = 0; i <= n; i++) {
    const p = pose(sweep((i / n) * SWEEP_MS));
    const pct = (v: number) => `${(v / 8).toFixed(3)}%`;
    arm.push({ offset: i / n, transform: `matrix(${p.arm.map((v) => v.toFixed(5)).join(",")},0,0)` });
    blade.push({
      offset: i / n,
      transform: `translate(${pct(p.joint[0] - BLADE_PIVOT[0])},${pct(p.joint[1] - BLADE_PIVOT[1])}) rotate(${p.blade.toFixed(3)}deg)`,
    });
  }
  return { arm, blade };
}
