// Aide WebGL2 minimale (aucune dépendance) : compilation avec erreurs lisibles, matrices.

export function program(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const sh = (type: number, src: string) => {
    const s = gl.createShader(type);
    if (!s) throw new Error("WebGL : création de shader impossible");
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(s);
      gl.deleteShader(s);
      throw new Error(`WebGL : compilation du shader ${type === gl.VERTEX_SHADER ? "de sommets" : "de fragments"} : ${log}`);
    }
    return s;
  };
  const p = gl.createProgram();
  if (!p) throw new Error("WebGL : création de programme impossible");
  const v = sh(gl.VERTEX_SHADER, vs);
  const f = sh(gl.FRAGMENT_SHADER, fs);
  gl.attachShader(p, v);
  gl.attachShader(p, f);
  gl.linkProgram(p);
  gl.deleteShader(v);
  gl.deleteShader(f);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`WebGL : édition de liens : ${gl.getProgramInfoLog(p)}`);
  return p;
}

/** Emplacements des uniformes d'un programme, résolus une fois. */
export function uniforms<K extends string>(gl: WebGL2RenderingContext, p: WebGLProgram, names: readonly K[]): Record<K, WebGLUniformLocation | null> {
  const out = {} as Record<K, WebGLUniformLocation | null>;
  for (const n of names) out[n] = gl.getUniformLocation(p, n);
  return out;
}

export function buffer(gl: WebGL2RenderingContext, target: number, data: ArrayBufferView, usage: number = gl.STATIC_DRAW): WebGLBuffer {
  const b = gl.createBuffer();
  if (!b) throw new Error("WebGL : création de tampon impossible");
  gl.bindBuffer(target, b);
  gl.bufferData(target, data as ArrayBufferView<ArrayBuffer>, usage);
  return b;
}

export function attrib(gl: WebGL2RenderingContext, p: WebGLProgram, name: string, buf: WebGLBuffer, size: number, stride = 0, offset = 0) {
  const loc = gl.getAttribLocation(p, name);
  if (loc < 0) return; // attribut optimisé par le compilateur : rien à lier
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offset);
}

// ---------- matrices 4×4, colonne majeure (convention GL) ----------
export type Mat4 = Float32Array;

export function mul(a: Mat4, b: Mat4): Mat4 {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
  return o;
}

export function perspective(fovY: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan(fovY / 2);
  const nf = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
}

export function lookAt(eye: number[], target: number[], up = [0, 1, 0]): Mat4 {
  const sub = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const norm = (v: number[]) => {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const z = norm(sub(eye, target));
  const x = norm(cross(up, z));
  const y = cross(z, x);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
}

/** Rotation X puis Y, puis translation verticale : la pose de l'ardoise. */
export function model(rotX: number, rotY: number, liftY: number): Mat4 {
  const cx = Math.cos(rotX), sx = Math.sin(rotX), cy = Math.cos(rotY), sy = Math.sin(rotY);
  // R = Ry · Rx
  return new Float32Array([cy, 0, -sy, 0, sy * sx, cx, cy * sx, 0, sy * cx, -sx, cy * cx, 0, 0, liftY, 0, 1]);
}
