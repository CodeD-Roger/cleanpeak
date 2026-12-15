// FLIP : mesurer (First), muter le DOM (Last), inverser (Invert), jouer (Play) en transform,
// donc sans recalcul de mise en page pendant l'animation.

import { ticker } from "./clock";
import { springToCss, type SpringParams } from "./easing";

export interface FlipOptions {
  spring: SpringParams;
  /** Mouvement réduit : pas de déplacement, la mise en page change sans animation. */
  reduced?: boolean;
}

export function measure(els: Iterable<HTMLElement>): Map<HTMLElement, DOMRect> {
  const m = new Map<HTMLElement, DOMRect>();
  for (const el of els) m.set(el, el.getBoundingClientRect());
  return m;
}

/** Anime chaque élément de son ancienne boîte vers la nouvelle. À appeler après la mutation. */
export function play(before: Map<HTMLElement, DOMRect>, o: FlipOptions): Animation[] {
  if (o.reduced) return [];
  const { easing, durationMs } = springToCss(o.spring);
  const out: Animation[] = [];
  for (const [el, a] of before) {
    if (!el.isConnected) continue;
    const b = el.getBoundingClientRect();
    if (!b.width || !b.height) continue;
    const dx = a.left - b.left, dy = a.top - b.top, sx = a.width / b.width, sy = a.height / b.height;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.005 && Math.abs(sy - 1) < 0.005) continue;
    out.push(
      ticker.track(el.animate(
        [
          { transformOrigin: "0 0", transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` },
          { transformOrigin: "0 0", transform: "none" },
        ],
        { duration: durationMs, easing },
      )),
    );
  }
  return out;
}

/**
 * Variante « géométrie » : anime position et taille réelles (left/top/width/height) depuis
 * l'ancienne boîte. Le contenu se remet en page à chaque image : pas de texte déformé, au prix
 * d'un recalcul de mise en page — à réserver à quelques éléments positionnés en absolu.
 */
export function playLayout(before: Map<HTMLElement, DOMRect>, o: FlipOptions): Animation[] {
  if (o.reduced) return [];
  const { easing, durationMs } = springToCss(o.spring);
  const out: Animation[] = [];
  for (const [el, a] of before) {
    const parent = el.offsetParent as HTMLElement | null;
    if (!el.isConnected || !parent) continue;
    const b = el.getBoundingClientRect();
    if (Math.abs(a.left - b.left) < 0.5 && Math.abs(a.top - b.top) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5) continue;
    const p = parent.getBoundingClientRect();
    const box = (r: DOMRect) => ({ left: `${r.left - p.left}px`, top: `${r.top - p.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    out.push(ticker.track(el.animate([box(a), box(b)], { duration: durationMs, easing })));
  }
  return out;
}
