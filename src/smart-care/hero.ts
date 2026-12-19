// Hero Smart Care — rendu Canvas 2D (choix A du cahier des charges Vague 2).
//
// Pourquoi 2D et pas WebGL : (1) modèle Smart Care = `CMProgressIndicator`, arc circulaire
// déterminé, 389 ms EaseInEaseOut par événement (timing-analysis.md §3, timings-dynamiques-v5.md §1.8) ;
// aucun shader Metal spécifique n'est utilisé pour l'anneau (le `.metallib UbiquitousButton`
// concerne le bouton, pas l'anneau — shaders-v5.md). (2) Portable Windows : canvas 2D
// marche partout (pas de SwiftShader, pas de contexte perdu). (3) Dans le VPS sans GPU,
// WebGL = ~1 i/s, inutilisable pour la mesure ; 2D = temps réel.
//
// Peint un anneau 280×280 (cercle central modèle/5, `SmartScanProgressViewController`), avec :
//   - piste pointillée très tenue,
//   - arc principal en accent menthe, épaisseur 6 px,
//   - rotation lente du halo pour l'« effet vivant » (20 s linéaire, `.infinity`, mesure statique),
//   - léger glow radial derrière.
// Anti-crénelage : HiDPI respecté. Reduce-motion : pas de rotation.

export interface HeroPaint {
  /** Progression affichée 0..1 (lissée en amont par ScanFeed.display). */
  progress: number;
  /** Temps horloge en ms (monotone croissant), pour la rotation lente du halo. */
  tMs: number;
  /** « indéterminé » : aucun événement fiable reçu → anneau pulse sans fraction. */
  indeterminate: boolean;
  /** `prefers-reduced-motion` : pas de rotation, pas de pulsation. */
  reduced: boolean;
  /** Couleurs lues depuis les jetons (voir smart-care.css). */
  accent: string;
  accentSoft: string;
  text: string;
  textMuted: string;
}

/** Diamètre logique du cercle central modèle/5. */
export const HERO_DIAMETER = 280;
const STROKE = 6;
/** Rotation du halo : `CABasicAnimation(rotation)` 20 s × .infinity (timing-analysis.md §3). */
const HALO_PERIOD_MS = 20_000;
const TAU = Math.PI * 2;

export function sizeCanvas(canvas: HTMLCanvasElement, cssSize = HERO_DIAMETER): number {
  const dpr = Math.min(3, Math.max(1, (globalThis.devicePixelRatio ?? 1)));
  const px = Math.round(cssSize * dpr);
  if (canvas.width !== px || canvas.height !== px) {
    canvas.width = px;
    canvas.height = px;
  }
  canvas.style.width = `${cssSize}px`;
  canvas.style.height = `${cssSize}px`;
  return dpr;
}

export function paintHero(ctx: CanvasRenderingContext2D, p: HeroPaint, cssSize = HERO_DIAMETER): void {
  const dpr = sizeCanvas(ctx.canvas, cssSize);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const cx = cssSize / 2;
  const cy = cssSize / 2;
  const r = cssSize / 2 - STROKE;
  ctx.clearRect(0, 0, cssSize, cssSize);

  // Halo radial très doux derrière.
  const glow = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r * 1.05);
  glow.addColorStop(0, p.accentSoft);
  glow.addColorStop(1, "transparent");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, r + STROKE, 0, TAU);
  ctx.fill();

  // Piste pointillée (`ss-orbit` modèle, visible dans le binaire Phase 6 commit d9a4170).
  const dashRotate = p.reduced ? 0 : ((p.tMs % HALO_PERIOD_MS) / HALO_PERIOD_MS) * TAU;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(dashRotate);
  ctx.strokeStyle = p.textMuted;
  ctx.globalAlpha = 0.28;
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 6]);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.stroke();
  ctx.restore();

  // Arc principal (progression). Indéterminé : secteur de 25 % qui tourne lentement, aucune fraction.
  ctx.lineWidth = STROKE;
  ctx.lineCap = "round";
  ctx.strokeStyle = p.accent;
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
  ctx.beginPath();
  if (p.indeterminate) {
    const base = p.reduced ? -Math.PI / 2 : -Math.PI / 2 + ((p.tMs % 1600) / 1600) * TAU;
    ctx.arc(cx, cy, r, base, base + TAU * 0.25);
  } else {
    const frac = Math.max(0, Math.min(1, p.progress));
    if (frac > 0) ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + TAU * frac);
  }
  ctx.stroke();
}
