// Scène 3D d'un module (pages fournies par CodeD-Roger, une par module), WebGL 2 brut.
// Aucun rendu en continu : `draw` n'est appelé que lorsque la phase bouge.
//
// Différences avec les pages d'origine :
// - canevas élargi (ASPECT) : l'ombre portée n'est plus coupée net par les bords du carré ;
//   la projection horizontale de chaque shader est corrigée en conséquence (enveloppe de `main`) ;
// - résolution interne = taille affichée × densité d'écran (et non 880 px fixes) ;
// - contexte perdu signalé, ressources libérées au démontage.

type Params = Record<string, number | number[]>;
export type GeometryEntry = [Params, string, string, string];

/** Largeur / hauteur du canevas de scène (les pages d'origine étaient carrées). */
export const ASPECT = 1.5;

export interface SceneSource {
  vertex: string;
  fragment: string;
  geometry: () => Promise<GeometryEntry[]>;
  /** Mélange alpha prémultiplié (toutes les scènes sauf Pièces jointes, opaque hors ombre). */
  blend: boolean;
}

export interface Display {
  /** Phase de la chorégraphie : 0→1 analyse, 1→2 action (si le module en a une). */
  draw(phase: number): void;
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

/**
 * Enveloppe le `main` du shader de sommets : la scène carrée d'origine est recadrée dans un canevas
 * ASPECT fois plus large, sans toucher à sa géométrie ni à sa chorégraphie. Fonction pure (testée).
 */
export function widenVertex(src: string, aspect = ASPECT): string {
  const re = /void\s+main\s*\(\s*\)\s*\{/;
  if (!re.test(src)) throw new Error("Shader de sommets sans main()");
  return (
    src.replace(re, "void cpScene(){") +
    `\nvoid main(){cpScene();gl_Position.x/=${aspect.toFixed(4)};}\n`
  );
}

export async function createDisplay(
  canvas: HTMLCanvasElement,
  source: SceneSource,
  opts: { scale: number; onLost?: () => void },
): Promise<Display> {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: source.blend,
    antialias: true,
    powerPreference: "low-power",
  });
  if (!gl) throw new Error("WebGL 2 indisponible");
  try {
    return await build(gl, canvas, source, opts);
  } catch (e) {
    // Initialisation interrompue : le contexte emporte toutes les allocations partielles.
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    throw e;
  }
}

async function build(
  gl: WebGL2RenderingContext,
  canvas: HTMLCanvasElement,
  source: SceneSource,
  opts: { scale: number; onLost?: () => void },
): Promise<Display> {
  const geometry = await source.geometry();
  if (gl.isContextLost()) throw new Error("Contexte WebGL perdu pendant le chargement");

  const program = gl.createProgram();
  const shaders: WebGLShader[] = [];
  for (const [type, src] of [
    [gl.VERTEX_SHADER, widenVertex(source.vertex)],
    [gl.FRAGMENT_SHADER, source.fragment],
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
  if (source.blend) {
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  let lost = false;
  const onLost = (e: Event) => {
    e.preventDefault();
    lost = true;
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
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform1f(loc("phase"), phase);
      // Détection de menaces : verdict neutre (0). Aucun résultat simulé n'est affiché.
      gl.uniform1f(loc("verdict"), 0);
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
    },
    dispose() {
      canvas.removeEventListener("webglcontextlost", onLost);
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
