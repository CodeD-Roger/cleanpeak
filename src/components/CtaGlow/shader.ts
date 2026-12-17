// Vague 5 — portage WebGL 2 du shader Metal `CMM5UbiquitousButton` (CMM 5.6.1).
// Reverse complet : voir `docs/motion-design/shaders-cmm5.md` §7. Le pipeline Metal
// (3 passes compute/fragment : `compute_mask` → `radial_direction_blur` → `radial_spin_blur`
// → composite `fragment_main`) est replié en une seule passe fragment WebGL 2 : chaque
// échantillonnage de « texture source » est remplacé par la fonction procédurale `aurora`
// (gradient radial + deux lobes rotatifs animés par `u_time`), ce qui est équivalent
// visuellement dès lors que le CTA est posé sous une illustration hero (Vague 4) et que la
// signature module tient dans la couleur d'accent, pas dans une pleine texture.
//
// Uniformes repris du `BlurUniforms` extrait de `default.metallib` :
//   u_time, u_accent (vec3), u_directionPower (≡ direction_blur_power),
//   u_dirSamples (≡ direction_blur_sampling_count), u_spinPower (≡ spin_blur_power),
//   u_spinSamples (≡ spin_blur_sampling_count), u_sigma, u_noisePower (≡ noisePower
//   quand noiseOn=1), u_timeMultiplier (≡ timeMultiplier), u_motion (0 en reduced-motion).
// Non réimplémentés (justifiés §7) : fishEyeMultiplier, rippleOn, maskOn — on utilise un
// masque analytique à la place d'une texture `clipMask`.

export const VERTEX_SRC = /* glsl */ `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

export const FRAGMENT_SRC = /* glsl */ `#version 300 es
precision highp float;

in vec2 v_uv;                        // [0,1]
out vec4 outColor;

uniform float u_time;                // secondes
uniform vec2  u_canvas;              // pixels (largeur, hauteur du canvas)
uniform vec3  u_accent;              // couleur linéaire (sRGB approchée)
uniform float u_sigma;               // écart-type gaussien (coord normalisée)
uniform float u_directionPower;      // CMM 5 : direction_blur_power
uniform float u_spinPower;           // CMM 5 : spin_blur_power (radians)
uniform int   u_dirSamples;          // CMM 5 : direction_blur_sampling_count (≤ 16)
uniform int   u_spinSamples;         // CMM 5 : spin_blur_sampling_count   (≤ 16)
uniform float u_noisePower;          // CMM 5 : noisePower (quand noiseOn=1)
uniform float u_timeMultiplier;      // CMM 5 : timeMultiplier (vitesse de rotation)
uniform float u_motion;              // 1.0 normal, 0.0 reduced-motion (gèle t)

// Hash 2D déterministe (grain fin, pas un bruit cohérent). Suffit pour noisePower bas.
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

// Source « aurore » procédurale : équivalent du composite des 9 textures module Metal.
// Gradient radial (coeur lumineux) + lobe rotatif animé. En coords normalisées (centre = 0).
vec3 aurora(vec2 off, float t) {
  float r = length(off);
  float a = atan(off.y, off.x);
  // Coeur : décroissance exponentielle rapide (sigma CMM 5).
  float core = exp(-(r * r) / max(u_sigma * u_sigma, 1e-4));
  // Deux lobes qui tournent avec u_timeMultiplier (cf. air.fast_sin / air.fast_cos du Metal).
  float lobe1 = 0.5 + 0.5 * sin(a * 2.0 + t * u_timeMultiplier);
  float lobe2 = 0.5 + 0.5 * sin(a * 3.0 - t * u_timeMultiplier * 0.7 + 1.5);
  float halo = exp(-r * 1.4) * (0.55 * lobe1 + 0.45 * lobe2);
  // Teinte : accent pur sur le coeur, légèrement désaturé sur le halo externe.
  vec3 cold = u_accent * 0.85 + vec3(0.06);
  return u_accent * core * 1.15 + cold * halo * 0.9;
}

void main() {
  // Coords centrées sur le milieu du canvas, normalisées par la dimension courte.
  float minSide = min(u_canvas.x, u_canvas.y);
  vec2 frag = v_uv * u_canvas;
  vec2 off = (frag - u_canvas * 0.5) / (minSide * 0.5);   // off ≈ -1..+1 au bord court

  float t = u_time * u_motion;

  // Direction radiale (streak = bruit qui s'étire du centre vers l'extérieur).
  float dirLen = length(off);
  vec2 dir = dirLen > 1e-4 ? off / dirLen : vec2(1.0, 0.0);

  vec3 acc = vec3(0.0);
  float wsum = 0.0;

  // radial_direction_blur : N échantillons tirés depuis le centre vers le fragment.
  // Chaque échantillon tire la source « aurore » depuis un point plus proche du centre,
  // ce qui recrée les streaks sortants (équivalent fragment du Metal multi-pass).
  for (int i = 0; i < 16; i++) {
    if (i >= u_dirSamples) break;
    float k = float(i) / float(u_dirSamples);               // 0 → ~1
    vec2 sampleOff = off - dir * (k * u_directionPower);
    float w = 1.0 - k;                                      // poids décroissant
    acc += aurora(sampleOff, t) * w;
    wsum += w;
  }

  // radial_spin_blur : N échantillons tirés le long d'un arc tangent, décalé par le temps.
  // La matrice de rotation 2D reproduit l'usage de air.fast_sin/air.fast_cos du Metal.
  for (int i = 0; i < 16; i++) {
    if (i >= u_spinSamples) break;
    float k = (float(i) - float(u_spinSamples - 1) * 0.5) / float(u_spinSamples);
    float ang = k * u_spinPower + t * u_timeMultiplier * 0.25;
    float c = cos(ang), s = sin(ang);
    vec2 sampleOff = mat2(c, -s, s, c) * off;
    float w = max(1.0 - abs(k) * 1.2, 0.0);
    acc += aurora(sampleOff, t * 0.85) * w;
    wsum += w;
  }

  vec3 color = acc / max(wsum, 1e-3);

  // Bruit : grain fin additionné, scalé par noisePower. Le shader Metal utilise une texture
  // de bruit dédiée ; on l'approche par un hash GPU (zéro texture = zéro VRAM supplémentaire).
  if (u_noisePower > 0.0) {
    float n = hash(frag * 0.5 + vec2(t * 7.0, -t * 5.0)) - 0.5;
    color += vec3(n) * u_noisePower;
  }

  // Masque analytique : halo circulaire qui s'éteint au bord du canvas. Le bouton (HTML) est
  // dessiné par-dessus par le navigateur ; on n'a pas à retrancher sa silhouette.
  // Intensité globale calée faible (mesure vidéo : le halo CMM 5 est discret, il souligne
  // le bouton, il ne l'éclaire pas comme un phare). Pic d'alpha ≈ 0,35 au centre.
  float falloff = smoothstep(1.0, 0.1, dirLen);             // 1 au centre, 0 au bord
  float alpha = clamp(falloff, 0.0, 1.0) * 0.35;

  // Composition prémultipliée (compatible avec le canvas premultipliedAlpha:true).
  outColor = vec4(color * alpha, alpha);
}
`;

/** Jeu de paramètres par défaut, dérivé des mesures vidéo (voir doc §7 Vague 5). */
export const DEFAULT_UNIFORMS = {
  sigma: 0.6,
  directionPower: 0.55,
  spinPower: 0.38,
  dirSamples: 8,
  spinSamples: 8,
  noisePower: 0.03,
  timeMultiplier: 0.8,
} as const;

export type GlowUniforms = typeof DEFAULT_UNIFORMS;
