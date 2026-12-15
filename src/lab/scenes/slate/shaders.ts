// Shaders GLSL ES 3.00 de « l'ardoise qu'on essuie ». Tout est procédural : aucune texture,
// aucune ressource externe. Sortie en alpha prémultiplié, tonalité ACES, tramage anti-bandes.

const COMMON = /* glsl */ `
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hash12(i), hash12(i + vec2(1,0)), u.x), mix(hash12(i + vec2(0,1)), hash12(i + vec2(1,1)), u.x), u.y);
}
float fbm(vec2 p, int oct){
  float a = .5, s = 0.;
  mat2 r = mat2(.8, -.6, .6, .8);
  for (int i = 0; i < 6; i++){ if (i >= oct) break; s += a * vnoise(p); p = r * p * 2.03 + 17.1; a *= .5; }
  return s;
}
vec3 aces(vec3 x){ return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
vec3 toSrgb(vec3 c){ return pow(c, vec3(1. / 2.2)); }
// tramage triangulaire ±1/255 : supprime les bandes des dégradés sombres
vec3 dither(vec2 fc){ float n = hash12(fc) + hash12(fc + 71.3) - 1.; return vec3(n / 255.); }
`;

export const BG_VS = /* glsl */ `#version 300 es
in vec2 aPos; out vec2 vUv;
void main(){ vUv = aPos * .5 + .5; gl_Position = vec4(aPos, 0., 1.); }`;

export const BG_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform vec2 uRes; uniform float uLight; uniform float uBand; uniform float uBloom;
${COMMON}
void main(){
  vec2 p = (vUv - vec2(.38, .6)) * vec2(uRes.x / uRes.y, 1.);
  float r = length(p);
  // fond ardoise nuit : bleu-noir, halo froid sous la pierre qui suit la lumière de travail
  vec3 c = mix(vec3(.018, .021, .028), vec3(.006, .007, .010), smoothstep(.1, 1.1, r));
  c += vec3(.022, .045, .05) * exp(-r * r * 4.) * (.25 + .75 * uLight) * (1. + uBand);
  c *= 1. + uBloom * .35;   // le surcroît final porte sur la pierre, à peine sur le fond
  o = vec4(toSrgb(aces(c * 1.6)) + dither(gl_FragCoord.xy), 1.);
}`;

export const SHADOW_VS = /* glsl */ `#version 300 es
in vec2 aPos; uniform mat4 uViewProj; uniform vec2 uHalf; out vec2 vP;
void main(){ vP = aPos * uHalf * 1.7; gl_Position = uViewProj * vec4(vP.x, 0., vP.y, 1.); }`;

export const SHADOW_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vP; out vec4 o;
uniform vec2 uHalf; uniform float uCorner; uniform float uLift;
float sdRound(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
void main(){
  float d = sdRound(vP - vec2(0., .02 + uLift * .05), uHalf, uCorner);
  // ombre de contact : serrée au repos, plus large et plus légère quand l'ardoise se soulève
  float soft = .025 + uLift * .09;
  float a = (1. - smoothstep(-soft, soft * 2.2, d)) * mix(.62, .42, uLift);
  o = vec4(0., 0., 0., a);
}`;

export const SLAB_VS = /* glsl */ `#version 300 es
in vec3 aPos; in vec3 aNor;
uniform mat4 uViewProj; uniform mat4 uModel;
out vec3 vObj; out vec3 vObjN; out vec3 vWorld; out vec3 vN;
void main(){
  vObj = aPos; vObjN = aNor;
  vec4 w = uModel * vec4(aPos, 1.);
  vWorld = w.xyz;
  vN = mat3(uModel) * aNor;
  gl_Position = uViewProj * w;
}`;

export const SLAB_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vObj; in vec3 vObjN; in vec3 vWorld; in vec3 vN;
out vec4 o;
uniform vec3 uCam; uniform vec3 uSize;       // largeur, hauteur, profondeur
uniform float uFront, uFrontVis, uFrontW; uniform int uMode;
uniform float uLight, uGlint, uBloom, uChalk, uEnergy;
uniform float uSparkle, uDetail, uBump;
uniform vec3 uBandColor;
${COMMON}

float frontCoord(vec2 p){
  vec2 q = p / uSize.xz + .5;               // 0..1 sur la face
  if (uMode == 1) return length((q - .5) * vec2(1., uSize.z / uSize.x)) * 1.38;   // onde depuis le centre
  if (uMode == 2) return q.x * .72 + (1. - q.y) * .28;                              // diagonale
  return q.x;                                                                        // balayage
}

float D_GGX(float NoH, float a){ float a2 = a * a; float d = NoH * NoH * (a2 - 1.) + 1.; return a2 / (3.14159 * d * d); }
float V_SmithFast(float NoV, float NoL, float a){ float k = a * .5; return .25 / ((NoV * (1. - k) + k) * (NoL * (1. - k) + k)); }

vec3 shade(vec3 N, vec3 V, vec3 L, vec3 lc, vec3 alb, float rough, float f0){
  vec3 H = normalize(L + V);
  float NoL = max(dot(N, L), 0.), NoV = max(dot(N, V), 1e-3), NoH = max(dot(N, H), 0.), VoH = max(dot(V, H), 0.);
  float a = rough * rough;
  float F = f0 + (1. - f0) * pow(1. - VoH, 5.);
  float spec = D_GGX(NoH, a) * V_SmithFast(NoV, NoL, a) * F;
  return lc * NoL * (alb * (1. - F) / 3.14159 + spec);
}

void main(){
  vec3 N = normalize(vN);
  vec3 V = normalize(uCam - vWorld);
  vec2 p = vObj.xz;
  float edge = 1. - smoothstep(.2, .995, vObjN.y);   // 0 dessus, 1 chant

  // --- pierre : schiste feuilleté ---
  int oct = uDetail > .5 ? 5 : 3;
  float n1 = fbm(p * 2.6, oct);
  float clv = fbm(vec2(p.x * 1.1 + n1 * .7, p.y * 15.), 3);   // feuillets parallèles à x
  float grain = vnoise(p * 220.);
  // Anticrénelage : chaque composante du relief s'efface quand sa fréquence approche celle des
  // pixels (empreinte fwidth), sinon les dérivées par blocs 2×2 donnent un damier.
  vec2 fp = fwidth(p);
  float aaClv = 1. - smoothstep(.04, .12, fp.y * 15.);
  float aaGrain = 1. - smoothstep(.04, .12, max(fp.x, fp.y) * 220.);
  float big = fbm(p * .9 + 7.3, 3);   // variations à grande échelle (≈ ±8 %)
  // feuillets à basse fréquence (lisibles à toute distance, sans crénelage) : signature du schiste
  float lam = fbm(vec2(p.x * .7 + n1 * 1.2, p.y * 5.5 + n1 * .8), 4);
  vec3 stone = vec3(.032, .038, .047) * (.78 + .44 * big) * (.84 + .32 * smoothstep(.25, .8, lam)) * (.94 + .12 * n1) * (.96 + .08 * mix(.5, clv, aaClv));
  // chant : strates horizontales, plus claires et plus mates
  // strates du chant : épaisseurs irrégulières (±20 %), contraste faible
  float along = vObj.x * 1.7 + vObj.z * 2.3;
  float strata = .5 + .5 * sin(vObj.y * 230. * (1. + .2 * (fbm(vec2(along * .8, 3.), 2) - .5)) + fbm(vec2(along * 2., vObj.y * 20.), 3) * 6.);
  stone = mix(stone, vec3(.058, .058, .062) * (.8 + .4 * strata) * (.9 + .2 * big), edge);

  // --- front d'analyse ---
  float u = frontCoord(p) + (vnoise(p * vec2(1.6, 3.4) + 4.) - .5) * .009;   // frontière ondulée ±0,45 %, sans dents
  float w = uFrontW;
  float fpos = uFront * (1. + w);
  float clean = 1. - smoothstep(fpos - w, fpos, u);
  float bandD = u - (fpos - w * .55);
  float band = exp(-bandD * bandD / (.025 * .025)) * uFrontVis;      // pénombre ≈ 2,5 %
  float core = exp(-bandD * bandD / (.0028 * .0028)) * uFrontVis;    // noyau ≈ 0,5 %
  // traîne humide (≈ 7 % derrière le front) qui sèche vers le satiné
  float behind = max(fpos - w * .55 - u, 0.);
  float wet = clean * exp(-behind / .07) * uFrontVis;

  // --- voile de craie (la poussière à retirer) ---
  // nuages de craie + traînées d'effacements anciens (balayages courbes), grain fin
  float smudge = smoothstep(.4, .82, fbm(p * 1.35 + 3.1, oct));
  vec2 sw = vec2(p.x + .35 * sin(p.y * 2.3 + 1.), p.y + .25 * sin(p.x * 1.7));
  float streak = smoothstep(.45, .85, fbm(vec2(sw.x * 1.4, sw.y * 11.), 4));
  vec2 q1 = mat2(.96, -.28, .28, .96) * p, q2 = mat2(.94, .34, -.34, .94) * p;   // ≈ 16° et 20°
  streak = max(streak, .25 * smoothstep(.5, .85, fbm(vec2(q1.x * 1.8, q1.y * 13.) + 9., 3)));
  streak = max(streak, .2 * smoothstep(.5, .85, fbm(vec2(q2.x * 2.1, q2.y * 10.) + 21., 3)));
  float fine = fbm(p * 34., 3);
  float chalk = clamp(smudge * .75 + streak * .55 + fine * .25 - .3, 0., 1.) * (1. - clean) * uChalk * (1. - edge * .8);

  vec3 alb = mix(stone, vec3(.3, .31, .32) * (.7 + .6 * fine), chalk * .7);
  // satiné IRRÉGULIER : c'est ce qui sépare la pierre du métal (brillance uniforme = alu)
  float rough = mix(.46 + .16 * (big - .5) + .1 * (n1 - .5), .93, chalk);
  rough = mix(rough, .21, wet);
  rough = mix(rough, .78, edge);   // chant clivé, mat
  float f0 = .04;

  // --- relief (gradient de surface, dérivées écran : aucune évaluation de bruit en plus) ---
  // (hors de tout branchement : les dérivées doivent être évaluées par tous les pixels)
  float h = n1 * .35 + clv * .25 * aaClv + grain * .05 * uDetail * aaGrain;
  vec3 dpdx = dFdx(vWorld), dpdy = dFdy(vWorld);
  float dhdx = dFdx(h), dhdy = dFdy(h);
  vec3 r1 = cross(dpdy, N), r2 = cross(N, dpdx);
  float det = dot(dpdx, r1);
  vec3 grad = sign(det) * (dhdx * r1 + dhdy * r2) / max(abs(det), 1e-9);
  float bump = uBump * (1. + 2. * band) * (1. - chalk * .6) * (1. - edge * .6);
  N = normalize(N - bump * grad);

  // --- éclairage ---
  vec3 col = vec3(0.);
  vec3 Lk = normalize(vec3(-.42, .86, .32));
  col += shade(N, V, Lk, vec3(1., .97, .93) * mix(1.25, 2.4, uLight), alb, rough, f0);
  vec3 Lr = normalize(vec3(.65, .35, -.68));
  col += shade(N, V, Lr, vec3(.35, .55, .6) * (.4 + .6 * uLight), alb, rough, f0);
  // lumière rasante portée par le front : révèle le relief là où l'on essuie
  vec2 dirU = uMode == 1 ? normalize(p + 1e-4) : (uMode == 2 ? normalize(vec2(.72, -.28)) : vec2(1., 0.));
  vec3 Lb = normalize(vec3(-dirU.x, .3, -dirU.y));
  vec3 bandC = mix(uBandColor, vec3(dot(uBandColor, vec3(.33))), .2);
  col += shade(N, V, Lb, bandC * band * (1.4 + 1.2 * uEnergy), alb, max(rough, .25), f0);
  col += mix(bandC, vec3(1.), .5) * core * (.12 + .12 * uEnergy) * (1. - edge);

  // ambiance hémisphérique + reflet d'environnement (Fresnel)
  col += alb * mix(vec3(.015, .017, .022), vec3(.08, .09, .105), N.y * .5 + .5) * (.6 + .4 * uLight);
  vec3 R = reflect(-V, N);
  float fr = f0 + (1. - f0) * pow(1. - max(dot(N, V), 0.), 5.);
  // studio : fond presque noir + une boîte à lumière rectangulaire au-dessus et en arrière.
  // Sur la pierre propre et satinée, son reflet dessine un grand dégradé doux (la « photo
  // produit ») au lieu de délaver toute la surface ; la rugosité élargit ses bords.
  vec3 env = vec3(.006, .007, .01) + vec3(.02, .024, .03) * smoothstep(-.2, .9, R.y);
  vec2 sb = vec2(R.x / max(R.y, .05), -R.z / max(R.y, .05));         // projection sur le plafond
  sb = mat2(.97, .26, -.26, .97) * (sb - vec2(-.35, 2.05));         // boîte tournée de 15°
  float soft = .18 + rough * 1.1;
  float box = (1. - smoothstep(1.05, 1.05 + soft, abs(sb.x))) * (1. - smoothstep(.42, .42 + soft, abs(sb.y)));
  env += vec3(.5, .56, .62) * box * step(0., R.y);
  col += env * mix(fr, 1., .12) * (1. - rough) * (1. - rough) * (.45 + .55 * uLight) * (1. - edge * .3);

  // éclats de mica : rares, seulement sur la pierre propre
  if (uSparkle > 0.){
    vec2 cell = floor(p * 110.);
    float hs = hash12(cell);
    vec3 H = normalize(Lk + V);
    float s = step(.972, hs) * pow(max(dot(N, H), 0.), 320.) * clean * aaGrain;
    col += vec3(1., .96, .9) * s * 2.2 * uSparkle;
  }

  // reflet final : une bande large traverse la pierre propre, accrochée par l'arête
  float g = (p.x / uSize.x + .5) * .62 + (.5 - p.y / uSize.z) * .38;
  float gl = exp(-pow((g - uGlint) / .12, 2.)) * clean;
  col += vec3(.9, .95, 1.) * gl * (.1 * (1. - rough) + .28 * edge * (1. - edge) * 4.);

  col *= 1. + uBloom;
  o = vec4(toSrgb(aces(col * 1.15)) + dither(gl_FragCoord.xy), 1.);
}`;

export const DUST_VS = /* glsl */ `#version 300 es
in vec4 aP; in float aLife;
uniform mat4 uViewProj; uniform mat4 uModel; uniform float uPx;
out float vLife; out float vSeed;
void main(){
  vLife = aLife; vSeed = fract(aP.w * 977.);
  vec4 c = uViewProj * uModel * vec4(aP.xyz, 1.);
  gl_Position = aLife > 0. ? c : vec4(2., 2., 2., 1.);
  gl_PointSize = aLife > 0. ? max(1., aP.w * uPx / c.w) : 0.;
}`;

export const DUST_FS = /* glsl */ `#version 300 es
precision highp float;
in float vLife; in float vSeed; out vec4 o;
uniform vec3 uBandColor;
void main(){
  float r = length(gl_PointCoord - .5) * 2.;
  float disc = 1. - smoothstep(.15, 1., r);
  // naissance rapide, extinction lente ; les grains jeunes portent la teinte du front
  float a = smoothstep(1., .9, vLife) * smoothstep(0., .45, vLife) * disc * (.12 + .33 * vSeed);
  vec3 c = mix(vec3(.82, .85, .88), uBandColor, smoothstep(.75, 1., vLife) * .55);
  o = vec4(c * a, a);
}`;
