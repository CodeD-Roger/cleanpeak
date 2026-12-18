// Vague 5 — composant React enveloppant un bouton CTA du flou radial animé CMM 5.
// Voir `shader.ts` pour le GLSL et `docs/motion-design/shaders-cmm5.md` §7 pour le reverse
// complet du `.metallib` (`CMM5UbiquitousButton_CMM5UbiquitousButton.bundle`).
//
// Règles projet respectées :
// - Horloge unique `ticker.add(...)` du motion-engine (pause fenêtre cachée/réduite).
// - `prefers-reduced-motion` ET `caps.motion === false` → rendu statique (frame 0 fixe),
//   plus aucun appel au GPU.
// - Contexte WebGL 2 indisponible (jsdom, driver cassé, extension perdue) → rendu statique
//   par CSS (gradient radial via `data-fallback="1"`). Aucune exception lancée.
// - Pause auto quand la fenêtre est hors écran (le ticker se suspend tout seul) et quand
//   le composant est démonté (GC propre, pas de fuite WebGL).
// - Couleur de teinte : prop `accent` ou, par défaut, lecture de la variable CSS `--accent`
//   héritée du module courant — signature couleur CMM 5 par module.

import { memo, useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { ticker } from "../../motion-engine/clock";
import { useReducedMotion, useTier } from "../../motion-engine/react";
import {
  DEFAULT_UNIFORMS,
  FRAGMENT_SRC,
  VERTEX_SRC,
  type GlowUniforms,
} from "./shader";
import "./cta-glow.css";

export interface CtaGlowProps {
  /** Contenu enveloppé — typiquement un `<button className="sc-cta">…</button>`. */
  children: ReactNode;
  /** Active le halo. Désactivé → canvas statique. Par défaut `true`. */
  active?: boolean;
  /** Couleur de teinte (CSS color). `auto` lit `--accent` au montage. */
  accent?: string | "auto";
  /** Débordement autour du bouton (px). Correspond au rayon du halo. */
  spread?: number;
  /** Surcharge des paramètres du shader (tous optionnels). */
  uniforms?: Partial<GlowUniforms>;
  className?: string;
}

interface GL {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  vbo: WebGLBuffer;
  vao: WebGLVertexArrayObject;
  locs: Record<string, WebGLUniformLocation | null>;
  dispose(): void;
}

/** Convertit une CSS color (via `getComputedStyle`) en triplet [r,g,b] linéaire approché. */
function parseColor(cssColor: string): [number, number, number] {
  // `rgb(r g b / a)` ou `rgb(r, g, b)` ; getComputedStyle renvoie cette forme sous Chromium.
  const m = cssColor.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (!m) return [0.6, 0.85, 1.0]; // bleu doux par défaut (ne doit jamais arriver)
  // Approximation sRGB → linéaire (pow 2.2). Suffit pour une teinte, pas pour une mesure.
  const toLin = (s: string) => Math.pow(Math.max(0, Math.min(1, Number(s) / 255)), 2.2);
  return [toLin(m[1]), toLin(m[2]), toLin(m[3])];
}

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error("createShader");
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh) ?? "?";
    gl.deleteShader(sh);
    throw new Error(`Compilation shader : ${log}`);
  }
  return sh;
}

function initGL(canvas: HTMLCanvasElement): GL | null {
  let gl: WebGL2RenderingContext | null = null;
  try {
    gl = canvas.getContext("webgl2", {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      powerPreference: "low-power",
      preserveDrawingBuffer: false,
    });
  } catch {
    // jsdom lève une erreur « Not implemented » : rendu sans WebGL = fallback CSS.
    return null;
  }
  if (!gl) return null;
  let program: WebGLProgram | null = null;
  let vs: WebGLShader | null = null;
  let fs: WebGLShader | null = null;
  let vbo: WebGLBuffer | null = null;
  let vao: WebGLVertexArrayObject | null = null;
  try {
    vs = compile(gl, gl.VERTEX_SHADER, VERTEX_SRC);
    fs = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SRC);
    program = gl.createProgram();
    if (!program) throw new Error("createProgram");
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) ?? "link");
    }

    // Quad plein écran (deux triangles).
    vbo = gl.createBuffer();
    if (!vbo) throw new Error("createBuffer");
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    vao = gl.createVertexArray();
    if (!vao) throw new Error("createVertexArray");
    gl.bindVertexArray(vao);
    const posLoc = gl.getAttribLocation(program, "a_pos");
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    // Les shaders attachés peuvent être supprimés après le link.
    gl.deleteShader(vs);
    vs = null;
    gl.deleteShader(fs);
    fs = null;

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); // prémultiplié

    const UNIFORMS = [
      "u_time",
      "u_canvas",
      "u_accent",
      "u_sigma",
      "u_directionPower",
      "u_spinPower",
      "u_dirSamples",
      "u_spinSamples",
      "u_noisePower",
      "u_timeMultiplier",
      "u_motion",
    ];
    const locs: Record<string, WebGLUniformLocation | null> = {};
    for (const n of UNIFORMS) locs[n] = gl.getUniformLocation(program, n);

    const prog = program;
    const buf = vbo;
    const varr = vao;
    return {
      gl,
      program: prog,
      vbo: buf,
      vao: varr,
      locs,
      dispose() {
        try {
          gl.deleteProgram(prog);
          gl.deleteBuffer(buf);
          gl.deleteVertexArray(varr);
        } catch {
          /* contexte déjà perdu */
        }
        gl.getExtension("WEBGL_lose_context")?.loseContext();
      },
    };
  } catch (e) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    if (program) gl.deleteProgram(program);
    if (vbo) gl.deleteBuffer(vbo);
    if (vao) gl.deleteVertexArray(vao);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return null;
  }
}

function CtaGlowInner({
  children,
  active = true,
  accent = "auto",
  spread = 56,
  uniforms,
  className,
}: CtaGlowProps) {
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const reduced = useReducedMotion();
  const { caps } = useTier();
  const motionOn = active && !reduced && caps.motion;
  const u = { ...DEFAULT_UNIFORMS, ...(uniforms ?? {}) };

  // Mesure du canvas en pixels physiques (DPR) et init / teardown GL.
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const root = rootRef.current;
    if (!canvas || !root) return;

    // Taille CSS du canvas : la même que le wrapper, étendue par `spread` via CSS.
    const resize = () => {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2); // garde-fou perf
      const w = Math.max(1, Math.round(r.width * dpr));
      const h = Math.max(1, Math.round(r.height * dpr));
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
    };
    resize();

    const glRes = initGL(canvas);
    // Observateur de taille, optionnel (jsdom n'a pas ResizeObserver).
    const RO = (window as unknown as { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
    if (!glRes) {
      // Fallback CSS : marque le canvas pour que le gradient radial du .css prenne la main. Le
      // canevas est masqué (un contexte né perdu y affiche une vignette grise du navigateur).
      canvas.dataset.fallback = "1";
      canvas.dataset.lost = "1";
      root.dataset.fallback = "1";
      const ro = RO ? new RO(resize) : null;
      ro?.observe(root);
      return () => ro?.disconnect();
    }

    const { gl, program, vao, locs } = glRes;

    // Couleur résolue au montage (couvre `auto` → lecture de --accent).
    const resolveAccent = (): [number, number, number] => {
      const raw =
        accent === "auto" || !accent
          ? getComputedStyle(root).getPropertyValue("--accent").trim() ||
            getComputedStyle(root).color
          : accent;
      return parseColor(raw);
    };
    let accentLin = resolveAccent();

    const render = (tSec: number) => {
      if (gl.isContextLost()) return;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.uniform1f(locs.u_time, tSec);
      gl.uniform2f(locs.u_canvas, canvas.width, canvas.height);
      gl.uniform3f(locs.u_accent, accentLin[0], accentLin[1], accentLin[2]);
      gl.uniform1f(locs.u_sigma, u.sigma);
      gl.uniform1f(locs.u_directionPower, u.directionPower);
      gl.uniform1f(locs.u_spinPower, u.spinPower);
      gl.uniform1i(locs.u_dirSamples, Math.max(1, Math.min(16, u.dirSamples)));
      gl.uniform1i(locs.u_spinSamples, Math.max(1, Math.min(16, u.spinSamples)));
      gl.uniform1f(locs.u_noisePower, u.noisePower);
      gl.uniform1f(locs.u_timeMultiplier, u.timeMultiplier);
      gl.uniform1f(locs.u_motion, motionOn ? 1 : 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.bindVertexArray(null);
    };

    // Image statique : on dessine une fois à t=0 et basta.
    let acc = 0;
    render(0);
    // Perte survenue pendant la compilation, avant l'abonnement à `webglcontextlost`.
    if (gl.isContextLost()) {
      canvas.dataset.fallback = "1";
      canvas.dataset.lost = "1";
      root.dataset.fallback = "1";
    }

    let unsub: (() => void) | null = null;
    if (motionOn) {
      unsub = ticker.add((dt) => {
        acc += dt / 1000;
        render(acc);
      });
    }

    const ro = RO
      ? new RO(() => {
          resize();
          render(acc);
        })
      : null;
    ro?.observe(root);

    const onLost = (e: Event) => {
      e.preventDefault();
      unsub?.();
      canvas.dataset.fallback = "1";
      // Chromium dessine une vignette grise « contexte perdu » DANS le canevas : on le masque et
      // le halo de repli passe sur le conteneur (vu en capture le 2026-12-18).
      canvas.dataset.lost = "1";
      root.dataset.fallback = "1";
    };
    canvas.addEventListener("webglcontextlost", onLost);

    const onAccentPoll = () => {
      accentLin = resolveAccent();
      render(acc);
    };
    // Repolling de l'accent au changement de thème (mode sombre). Le ticker rafraîchit déjà
    // chaque frame en motion-on, mais en statique on a besoin d'un redraw explicite.
    const mql = window.matchMedia?.("(prefers-color-scheme: dark)");
    mql?.addEventListener?.("change", onAccentPoll);

    return () => {
      unsub?.();
      ro?.disconnect();
      canvas.removeEventListener("webglcontextlost", onLost);
      mql?.removeEventListener?.("change", onAccentPoll);
      glRes.dispose();
    };
  }, [
    motionOn,
    accent,
    u.sigma,
    u.directionPower,
    u.spinPower,
    u.dirSamples,
    u.spinSamples,
    u.noisePower,
    u.timeMultiplier,
  ]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    root.style.setProperty("--cta-glow-spread", `${spread}px`);
  }, [spread]);

  return (
    <span ref={rootRef} className={["cta-glow-root", className].filter(Boolean).join(" ")}>
      <canvas ref={canvasRef} className="cta-glow-canvas" aria-hidden="true" />
      {children}
    </span>
  );
}

export const CtaGlow = memo(CtaGlowInner);
