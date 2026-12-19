// Passage d'un écran à l'autre À L'INTÉRIEUR d'un module (accueil → analyse → résultats → examen),
// chorégraphie relevée image par image sur la démonstration de CleanMyMac 5 (1080p, 30 i/s,
// docs/motion-design/timings-video-cmm5.md) :
//   - « slide » : l'ancien contenu part vers le haut en se floutant, court vide, le nouveau monte
//     du bas, flou → net ; le bouton rond, lui, ne bouge pas (il change de couleur ou de libellé) ;
//   - « morph » (accueil → analyse) : pareil pour les textes, mais l'illustration ne quitte pas
//     l'écran : elle glisse jusqu'à sa place d'analyse ;
//   - « zoom » / « unzoom » : la feuille d'examen naît de la carte cliquée, et y retourne ;
//   - « card » : Nettoyer depuis l'examen, la feuille se resserre en carte d'exécution (`data-exec`).
//
// L'écran sortant reste monté (inerte) le temps de sa sortie. Sans animations (mouvement réduit,
// environnement de test), le changement est immédiat.

import { Disc3D } from "./hero3d/Disc3D";
import "./hero3d/hero3d.css";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ticker, useReducedMotion } from "../motion-engine";
import { HeroImage, type HeroModule } from "../components/HeroImage";
import "./motion.css";

export type SwapMode = "first" | "slide" | "morph" | "zoom" | "unzoom" | "card";

/** 0 accueil, 1 analyse / exécution, 2 résultats, 3 examen détaillé. */
export type SwapLevel = 0 | 1 | 2 | 3;

export function swapMode(from: SwapLevel, to: SwapLevel): SwapMode {
  if (to === 3 && from !== 3) return "zoom";
  if (from === 3 && to === 2) return "unzoom";
  if (from === 3 && to === 1) return "card";
  if (from === 0 && to === 1) return "morph";
  return "slide";
}

/** Durée de vie maximale de l'écran sortant (sortie la plus longue : 60 + 230 ms, marge comprise). */
const OUT_MS = 340;
const SHEET_MS = 200;
const MORPH_MS = 460;

// Dernier élément cliqué (souris ou clavier) : la feuille d'examen naît de sa carte.
let pressed: Element | null = null;
if (typeof window !== "undefined") {
  window.addEventListener("click", (e) => (pressed = e.target instanceof Element ? e.target : null), true);
}
const CARD = "[data-zoom], .lb-card, .cc5-card, .ml-card, .scg-card";

/** Durée minimale d'un écran d'analyse : une lecture instantanée (registre) laisse quand même voir
 *  l'écran arriver et partir. Nulle sans animations. */
export const minScan = (reduced: boolean) => (reduced || !animates() ? 0 : 1600);

const animates = () => typeof Element !== "undefined" && typeof Element.prototype.animate === "function";

/** Transformation qui amène `to` exactement sur `from`. */
function onto(from: DOMRect, to: DOMRect): string {
  const x = from.left + from.width / 2 - (to.left + to.width / 2);
  const y = from.top + from.height / 2 - (to.top + to.height / 2);
  return `translate(${x}px, ${y}px) scale(${from.width / Math.max(1, to.width)}, ${from.height / Math.max(1, to.height)})`;
}

interface Out {
  id: string;
  mode: SwapMode;
  node: ReactNode;
}

export function Swap({ id, level, children }: { id: string; level: SwapLevel; children: ReactNode }) {
  const reduced = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const shown = useRef<{ level: SwapLevel; node: ReactNode }>({ level, node: children });
  const origin = useRef<DOMRect | null>(null);
  const [scene, setScene] = useState<{ id: string; mode: SwapMode }>({ id, mode: "first" });
  const [out, setOut] = useState<Out | null>(null);

  if (scene.id !== id) {
    const mode = swapMode(shown.current.level, level);
    setScene({ id, mode });
    setOut(reduced || !animates() ? null : { id: scene.id, mode, node: shown.current.node });
  }
  useLayoutEffect(() => {
    shown.current = { level, node: children };
  });

  useLayoutEffect(() => {
    const el = root.current;
    if (!out || !el) return;
    const inc = el.querySelector(":scope > .sw:not(.sw-out)");
    const old = el.querySelector(":scope > .sw-out");
    if (out.mode === "zoom") {
      const sheet = inc?.querySelector("[data-sheet]");
      const card = pressed && old?.contains(pressed) ? (pressed.closest(CARD) ?? pressed) : null;
      origin.current = card?.getBoundingClientRect() ?? null;
      if (sheet) {
        const from = origin.current ? onto(origin.current, sheet.getBoundingClientRect()) : "scale(0.9)";
        ticker.track(
          sheet.animate([{ transform: from, opacity: 0 }, { opacity: 1, offset: 0.6 }, { transform: "none", opacity: 1 }], {
            duration: SHEET_MS,
            easing: "cubic-bezier(0.2, 0, 0.1, 1)",
          }),
        );
      }
    } else if (out.mode === "unzoom" || out.mode === "card") {
      const sheet = old?.querySelector("[data-sheet]");
      if (sheet) {
        const target = out.mode === "card" ? (inc?.querySelector("[data-exec]")?.getBoundingClientRect() ?? null) : origin.current;
        const to = target ? onto(target, sheet.getBoundingClientRect()) : "scale(0.9)";
        ticker.track(
          sheet.animate([{ transform: "none", opacity: 1 }, { opacity: 0.85, offset: 0.4 }, { transform: to, opacity: 0 }], {
            duration: SHEET_MS,
            easing: "cubic-bezier(0.4, 0, 0.6, 1)",
            fill: "forwards",
          }),
        );
      }
    } else if (out.mode === "morph") {
      const a = old?.querySelector("[data-morph]");
      const b = inc?.querySelector("[data-morph]");
      if (a && b) {
        ticker.track(
          b.animate([{ transform: onto(a.getBoundingClientRect(), b.getBoundingClientRect()) }, { transform: "none" }], {
            duration: MORPH_MS,
            easing: "cubic-bezier(0.4, 0, 0.2, 1)",
          }),
        );
      }
    }
  }, [out]);

  // Clavier : la feuille d'examen reçoit le focus ; au retour, il revient au bouton qui l'a ouverte.
  const opener = useRef(-1);
  const buttons = () => [...(root.current?.querySelectorAll<HTMLButtonElement>(":scope > .sw:not(.sw-out) button") ?? [])];
  useLayoutEffect(() => {
    if (scene.mode === "zoom") {
      const sheet = root.current?.querySelector<HTMLElement>(":scope > .sw:not(.sw-out) [data-sheet]");
      if (sheet) {
        sheet.tabIndex = -1;
        sheet.focus({ preventScroll: true });
      }
    } else if (scene.mode === "unzoom" && opener.current >= 0) buttons()[opener.current]?.focus({ preventScroll: true });
  }, [scene]);

  useEffect(() => {
    if (!out) return;
    const timer = window.setTimeout(() => setOut(null), OUT_MS / Math.max(0.05, ticker.timeScale));
    return () => window.clearTimeout(timer);
  }, [out]);

  return (
    <div
      className="sw-root"
      ref={root}
      onClickCapture={(e) => {
        const b = (e.target as Element).closest?.("button");
        if (b && level < 3) opener.current = buttons().indexOf(b);
      }}
    >
      <div key={id} className={`sw sw-${scene.mode}${out ? " sw-busy" : ""}`}>
        {children}
      </div>
      {out && out.id !== id && (
        <div key={out.id} className={`sw sw-out sw-${out.mode}`} inert aria-hidden="true">
          {out.node}
        </div>
      )}
    </div>
  );
}

/** Illustration pendant une analyse : arrive avec l'image d'accueil, puis bascule doucement dans
 *  l'espace (le disque s'aplatit et revient, vidéo 7 min) tant que l'analyse tourne. */
export function ScanHero({ module, className = "" }: { module: HeroModule; className?: string }) {
  const [state, setState] = useState<"intro" | "scanning">("intro");
  useEffect(() => {
    const id = requestAnimationFrame(() => setState("scanning"));
    return () => cancelAnimationFrame(id);
  }, []);
  return (
    <div className={`sw-hero ${className}`} data-morph aria-hidden="true">
      {module === "cleanup" ? (
        // Vrai disque 3D : la bascule vient de la scène elle-même, pas d'une image inclinée en CSS.
        <div className="sw-3d">
          <Disc3D fallback={<div className="sw-rock"><HeroImage module={module} state={state} size={290} /></div>} />
        </div>
      ) : (
        <div className="sw-rock">
          <HeroImage module={module} state={state} size={290} />
        </div>
      )}
    </div>
  );
}
