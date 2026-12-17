// Dalle du portable pendant Smart Scan : les quinze applications en volume (maillages V4),
// WebGL 2 brut. Aucun rendu en continu : `draw` n'est appelé que lorsque la progression bouge.
// Les maillages (~1,8 Mo) sont chargés à la demande, au premier lancement d'une analyse.

import vertexSrc from "./gl/relief.vert?raw";
import fragmentSrc from "./gl/matiere.frag?raw";

type Params = Record<string, number | number[]>;
type GeometryEntry = [Params, string, string, string];

export interface Display {
  /** `phase` 0..1 de la chorégraphie V4 (0,225 = repos, 0,89 = vague terminée, 1 = posé). */
  draw(phase: number): void;
  /** Adapte la résolution interne à la taille affichée (densité d'écran comprise). */
  resize(): void;
  readonly lost: boolean;
  dispose(): void;
}

function decode<T extends Float32Array | Uint32Array>(b64: string, C: new (b: ArrayBuffer) => T): T {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new C(bytes.buffer);
}

export async function createDisplay(
  canvas: HTMLCanvasElement,
  opts: { scale: number; onLost?: () => void },
): Promise<Display> {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: true, powerPreference: "low-power" });
  if (!gl) throw new Error("WebGL 2 indisponible");
  try {
    return await build(gl, canvas, opts);
  } catch (e) {
    // Initialisation interrompue : le contexte emporte toutes les allocations partielles.
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    throw e;
  }
}

async function build(
  gl: WebGL2RenderingContext,
  canvas: HTMLCanvasElement,
  opts: { scale: number; onLost?: () => void },
): Promise<Display> {
  const geometry = (await import("./gl/geometry.json")).default as unknown as GeometryEntry[];

  const program = gl.createProgram();
  const shaders: WebGLShader[] = [];
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vertexSrc],
    [gl.FRAGMENT_SHADER, fragmentSrc],
  ] as const) {
    const sh = gl.createShader(type);
    if (!sh) throw new Error("Shader non créé");
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) ?? "Shader invalide");
    gl.attachShader(program, sh);
    shaders.push(sh);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? "Programme invalide");
  gl.useProgram(program);

  const locs = new Map<string, WebGLUniformLocation | null>();
  const loc = (k: string) => {
    if (!locs.has(k)) locs.set(k, gl.getUniformLocation(program, k));
    return locs.get(k)!;
  };
  const buffers: WebGLBuffer[] = [];
  const items = geometry.map(([params, a, b, i]) => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    [a, b].forEach((h, j) => {
      const buf = gl.createBuffer();
      buffers.push(buf);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, decode(h, Float32Array), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(j);
      gl.vertexAttribPointer(j, 3, gl.FLOAT, false, 0, 0);
    });
    const ids = decode(i, Uint32Array);
    const ibuf = gl.createBuffer();
    buffers.push(ibuf);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ids, gl.STATIC_DRAW);
    return { params: Object.entries(params), vao, count: ids.length };
  });
  gl.bindVertexArray(null);
  gl.enable(gl.DEPTH_TEST);

  let lost = false;
  const onLost = (e: Event) => {
    e.preventDefault();
    lost = true;
    canvas.classList.remove("ready");
    opts.onLost?.();
  };
  canvas.addEventListener("webglcontextlost", onLost);

  const resize = () => {
    const r = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width * opts.scale));
    const h = Math.max(1, Math.round(r.height * opts.scale));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  };
  resize();

  return {
    get lost() {
      return lost;
    },
    resize,
    draw(phase) {
      if (lost || gl.isContextLost()) return;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0.03, 0.07, 0.14, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform1f(loc("phase"), phase);
      for (const { params, vao, count } of items) {
        for (const [k, v] of params) {
          if (Array.isArray(v)) {
            if (v.length === 3) gl.uniform3fv(loc(k), v);
            else if (v.length === 4) gl.uniform4fv(loc(k), v);
          } else gl.uniform1f(loc(k), v);
        }
        gl.bindVertexArray(vao);
        gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
      }
      canvas.classList.add("ready");
    },
    dispose() {
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.classList.remove("ready");
      if (!gl.isContextLost()) {
        for (const it of items) gl.deleteVertexArray(it.vao);
        for (const b of buffers) gl.deleteBuffer(b);
        for (const s of shaders) gl.deleteShader(s);
        gl.deleteProgram(program);
      }
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
