attribute vec2 origin, drift;
attribute vec3 pigment;
attribute vec4 grain; // rayon, rang d'apparition, opacité, profondeur
uniform float uDispersion, uScale, uPixels, uTime, uLift, uHalfWidth, uRound;
varying vec4 vColor;

void main() {
  // Le réglage de dispersion éloigne les grains et en fait naître davantage, sans rien recalculer.
  vec2 p = origin + drift * mix(0.30, 1.0, uDispersion);
  p += 0.0035 * uLift * grain.w * vec2(sin(uTime * 0.5 + origin.x * 40.0 + grain.y * 6.3), cos(uTime * 0.4 + origin.y * 40.0 + grain.y * 6.3));

  // Rien ne dépasse du tirage.
  float inside = uRound > 0.5 ? 1.0 - length(p) : min(uHalfWidth - abs(p.x), 1.0 - abs(p.y));
  float shown = step(grain.y, smoothstep(0.0, 0.9, uDispersion)) * smoothstep(0.0, uRound > 0.5 ? 0.06 : 0.2, inside);

  vec4 view = modelViewMatrix * vec4(p, 0.002 + 0.10 * uLift * grain.w, 1.0);
  gl_Position = projectionMatrix * view;
  float size = 2.0 * grain.x * uScale * uPixels / -view.z;
  gl_PointSize = max(size, 1.4);
  // Sous 1,4 pixel, on baisse l'opacité plutôt que la taille : la poudre reste stable à toute distance.
  float thin = min(1.0, size / 1.4);
  vColor = vec4(pow(pigment, vec3(2.2)), min(1.0, 1.35 * grain.z) * pow(thin, 1.6) * shown);
  if (vColor.a <= 0.001) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
