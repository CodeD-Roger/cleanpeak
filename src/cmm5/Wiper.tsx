// L'essuie-glace passe une fois sur l'écran bleu quand l'accueil arrive (démonstration : 1,45 s après
// l'apparition, 0,75 s vers la gauche, retour en 0,7 s, petit nuage de poussière à chaque bord), puis
// l'image fixe, identique, reprend sa place.

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ticker } from "../motion-engine/clock";
import { useReducedMotion } from "../motion-engine/react";
import fond from "../assets/heroes/smart-care/essuie/fond.webp";
import bras from "../assets/heroes/smart-care/essuie/bras.webp";
import lame from "../assets/heroes/smart-care/essuie/lame.webp";
import reflet from "../assets/heroes/smart-care/essuie/reflet.webp";
import { ARM_PIVOT, BACK_MS, BLADE_PIVOT, frames, HOLD_MS, LEFT_MS, SWEEP_MS } from "./wiperMotion";

let played = false;
const DELAY_MS = 1450;
const origin = (p: readonly [number, number]): CSSProperties => ({ transformOrigin: `${p[0] / 8}% ${p[1] / 8}%` });

// Poussière : [x, y, taille] en % de l'image, dérive en %, retard. Valeurs fixes : même nuage à chaque fois.
const DUST = Array.from({ length: 16 }, (_, i) => {
  const r = (k: number) => Math.abs(Math.sin((i + 1) * k * 12.9898) * 43758.5453) % 1;
  return { y: 14 + r(1) * 26, size: i < 7 ? 11 + r(2) * 11 : 0.7 + r(2) * 1.1, dx: 5 + r(3) * 12, dy: -9 + r(4) * 12, late: r(5) * 130, alpha: i < 7 ? 0.34 + r(6) * 0.22 : 0.75 };
});

export function Wiper() {
  const reduced = useReducedMotion();
  const [on, setOn] = useState(() => !played && !reduced && typeof Element.prototype.animate === "function");
  const root = useRef<HTMLDivElement>(null);

  // Mouvement réduit activé entre-temps : on s'arrête net sur l'image fixe.
  useEffect(() => {
    if (reduced) setOn(false);
  }, [reduced]);

  useEffect(() => {
    const el = root.current;
    if (!on || !el) return;
    let live = true;
    const anims: Animation[] = [];
    const imgs = [...el.querySelectorAll("img")];
    const begin = performance.now();
    Promise.all(imgs.map((i) => i.decode()))
      .then(() => {
        if (!live) return;
        const delay = Math.max(0, DELAY_MS - (performance.now() - begin));
        const run = (sel: string, k: Keyframe[], o: KeyframeAnimationOptions) =>
          el.querySelectorAll<HTMLElement>(sel).forEach((n) => {
            const a = n.animate(k, { fill: "both", ...o });
            ticker.track(a);
            anims.push(a);
          });
        const f = frames();
        const all = { duration: SWEEP_MS, delay };
        run(".wp-arm, .wp-shade img", f.arm, all);
        run(".wp-blade", f.blade, all);
        // Au repos, le reflet d'origine ; pendant le geste, l'ombre portée du bras.
        run(".wp-rest", [{ opacity: 1 }, { opacity: 0, offset: 0.07 }, { opacity: 0, offset: 0.92 }, { opacity: 1 }], all);
        run(".wp-shade", [{ opacity: 0 }, { opacity: 0.34, offset: 0.07 }, { opacity: 0.34, offset: 0.92 }, { opacity: 0 }], all);
        el.querySelectorAll<HTMLElement>(".wp-dust i").forEach((n, i) => {
          const d = DUST[i % DUST.length]!;
          const left = i < DUST.length;
          const at = delay + d.late + (left ? LEFT_MS * 0.72 : LEFT_MS + HOLD_MS + BACK_MS * 0.62);
          const a = n.animate(
            [
              { opacity: 0, transform: "translate(0,0) scale(0.4)" },
              { opacity: d.alpha, offset: 0.25 },
              { opacity: 0, transform: `translate(${((left ? -d.dx : d.dx) / d.size) * 100}%,${(d.dy / d.size) * 100}%) scale(1.5)` },
            ],
            { duration: 480, delay: at, fill: "both", easing: "cubic-bezier(0.1,0.6,0.3,1)" },
          );
          ticker.track(a);
          anims.push(a);
        });
        el.dataset.ready = "";
        return Promise.all(anims.map((a) => a.finished));
      })
      .then(() => {
        if (!live) return;
        played = true;
        setOn(false);
      })
      .catch((e: unknown) => {
        if (!live) return;
        // L'image fixe reste affichée dessous : l'accueil n'est jamais vide.
        console.error("essuie-glace", e);
        setOn(false);
      });
    return () => {
      live = false;
      anims.forEach((a) => a.cancel());
      delete el.dataset.ready;
    };
  }, [on]);

  if (!on) return null;
  return (
    <div ref={root} className="wp" aria-hidden="true">
      <img src={fond} alt="" draggable={false} />
      <img className="wp-rest" src={reflet} alt="" draggable={false} />
      <div className="wp-glass">
        <div className="wp-shade">
          <img src={bras} alt="" draggable={false} style={origin(ARM_PIVOT)} />
        </div>
      </div>
      <img className="wp-blade" src={lame} alt="" draggable={false} style={origin(BLADE_PIVOT)} />
      <img className="wp-arm" src={bras} alt="" draggable={false} style={origin(ARM_PIVOT)} />
      <div className="wp-dust">
        {[0, 1].flatMap((side) =>
          DUST.map((d, i) => (
            <i key={`${side}-${i}`} style={{ left: `${(side ? 95.5 : 13.5) - d.size / 2}%`, top: `${d.y - d.size / 2}%`, width: `${d.size}%`, height: `${d.size}%` }} />
          )),
        )}
      </div>
    </div>
  );
}
