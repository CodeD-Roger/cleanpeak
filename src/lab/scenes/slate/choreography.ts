// Chorégraphie de « l'ardoise qu'on essuie ». Fonctions pures du temps écoulé depuis chaque
// changement d'état réel du moteur (début d'analyse, fin d'analyse). Aucune minuterie : les
// états viennent du flux d'analyse, les durées ci-dessous ne règlent que les transitions.
//
// Principes retenus des références (docs/motion-design/analyse-cleanpeak-essuyee.md) :
// contexte lent et lumineux, contenu rapide ; séquence (la lumière d'abord, l'objet ensuite) ;
// surcroît de lumière bref à l'arrivée ; immobilité totale une fois le résultat affiché.

import { cubicBezier, spring } from "../../../motion-engine";

const outQuart = cubicBezier(0.25, 1, 0.5, 1);
const glintEase = cubicBezier(0.35, 0, 0.2, 1);
const inOut = cubicBezier(0.65, 0, 0.35, 1);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const seg = (t: number, start: number, dur: number) => clamp01((t - start) / dur);

/** Ressort de « mise en main » de l'ardoise : ζ ≈ 0,8, très léger dépassement, ~600 ms. */
const lift = spring({ stiffness: 170, damping: 21 });

export const TIMING = {
  /** début d'analyse : la lumière de travail monte (contexte, linéaire) */
  lightMs: 520,
  /** puis l'ardoise se soulève (objet), décalée */
  liftDelayMs: 90,
  /** apparition du front lumineux */
  frontInDelayMs: 240,
  frontInMs: 260,
  /** fin : extinction du front */
  frontOutMs: 380,
  /** reflet qui traverse la pierre propre */
  glintDelayMs: 100,
  glintMs: 820,
  /** surcroît de lumière à l'arrivée, puis retombée exponentielle */
  bloomPeakMs: 380,
  bloomDecayMs: 680,
  bloomGain: 0.14,
  /** le résultat (texte) arrive quand la lumière est presque posée */
  resultDelayMs: 500,
  /** nombre en 220 ms, précision +70 ms : 290 ms en tout */
  resultMs: 290,
  /** retour au repos (nouvelle analyse ou réinitialisation) : la craie revient */
  resetMs: 450,
} as const;

export interface Pose {
  /** intensité de la lumière de travail 0..1 (0 = ardoise au repos, éclairage ambiant) */
  light: number;
  /** élévation de l'ardoise 0..1 (ressort, peut dépasser 1 de ~2 %) */
  lift: number;
  /** visibilité du front 0..1 */
  front: number;
  /** position du reflet final sur la diagonale, −0,3 → 1,3 (hors de la pierre aux bornes) */
  glint: number;
  /** gain d'exposition additionnel (surcroît de lumière) */
  bloom: number;
  /** apparition du résultat 0..1 */
  result: number;
}

export const REST: Pose = { light: 0, lift: 0, front: 0, glint: -0.3, bloom: 0, result: 0 };

/** Pose pendant l'analyse, `t` ms après le début réel. */
export function scanningPose(t: number): Pose {
  return {
    light: seg(t, 0, TIMING.lightMs),
    lift: t <= TIMING.liftDelayMs ? 0 : lift.at((t - TIMING.liftDelayMs) / 1000).value,
    front: inOut(seg(t, TIMING.frontInDelayMs, TIMING.frontInMs)),
    glint: -0.3,
    bloom: 0,
    result: 0,
  };
}

/** Pose après la fin, `t` ms après que le front a VISUELLEMENT atteint le bord (fin réelle du
 *  moteur + rattrapage plafonné) ; `from` = pose à cet instant. */
export function donePose(t: number, from: Pose): Pose {
  const g = glintEase(seg(t, TIMING.glintDelayMs, TIMING.glintMs));
  let bloom = 0;
  if (t < TIMING.bloomPeakMs) bloom = TIMING.bloomGain * Math.sin((Math.PI / 2) * (t / TIMING.bloomPeakMs));
  // retombée de forme exponentielle mais FINIE : exactement 0 à la fin (immobilité vérifiable)
  else bloom = TIMING.bloomGain * (1 - seg(t, TIMING.bloomPeakMs, TIMING.bloomDecayMs)) ** 3;
  return {
    light: 1,
    lift: Math.max(from.lift, 1),
    front: from.front * (1 - outQuart(seg(t, 0, TIMING.frontOutMs))),
    glint: -0.3 + 1.6 * g,
    bloom,
    result: seg(t, TIMING.resultDelayMs, TIMING.resultMs), // linéaire : chaque ligne a sa courbe
  };
}

/** Retour au repos depuis une pose quelconque. */
export function resetPose(t: number, from: Pose): Pose {
  const k = 1 - inOut(seg(t, 0, TIMING.resetMs));
  return { light: from.light * k, lift: from.lift * k, front: from.front * k, glint: -0.3, bloom: 0, result: from.result * k };
}

/** Durée après laquelle plus rien ne bouge en fin d'analyse (pour suspendre la boucle). */
export const DONE_SETTLE_MS = Math.max(
  TIMING.glintDelayMs + TIMING.glintMs,
  TIMING.bloomPeakMs + TIMING.bloomDecayMs,
  TIMING.resultDelayMs + TIMING.resultMs,
);

/** Mouvement réduit : fondus courts, aucun déplacement ni reflet balayant. */
export function reducedPose(phase: "idle" | "scanning" | "done", t: number): Pose {
  const f = seg(t, 0, 150);
  if (phase === "idle") return REST;
  if (phase === "scanning") return { ...REST, light: f, front: 0 };
  return { ...REST, light: 1, result: f };
}
