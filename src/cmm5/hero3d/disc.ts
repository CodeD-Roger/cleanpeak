// Disque de Nettoyage en vraie 3D (WebGL 2, sans bibliothèque). Lancer de rayons sur des formes
// analytiques : disque de verre épais au bord arrondi, pastille blanche en relief percée d'un trou rond
// et d'une fente. Le verre réfracte réellement : le rayon entre, traverse l'épaisseur, ressort, et
// prend la teinte verte selon la distance parcourue ; les reflets viennent d'un studio fixe, donc ils
// glissent sur l'objet quand il bascule. C'est ce qui manquait à l'image plate inclinée en CSS.

const VERT = `#version 300 es
in vec2 p;
out vec2 uv;
void main() { uv = p; gl_Position = vec4(p, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 o;
uniform vec2 uRes;
uniform mat3 uRot;   // objet -> caméra
uniform float uScale;

const float R = 1.0;      // rayon du disque
const float H = 0.085;    // demi-épaisseur
const float RR = 0.075;   // arrondi du bord
const vec3 BTN = vec3(0.0, 0.015, 0.0);
const float BR = 0.455;   // rayon de la pastille
const float BH = 0.07;    // demi-hauteur de la pastille
const float BZ = H + 0.055;

float roundCyl(vec3 p, float r, float h, float rr) {
  vec2 d = vec2(length(p.xy) - r + rr, abs(p.z) - h + rr);
  return min(max(d.x, d.y), 0.0) + length(max(d, 0.0)) - rr;
}
float discSdf(vec3 p) {
  // Face avant bombée surtout près du bord : c'est là que naissent les reflets en arc.
  float r = length(p.xy);
  p.z -= 0.075 * (1.0 - smoothstep(0.45, 1.0, r)) - 0.02;
  return roundCyl(p, R, H, RR) * 0.85;
}
float buttonSdf(vec3 p) {
  vec3 q = p - vec3(BTN.xy, BZ);
  float b = roundCyl(q, BR, BH, 0.06);
  // Trou rond en haut, fente en bas : ils traversent la pastille et laissent voir le verre.
  float hole = length(q.xy - vec2(0.0, 0.215)) - 0.088;
  vec2 s = q.xy - vec2(0.0, -0.235);
  s.x = max(abs(s.x) - 0.055, 0.0);
  float slot = length(s) - 0.046;
  float cut = min(hole, slot);
  // Bord des creux légèrement arrondi.
  return max(b, -cut);
}
vec2 map(vec3 p) {
  float d = discSdf(p);
  float b = buttonSdf(p);
  return b < d ? vec2(b, 1.0) : vec2(d, 0.0);
}
vec3 normalAt(vec3 p) {
  const vec2 e = vec2(0.0012, 0.0);
  return normalize(vec3(
    map(p + e.xyy).x - map(p - e.xyy).x,
    map(p + e.yxy).x - map(p - e.yxy).x,
    map(p + e.yyx).x - map(p - e.yyx).x));
}
vec3 discNormal(vec3 p) {
  const vec2 e = vec2(0.0012, 0.0);
  return normalize(vec3(
    discSdf(p + e.xyy) - discSdf(p - e.xyy),
    discSdf(p + e.yxy) - discSdf(p - e.yxy),
    discSdf(p + e.yyx) - discSdf(p - e.yyx)));
}

// Environnement, en repère caméra (fixe) : derrière l'objet (z < 0), le fond vert de la fenêtre, plus
// clair en haut ; devant (z > 0), un studio : grande boîte à lumière en haut, bande à droite, et un
// trait vert vif à l'horizon côté gauche (le reflet qui traverse le disque dans la démonstration).
vec3 env(vec3 d) {
  vec3 col;
  if (d.z < 0.0) {
    float y = clamp(d.y * 1.4, -1.0, 1.0);
    col = mix(vec3(0.004, 0.05, 0.006), vec3(0.06, 0.30, 0.07), smoothstep(-0.55, 0.65, y));
  } else {
    col = mix(vec3(0.01, 0.08, 0.015), vec3(0.05, 0.22, 0.06), smoothstep(-0.3, 0.8, d.y));
    col += vec3(1.05, 1.15, 1.08) * smoothstep(0.38, 0.75, d.y) * smoothstep(0.95, 0.2, abs(d.x + 0.15));
    col += vec3(0.55, 0.7, 0.6) * smoothstep(0.55, 0.85, d.x) * smoothstep(0.7, 0.1, abs(d.y - 0.1));
  }
  col += vec3(0.25, 1.0, 0.18) * 1.4 * exp(-abs(d.y + 0.02) * 26.0) * smoothstep(0.15, -0.6, d.x);
  return col;
}

vec3 shadeButton(vec3 p, vec3 n, vec3 v) {
  vec3 nc = uRot * n;
  vec3 L = normalize(vec3(-0.45, 0.75, 0.6));
  float wrap = clamp((dot(nc, L) + 0.35) / 1.35, 0.0, 1.0);
  // Occlusion : quelques pas le long de la normale (creux des trous, pied de la pastille).
  float ao = 0.0;
  for (int i = 1; i <= 4; i++) {
    float h = 0.025 * float(i);
    ao += (h - map(p + n * h).x) / h;
  }
  ao = clamp(1.0 - 0.3 * ao, 0.35, 1.0);
  vec3 base = vec3(0.36, 0.56, 0.44);
  vec3 sky = mix(vec3(0.25, 0.55, 0.30), vec3(1.0), nc.y * 0.5 + 0.5);
  vec3 col = base * (0.75 * wrap + 0.6 * sky) * ao;
  vec3 hlf = normalize(L + uRot * v);
  col += vec3(0.25) * pow(max(dot(nc, hlf), 0.0), 24.0) * ao;
  return col;
}

vec3 shadeGlass(vec3 p, vec3 n, vec3 rd) {
  vec3 nc = uRot * n;
  vec3 rdc = uRot * rd;
  float ndv = clamp(dot(n, -rd), 0.0, 1.0);
  float F = 0.06 + 0.94 * pow(1.0 - ndv, 4.0);
  vec3 refl = env(reflect(rdc, nc));
  // Réfraction : on suit le rayon dans l'épaisseur jusqu'à sa sortie.
  vec3 t = refract(rd, n, 1.0 / 1.45);
  vec3 q = p - n * 0.004;
  float travel = 0.0;
  for (int i = 0; i < 28; i++) {
    float d = -discSdf(q);
    if (d < 0.0015) break;
    q += t * max(d, 0.004);
    travel += max(d, 0.004);
  }
  vec3 n2 = -discNormal(q);
  vec3 t2 = refract(t, n2, 1.45);
  if (dot(t2, t2) < 0.01) t2 = reflect(t, n2);  // réflexion totale interne
  vec3 absorb = exp(-travel * vec3(4.0, 0.9, 3.6));
  // Verre teinté dans la masse : vert saturé même devant un fond sombre.
  vec3 body = vec3(0.03, 0.42, 0.05);
  vec3 trans = env(uRot * t2) * absorb * 0.9 + body * (0.55 + 0.45 * (1.0 - absorb.g));
  // Intérieur : moitié basse vert profond, moitié haute plus claire (relevé sur la démonstration),
  // frontière décalée par la réfraction, donc elle se déforme quand le disque bascule.
  float y = q.y + 0.35 * t2.y;
  trans *= mix(0.17, 1.15, smoothstep(-0.08, 0.16, y));
  // Trait vert vif sur la frontière, côté gauche.
  trans += vec3(0.25, 1.0, 0.15) * 0.9 * exp(-abs(y - 0.03) * 22.0) * smoothstep(0.1, -0.85, q.x);
  vec3 col = trans + refl * F;
  // Liseré lumineux de la tranche.
  col += vec3(0.35, 0.95, 0.3) * pow(1.0 - ndv, 3.0) * 0.55;
  // Filet blanc sur la tranche tournée vers le bas (lumière rasante du studio), visible quand le
  // disque bascule vers nous : c'est lui qui donne l'épaisseur dans la démonstration.
  float edge = smoothstep(0.55, 0.95, length(p.xy)) * smoothstep(0.2, 0.9, -nc.y) * pow(1.0 - abs(nc.z), 1.5);
  col += vec3(0.85, 1.0, 0.9) * edge * 1.3;
  return col;
}

void main() {
  float aspect = uRes.x / uRes.y;
  vec2 s = uv * vec2(aspect, 1.0);
  // Caméra : perspective légère, cadrée pour que l'image fixe et le rendu se superposent.
  vec3 roC = vec3(0.0, 0.0, 6.0);
  vec3 rdC = normalize(vec3(s * 0.2105 / uScale, -1.0));
  mat3 inv = transpose(uRot);
  vec3 ro = inv * roC;
  vec3 rd = inv * rdC;
  // Sphère englobante : la plupart des pixels s'arrêtent ici.
  float bb = dot(ro, rd);
  float disc = bb * bb - dot(ro, ro) + 1.25 * 1.25;
  if (disc < 0.0) { o = vec4(0.0); return; }
  float t = -bb - sqrt(disc);
  float tEnd = -bb + sqrt(disc);
  float px = 2.6 / uRes.y * 0.2105 * 6.0 / uScale;  // empreinte d'un pixel à la distance de l'objet
  float dmin = 1e9; float tmin = t;
  vec2 hit = vec2(-1.0);
  for (int i = 0; i < 96; i++) {
    vec3 p = ro + rd * t;
    vec2 m = map(p);
    if (m.x < dmin) { dmin = m.x; tmin = t; }
    if (m.x < 0.0008) { hit = vec2(t, m.y); break; }
    t += m.x * 0.9;
    if (t > tEnd) break;
  }
  float alpha = 1.0;
  if (hit.x < 0.0) {
    // Bord : couverture partielle d'après la distance minimale, pour un contour lisse.
    alpha = 1.0 - smoothstep(0.0, px, dmin);
    if (alpha <= 0.0) { o = vec4(0.0); return; }
    hit = vec2(tmin, map(ro + rd * tmin).y);
  }
  vec3 p = ro + rd * hit.x;
  vec3 n = normalAt(p);
  vec3 col = hit.y > 0.5 ? shadeButton(p, n, -rd) : shadeGlass(p, n, rd);
  // Tons : compression douce puis sRGB.
  col = col / (1.0 + col * 0.55);
  col = pow(max(col, 0.0), vec3(1.0 / 2.2));
  o = vec4(col * alpha, alpha);
}`;

export interface DiscRenderer {
  /** Dessine une image : inclinaison (radians) et échelle. */
  draw: (x: number, y: number, scale: number, rot: Float32Array) => void;
  resize: (w: number, h: number) => void;
  dispose: () => void;
}

/** `null` : WebGL 2 absent ou shaders refusés ; l'appelant garde l'image fixe. */
export function createDisc(canvas: HTMLCanvasElement, onLost: () => void): DiscRenderer | null {
  const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: "high-performance" });
  if (!gl) return null;
  const sh = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      console.error("disque 3D : shader refusé", gl.getShaderInfoLog(s));
      return null;
    }
    return s;
  };
  const vs = sh(gl.VERTEX_SHADER, VERT);
  const fs = sh(gl.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) return null;
  const prog = gl.createProgram()!;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    console.error("disque 3D : programme refusé", gl.getProgramInfoLog(prog));
    return null;
  }
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "p");
  const uRes = gl.getUniformLocation(prog, "uRes");
  const uRot = gl.getUniformLocation(prog, "uRot");
  const uScale = gl.getUniformLocation(prog, "uScale");
  const lost = (e: Event) => {
    e.preventDefault();
    onLost();
  };
  canvas.addEventListener("webglcontextlost", lost);
  return {
    resize: (w, h) => {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    },
    draw: (_x, _y, scale, rot) => {
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniformMatrix3fv(uRot, false, rot);
      gl.uniform1f(uScale, scale);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose: () => {
      canvas.removeEventListener("webglcontextlost", lost);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.deleteBuffer(buf);
    },
  };
}
