// Face avant d'un acrylique : transparente, elle n'ajoute que des reflets. Les boîtes à lumière sont
// calculées, pas lues dans une texture : leurs bords restent nets et glissent quand on tourne.
uniform vec3 uLight, uCentre;
uniform float uScale, uStrength;
varying vec3 vWorld;

float softbox(vec2 p, vec2 centre, vec2 halfSize, float soft) {
  vec2 d = abs(p - centre) - halfSize;
  return smoothstep(soft, -soft, max(d.x, d.y));
}

void main() {
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 R = vec3(-V.xy, V.z); // reflet sur un plan face à +z
  vec2 hit = (vWorld.xy - uCentre.xy) / uScale + R.xy / max(R.z, 0.05) * 5.0;

  hit.x += 0.28 * hit.y; // fenêtres en biais : le reflet traverse la plaque en diagonale
  float light = softbox(hit, vec2(3.0, 1.6), vec2(0.62, 2.6), 0.10);
  light += softbox(hit, vec2(4.5, 1.6), vec2(0.62, 2.6), 0.10);
  light += 0.8 * softbox(hit, vec2(-3.4, 1.0), vec2(1.0, 3.0), 0.35);
  light += 0.7 * softbox(hit, vec2(0.0, 5.6), vec2(5.0, 0.30), 0.20); // rampe au plafond
  light += 0.05 * smoothstep(6.0, -2.0, hit.y); // sol, à peine

  vec3 L = normalize(uLight - vWorld);
  float aim = max(dot(R, L), 0.0);
  light += 9.0 * pow(aim, 2600.0) + 0.25 * pow(aim, 90.0);

  float fresnel = 0.04 + 0.96 * pow(1.0 - clamp(V.z, 0.0, 1.0), 5.0);
  gl_FragColor = vec4(vec3(1.0, 0.985, 0.96) * light * fresnel * uStrength, 1.0);
}
