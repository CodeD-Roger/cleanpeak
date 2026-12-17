// Scène CleanPeak (originale) : « l'ardoise qu'on essuie ». Une ardoise de schiste, voilée de
// craie, est essuyée par le front d'analyse. Tout est piloté par le flux RÉEL du moteur :
//   front = progression réelle lissée (feed.display) ; intensité = débit réel de fichiers lus ;
//   poussière = hausse réelle du nombre de candidats ; fin = événement de fin du moteur.
// Rendu WebGL2 sans bibliothèque (voir docs/motion-design/rendu-3d.md pour le choix).

import { useEffect, useRef, useState } from "react";
import { formatBytes, formatNumber } from "../../lib/format";
import { fr } from "../../i18n/fr";
import { ticker, useFeed, type ScanFeed } from "../../motion-engine";
import type { SceneDef, SceneProps } from "../types";
import { DONE_SETTLE_MS, donePose, REST, reducedPose, resetPose, scanningPose, type Pose } from "./slate/choreography";
import { Dust } from "./slate/dust";
import { buildSlab } from "./slate/geometry";
import { attrib, buffer, lookAt, model, mul, perspective, program, uniforms } from "./slate/gl";
import { BG_FS, BG_VS, DUST_FS, DUST_VS, SHADOW_FS, SHADOW_VS, SLAB_FS, SLAB_VS } from "./slate/shaders";

const SLAB = { width: 2, depth: 1.3, height: 0.07, corner: 0.085, bevel: 0.026 };
const outQuartJs = (t: number) => 1 - (1 - t) ** 4;

/** Mesures par image lues par l'enregistreur (instrumentation, `record=1`). */
let probe: Record<string, number | string> = {};
(window as unknown as { __sceneProbe: () => object }).__sceneProbe = () => probe;

const MODES = ["balayage", "onde", "diagonale"] as const;

/** Coordonnée du front (identique au shader) pour un point (x, z) de la face. */
export function frontCoord(mode: number, x: number, z: number): number {
  const qx = x / SLAB.width + 0.5;
  const qz = z / SLAB.depth + 0.5;
  if (mode === 1) return Math.hypot(qx - 0.5, (qz - 0.5) * (SLAB.depth / SLAB.width)) * 1.38;
  if (mode === 2) return qx * 0.72 + (1 - qz) * 0.28;
  return qx;
}

/** Vitesse maximale du front affiché (largeur d'ardoise par seconde). Le front peut être en
 *  retard sur le réel (rattrapage lisible), jamais en avance. */
const FRONT_MAX_SPEED = 1.15;

/** Libellé utilisateur d'une règle (jamais l'identifiant technique). */
function ruleLabel(id: string | undefined): string {
  if (!id) return "";
  const k = `rule.${id}.label` as keyof typeof fr;
  return (fr[k] as string | undefined) ?? "";
}

function totalCandidates(feed: ScanFeed): number {
  let n = 0;
  for (const r of Object.values(feed.results)) n += r.candidates;
  return n;
}

type Renderer = ReturnType<typeof createRenderer>;

function createRenderer(canvas: HTMLCanvasElement, dustCap: number) {
  const gl = canvas.getContext("webgl2", { antialias: true, alpha: false, premultipliedAlpha: true, powerPreference: "high-performance" });
  if (!gl) throw new Error("WebGL2 indisponible : la scène ne peut pas s'afficher sur ce système.");

  const owned: WebGLBuffer[] = [];
  const own = (b: WebGLBuffer) => (owned.push(b), b);
  const quad = own(buffer(gl, gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1])));

  const bgP = program(gl, BG_VS, BG_FS);
  const bgU = uniforms(gl, bgP, ["uRes", "uLight", "uBand", "uBloom"] as const);
  const bgVao = gl.createVertexArray();
  gl.bindVertexArray(bgVao);
  attrib(gl, bgP, "aPos", quad, 2);

  const shP = program(gl, SHADOW_VS, SHADOW_FS);
  const shU = uniforms(gl, shP, ["uViewProj", "uHalf", "uCorner", "uLift"] as const);
  const shVao = gl.createVertexArray();
  gl.bindVertexArray(shVao);
  attrib(gl, shP, "aPos", quad, 2);

  const mesh = buildSlab({ ...SLAB, cornerSegs: 10, bevelSegs: 6 });
  const slP = program(gl, SLAB_VS, SLAB_FS);
  const slU = uniforms(gl, slP, ["uViewProj", "uModel", "uCam", "uSize", "uFront", "uFrontVis", "uFrontW", "uMode", "uLight", "uGlint", "uBloom", "uChalk", "uEnergy", "uSparkle", "uDetail", "uBump", "uBandColor"] as const);
  const slVao = gl.createVertexArray();
  gl.bindVertexArray(slVao);
  attrib(gl, slP, "aPos", own(buffer(gl, gl.ARRAY_BUFFER, mesh.positions)), 3);
  attrib(gl, slP, "aNor", own(buffer(gl, gl.ARRAY_BUFFER, mesh.normals)), 3);
  own(buffer(gl, gl.ELEMENT_ARRAY_BUFFER, mesh.indices));

  const dust = new Dust({ capacity: Math.max(1, dustCap), halfW: SLAB.width / 2, halfD: SLAB.depth / 2, top: SLAB.height });
  const duP = program(gl, DUST_VS, DUST_FS);
  const duU = uniforms(gl, duP, ["uViewProj", "uModel", "uPx", "uBandColor"] as const);
  const duVao = gl.createVertexArray();
  gl.bindVertexArray(duVao);
  const duBuf = own(buffer(gl, gl.ARRAY_BUFFER, dust.data, gl.DYNAMIC_DRAW));
  attrib(gl, duP, "aP", duBuf, 4, 20, 0);
  attrib(gl, duP, "aLife", duBuf, 1, 20, 16);
  gl.bindVertexArray(null);

  let W = 1, H = 1;
  return {
    gl,
    dust,
    resize(w: number, h: number, dpr: number) {
      W = Math.max(1, Math.round(w * dpr));
      H = Math.max(1, Math.round(h * dpr));
      canvas.width = W;
      canvas.height = H;
    },
    draw(f: { pose: Pose; front: number; frontW: number; mode: number; energy: number; chalk: number; rotX: number; rotY: number; camHeight: number; sparkle: number; detail: number; bump: number; band: [number, number, number] }) {
      gl.viewport(0, 0, W, H);
      const aspect = W / H;
      // cadrage : l'ardoise occupe ~62 % de la largeur quelle que soit la proportion
      const fov = (aspect >= 1.45 ? 25 : 25 * (1.45 / aspect) ** 0.9) * (Math.PI / 180);
      const eye = [0, f.camHeight, 3.35];
      const view = lookAt(eye, [0, -0.04, 0.02]);
      const vp = mul(perspective(fov, aspect, 0.1, 20), view);
      const lift = f.pose.lift * 0.055;
      const m = model(f.rotX, f.rotY, lift);
      const band = f.pose.front;

      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.useProgram(bgP);
      gl.bindVertexArray(bgVao);
      gl.uniform2f(bgU.uRes, W, H);
      gl.uniform1f(bgU.uLight, f.pose.light);
      gl.uniform1f(bgU.uBand, band * f.energy);
      gl.uniform1f(bgU.uBloom, f.pose.bloom);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(shP);
      gl.bindVertexArray(shVao);
      gl.uniformMatrix4fv(shU.uViewProj, false, vp);
      gl.uniform2f(shU.uHalf, SLAB.width / 2, SLAB.depth / 2);
      gl.uniform1f(shU.uCorner, SLAB.corner);
      gl.uniform1f(shU.uLift, f.pose.lift);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.useProgram(slP);
      gl.bindVertexArray(slVao);
      gl.uniformMatrix4fv(slU.uViewProj, false, vp);
      gl.uniformMatrix4fv(slU.uModel, false, m);
      gl.uniform3f(slU.uCam, eye[0], eye[1], eye[2]);
      gl.uniform3f(slU.uSize, SLAB.width, SLAB.height, SLAB.depth);
      gl.uniform1f(slU.uFront, f.front);
      gl.uniform1f(slU.uFrontVis, band);
      gl.uniform1f(slU.uFrontW, f.frontW);
      gl.uniform1i(slU.uMode, f.mode);
      gl.uniform1f(slU.uLight, f.pose.light);
      gl.uniform1f(slU.uGlint, f.pose.glint);
      gl.uniform1f(slU.uBloom, f.pose.bloom);
      gl.uniform1f(slU.uChalk, f.chalk);
      gl.uniform1f(slU.uEnergy, f.energy);
      gl.uniform1f(slU.uSparkle, f.sparkle);
      gl.uniform1f(slU.uDetail, f.detail);
      gl.uniform1f(slU.uBump, f.bump);
      gl.uniform3f(slU.uBandColor, ...f.band);
      gl.drawElements(gl.TRIANGLES, mesh.indices.length, gl.UNSIGNED_SHORT, 0);

      if (dust.alive > 0) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        gl.useProgram(duP);
        gl.bindVertexArray(duVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, duBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, dust.data as Float32Array<ArrayBuffer>);
        gl.uniformMatrix4fv(duU.uViewProj, false, vp);
        gl.uniformMatrix4fv(duU.uModel, false, m);
        gl.uniform1f(duU.uPx, (H * (1 / Math.tan(fov / 2))) / 2);
        gl.uniform3f(duU.uBandColor, ...f.band);
        gl.drawArrays(gl.POINTS, 0, dust.cap);
        gl.depthMask(true);
      }
      gl.bindVertexArray(null);
    },
    dispose() {
      // pas de loseContext() : le canvas peut être réutilisé (StrictMode, remontage)
      for (const p of [bgP, shP, slP, duP]) gl.deleteProgram(p);
      for (const v of [bgVao, shVao, slVao, duVao]) gl.deleteVertexArray(v);
      for (const b of owned) gl.deleteBuffer(b);
    },
  };
}

const hex = (s: string): [number, number, number] => {
  const n = parseInt(s.replace("#", ""), 16);
  // couleur saisie en sRGB → linéaire (le shader travaille en linéaire)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => (c / 255) ** 2.2) as [number, number, number];
};

function SlateScan({ params, feed, caps, tier }: SceneProps) {
  useFeed(feed);
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const result = useRef<HTMLDivElement>(null);
  const status = useRef<HTMLDivElement>(null);
  const pctEl = useRef<HTMLSpanElement>(null);
  const labelEl = useRef<HTMLSpanElement>(null);
  const detail = useRef<HTMLDivElement>(null);
  const error = useRef<HTMLPreElement>(null);
  const live = useRef({ params, caps, tier });
  live.current = { params, caps, tier };
  const wakeRef = useRef<() => void>(() => {});
  // incrémenté à la restauration d'un contexte GPU perdu : tout est recréé
  const [gen, setGen] = useState(0);

  useEffect(() => {
    const cv = canvas.current!;
    const box = host.current!;
    let r: Renderer;
    try {
      r = createRenderer(cv, Math.round(900 * live.current.caps.particles));
    } catch (e) {
      console.error("CleanPeak essuyée :", e);
      error.current!.textContent = String(e instanceof Error ? e.message : e);
      error.current!.hidden = false;
      return;
    }
    if (r.gl.isContextLost()) {
      console.warn("CleanPeak essuyée : contexte perdu à la création");
      return;
    }
    // --- état de la chorégraphie, piloté par les changements d'état réels du flux ---
    let phase = feed.phase;
    let since = 0;
    let from: Pose = REST;
    let pose: Pose = REST;
    let ran = false; // une analyse a eu lieu : au retour au repos, la craie revient en fondu
    let lastCand = totalCandidates(feed);
    let pending = 0; // grains dus, libérés progressivement (pas de bouffée à chaque événement)
    let simT = 0;
    let shown = 0;
    let labelShown = "";
    let labelAt = -1e9;
    // inclinaison suivant le pointeur (ressort critique, très faible amplitude)
    const tilt = { x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0 };

    const frame = (dtMs: number) => {
      const { params: p, caps: c } = live.current;
      const dt = Math.min(dtMs, 64) / 1000;
      since += dtMs;
      simT += dt;
      // front affiché : suit la progression réelle lissée, vitesse plafonnée
      shown = feed.phase === "idle" ? 0 : Math.min(feed.display, shown + FRONT_MAX_SPEED * dt);
      // la fin « visuelle » attend que le front ait atteint le bord
      const vphase = feed.phase === "done" && shown < 0.999 ? "scanning" : feed.phase;
      if (vphase !== phase) {
        from = pose;
        phase = vphase;
        since = 0;
        if (phase === "scanning") {
          r.dust.reset();
          lastCand = 0;
          pending = 0;
          ran = true;
        }
      }
      const reduced = !c.motion;
      if (reduced) pose = reducedPose(phase, since);
      else if (phase === "scanning") pose = scanningPose(since);
      else if (phase === "done") pose = donePose(since, from);
      else pose = resetPose(since, from);

      // poussière : proportionnelle aux candidats réellement trouvés depuis l'image précédente
      const cand = totalCandidates(feed);
      if (feed.phase !== "idle" && cand > lastCand) pending += ((cand - lastCand) / 1000) * Number(p.dust) * c.particles;
      lastCand = Math.max(lastCand, cand);
      const mode = MODES.indexOf(p.mode as (typeof MODES)[number]);
      const w = Number(p.frontWidth);
      const fpos = shown * (1 + w);
      if (!reduced && pending > 0) {
        const n = pending * (1 - Math.exp(-dt / 0.35));
        pending -= n;
        const target = fpos - w * 0.55;
        r.dust.emit(n, (rand) => {
          // tirage par rejet sur la face, au voisinage de la ligne du front (tous modes)
          for (let k = 0; k < 12; k++) {
            const x = (rand() - 0.5) * SLAB.width * 0.96;
            const z = (rand() - 0.5) * SLAB.depth * 0.94;
            if (Math.abs(frontCoord(mode, x, z) - target) < 0.015) return [x, z]; // ±1,5 % autour du front
          }
          return [(target - 0.5) * SLAB.width, (rand() - 0.5) * SLAB.depth];
        });
      }
      r.dust.step(dt, simT);

      if (!reduced) {
        const k = 90, d = 2 * Math.sqrt(k);
        tilt.vx += (k * (tilt.tx - tilt.x) - d * tilt.vx) * dt;
        tilt.vy += (k * (tilt.ty - tilt.y) - d * tilt.vy) * dt;
        tilt.x += tilt.vx * dt;
        tilt.y += tilt.vy * dt;
      }
      const energy = phase === "scanning" ? Math.min(1, feed.rate.rate / 60000) : 0;
      r.draw({
        pose,
        front: phase === "idle" ? 0 : shown,
        frontW: w,
        mode: Math.max(0, mode),
        energy,
        chalk: phase === "idle" && ran ? Math.min(1, since / 450) : 1,
        rotX: -0.05 + tilt.y * 0.035,
        rotY: tilt.x * 0.05,
        camHeight: Number(p.camHeight),
        sparkle: c.glow ? Number(p.sparkle) : 0,
        detail: c.blur ? 1 : 0,
        bump: Number(p.bump),
        band: hex(String(p.bandColor)),
      });

      // texte : statut discret pendant l'analyse, résultat séquencé après la lumière
      if (status.current && pctEl.current && labelEl.current) {
        status.current.style.opacity = String(phase === "scanning" ? Math.min(1, pose.light * 1.4) : phase === "done" ? Math.max(0, 1 - since / 220) : 0);
        // pourcentage à chaque image (affiché = front, donc honnête) ; catégorie au plus toutes les 400 ms
        pctEl.current.textContent = `${Math.floor(shown * 100)} %`;
        const want = ruleLabel(feed.last?.rule_id);
        if (want !== labelShown && simT * 1000 - labelAt >= 400) {
          labelShown = want;
          labelAt = simT * 1000;
          labelEl.current.textContent = want;
        }
      }
      if (result.current && detail.current) {
        const ms = pose.result * 290;
        const a = outQuartJs(Math.min(1, ms / 220));
        const b = outQuartJs(Math.max(0, Math.min(1, (ms - 70) / 220)));
        result.current.style.opacity = String(a);
        result.current.style.transform = reduced ? "none" : `translate3d(0, ${(1 - a) * 10}px, 0)`;
        detail.current.style.opacity = String(b);
      }
      probe = { display: feed.display, real: feed.follower.real, shown, rate: feed.rate.rate, candidates: cand, grains: r.dust.alive, bloom: pose.bloom, phase };
      // plus rien ne bouge : on libère l'horloge (aucune boucle au repos)
      const settled =
        r.dust.alive === 0 &&
        pending < 0.5 &&
        Math.abs(tilt.vx) + Math.abs(tilt.vy) < 1e-3 &&
        Math.abs(tilt.tx - tilt.x) + Math.abs(tilt.ty - tilt.y) < 1e-3 &&
        ((phase === "done" && since > DONE_SETTLE_MS && feed.follower.finished) || (phase === "idle" && since > 500));
      if (settled) sleep();
    };
    let off: (() => void) | null = null;
    const wake = () => {
      if (!off) off = ticker.add(frame);
    };
    const sleep = () => {
      off?.();
      off = null;
    };
    wakeRef.current = wake;

    const onLost = (e: Event) => {
      e.preventDefault(); // autorise la restauration
      console.warn("CleanPeak essuyée : contexte WebGL perdu, attente de restauration");
      sleep();
    };
    const onRestored = () => setGen((g) => g + 1);
    cv.addEventListener("webglcontextlost", onLost);
    cv.addEventListener("webglcontextrestored", onRestored);
    const ro = new ResizeObserver(() => {
      const rc = box.getBoundingClientRect();
      r.resize(rc.width, rc.height, Math.min(window.devicePixelRatio || 1, live.current.caps.blur ? 2 : 1));
      wake();
    });
    ro.observe(box);
    const onMove = (e: PointerEvent) => {
      const rc = box.getBoundingClientRect();
      tilt.tx = ((e.clientX - rc.left) / rc.width - 0.5) * 2;
      tilt.ty = ((e.clientY - rc.top) / rc.height - 0.5) * 2;
      wake();
    };
    const onLeave = () => {
      tilt.tx = tilt.ty = 0;
      wake();
    };
    box.addEventListener("pointermove", onMove);
    box.addEventListener("pointerleave", onLeave);
    const unsub = feed.subscribe(wake);
    wake();
    return () => {
      sleep();
      unsub();
      ro.disconnect();
      cv.removeEventListener("webglcontextlost", onLost);
      cv.removeEventListener("webglcontextrestored", onRestored);
      box.removeEventListener("pointermove", onMove);
      box.removeEventListener("pointerleave", onLeave);
      r.dispose();
    };
    // le moteur de rendu dépend seulement du niveau (taille du réservoir de grains)
  }, [feed, tier, gen]);

  // un réglage modifié dans le Lab doit se voir même au repos
  useEffect(() => wakeRef.current(), [params]);

  const s = feed.summary;
  return (
    <div ref={host} style={{ position: "absolute", inset: 0, touchAction: "none" }}>
      <canvas ref={canvas} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block" }} aria-hidden />
      <pre ref={error} hidden style={{ position: "absolute", inset: 0, margin: 0, padding: 16, color: "var(--danger)", font: "12px var(--font-mono)", whiteSpace: "pre-wrap" }} />
      <div
        ref={status}
        style={{ position: "absolute", left: 0, right: 0, top: "84%", display: "flex", justifyContent: "center", alignItems: "baseline", gap: 12, opacity: 0, pointerEvents: "none" }}
      >
        <span ref={pctEl} style={{ font: "600 16px/1 var(--font-sans)", fontVariantNumeric: "tabular-nums", color: "#eef4f6", minWidth: "4ch", textAlign: "right" }} />
        <span ref={labelEl} style={{ font: "400 14px/1 var(--font-sans)", color: "#c1d1d8" }} />
      </div>
      <div ref={result} role="status" aria-live="polite" style={{ position: "absolute", left: 0, right: 0, top: "77%", textAlign: "center", opacity: 0, pointerEvents: "none" }}>
        {s && (
          <>
            <div style={{ font: "600 42px/1.05 var(--font-display)", letterSpacing: "-.015em", color: "#f2f7fa", fontVariantNumeric: "tabular-nums" }}>{formatBytes(s.bytes)} à examiner</div>
            <div ref={detail} style={{ marginTop: 8, font: "400 14.5px/1.35 var(--font-sans)", color: "#c1d1d8", opacity: 0 }}>
              {formatNumber(s.candidates)} éléments trouvés — rien n'est supprimé sans votre accord
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export const slateScan: SceneDef = {
  id: "cleanpeak-slate-scan",
  group: "CleanMyMac (original)",
  title: "L'ardoise qu'on essuie",
  note:
    "WebGL2 procédural. Front = progression réelle lissée ; intensité de la lumière rasante = débit réel de fichiers ; grains de craie = hausse réelle du nombre de candidats ; reflet final et résultat = événement de fin du moteur. Aucune boucle au repos.",
  schema: {
    mode: { kind: "choice", label: "Forme du front", options: [...MODES] },
    frontWidth: { kind: "number", label: "Largeur du front", min: 0.04, max: 0.4, step: 0.01 },
    dust: { kind: "number", label: "Grains / 1 000 candidats", min: 0, max: 80, step: 1 },
    bump: { kind: "number", label: "Relief de la pierre", min: 0, max: 0.02, step: 0.0005 },
    sparkle: { kind: "number", label: "Éclats de mica", min: 0, max: 1, step: 0.05 },
    camHeight: { kind: "number", label: "Hauteur de caméra", min: 0.8, max: 3.2, step: 0.05 },
    bandColor: { kind: "choice", label: "Teinte du front", options: ["#8ef0e0", "#a8c8ff", "#f3e6c8"] },
  },
  defaults: { mode: "balayage", frontWidth: 0.2, dust: 45, bump: 0.006, sparkle: 0.5, camHeight: 2.05, bandColor: "#8ef0e0" },
  Component: SlateScan,
};
