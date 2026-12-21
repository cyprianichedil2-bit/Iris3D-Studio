// Passe 1 : micro-relief de l'iris, déduit de la luminance à plusieurs échelles.
uniform sampler2D uColor;
uniform vec2 uLevels; // noir et blanc utiles, mesurés dans l'anneau de l'iris
uniform vec4 uEyes[2]; // centre, rayon, pupille ; la même deux fois pour un iris seul
varying vec2 vUv;

const float PX = 1.0 / 2048.0;

float lum(vec2 uv, float lod) {
  float l = pow(dot(textureLod(uColor, uv, lod).rgb, vec3(0.2126, 0.7152, 0.0722)), 1.0 / 2.2);
  return clamp((l - uLevels.x) / max(uLevels.y - uLevels.x, 0.08), 0.0, 1.1);
}

// Moyenne sur un disque de rayon r : le niveau de mipmap fait l'essentiel du flou, les 12 prises lissent ses marches.
float area(vec2 uv, float r) {
  float size = float(textureSize(uColor, 0).x);
  float lod = max(0.0, log2(r * size * 0.6));
  float sum = lum(uv, lod);
  for (int i = 0; i < 12; i++) {
    float a = float(i) * 2.39996;
    sum += lum(uv + r * sqrt((float(i) + 0.5) / 12.0) * vec2(cos(a), sin(a)), lod);
  }
  return sum / 13.0;
}

void main() {
  vec2 q = vUv * 2.0 - 1.0;
  vec2 qa = (q - uEyes[0].xy) / uEyes[0].z, qb = (q - uEyes[1].xy) / uEyes[1].z;
  bool first = length(qa) <= length(qb);
  q = first ? qa : qb; // chaque point suit l'iris le plus proche
  float pupil = first ? uEyes[0].w : uEyes[1].w;
  float r = length(q);
  vec2 radial = q / max(r, 1e-4), across = vec2(-radial.y, radial.x);

  float fine = area(vUv, 0.8 * PX) - area(vUv, 4.0 * PX);
  fine = sign(fine) * max(abs(fine) - 0.012, 0.0); // sous ce seuil, c'est le bruit du capteur
  float mid = area(vUv, 3.0 * PX) - area(vUv, 14.0 * PX);
  float broad = area(vUv, 14.0 * PX) - area(vUv, 70.0 * PX); // cryptes et collerette

  // Fibres : on lisse dans le sens du rayon, puis on compare aux voisines en travers.
  float fibre = 0.0, around = 0.0;
  for (int i = -4; i <= 4; i++) {
    vec2 along = radial * float(i) * 3.0 * PX;
    fibre += lum(vUv + along, 0.5);
    for (int j = 1; j <= 3; j++) {
      vec2 side = across * float(j) * 3.0 * PX;
      around += lum(vUv + along + side, 1.5) + lum(vUv + along - side, 1.5);
    }
  }
  fibre = fibre / 9.0 - around / 54.0;

  float h = 1.1 * fine + 1.0 * mid + 1.5 * fibre + 0.7 * broad;
  h = 0.5 + 0.5 * tanh(2.2 * h);

  // La pupille est un creux lisse ; le relief s'éteint au bord extérieur.
  h = mix(0.0, h, smoothstep(pupil - 0.012, pupil + 0.02, r));
  h = mix(h, 0.35, smoothstep(0.93, 1.0, r));
  gl_FragColor = vec4(h, 0.0, 0.0, 1.0);
}
