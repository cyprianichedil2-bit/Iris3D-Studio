// L'œuvre imprimée : un ou deux iris sur fond noir, ré-éclairés en lumière rasante.
// Principe : la photo donne la couleur, le relief ne fait que la moduler. Une zone plate garde donc
// exactement sa couleur d'origine, quelle que soit la lampe.
uniform sampler2D uColorA, uColorB, uReliefA, uReliefB, uNoise;
uniform vec4 uIrisA, uIrisB; // centre, rayon, présent (0 ou 1)
uniform vec3 uFrayA, uFrayB; // effilochage du bord : direction, écart de part et d'autre, largeur (radians)
uniform float uPlain; // 1 : photo entière, gardée telle quelle
uniform float uDispersion, uRelief, uLit, uExposure;
uniform vec3 uLight, uCentre;
uniform float uMetres; // demi-hauteur réelle du tirage
uniform float uGrain, uSheen, uGloss, uBacklight;
uniform vec3 uBlack; // noir du support éclairé
varying vec2 vPos;
varying vec3 vWorld;

const float DEPTH = 0.012; // hauteur du relief à 100 %, en rayons d'iris

struct Skin { vec3 color; vec2 slope; float height; float cavity; float cover; float rim; vec2 q; };

float value(vec2 p) { return textureLod(uNoise, p / 256.0, 0.0).r; }

Skin readIris(sampler2D color, sampler2D relief, vec4 place, vec3 fray, vec2 view) {
  Skin s;
  vec2 q = (vPos - place.xy) / place.z;
  // Parallaxe d'un pas : quelques dixièmes de millimètre, juste assez pour sentir la profondeur en tournant.
  q -= view * (textureLod(relief, q * 0.5 + 0.5, 3.0).b - 0.5) * DEPTH * 1.5 * uRelief;
  vec2 uv = q * 0.5 + 0.5;
  vec4 r = texture2D(relief, uv, -0.5);
  s.q = q;
  s.color = texture2D(color, uv, -0.7).rgb; // léger biais vers la netteté
  s.slope = r.xy * float(textureSize(relief, 0).x) * 0.5 * DEPTH;
  s.height = r.b;
  s.cavity = r.a;

  // Détourage organique : le bord ondule à peine, puis s'effrite là où les pigments s'échappent.
  float grains = 0.22 * value(q * 17.0 + 31.0) + 0.34 * value(q * 70.0) + 0.44 * value(q * 210.0);
  s.rim = length(q) / (0.972 + 0.022 * (value(q * 5.0 + 7.0) - 0.5) + 0.010 * (grains - 0.5));
  float turn = abs(atan(sin(atan(q.y, q.x) - fray.x), cos(atan(q.y, q.x) - fray.x)));
  float gap = (turn - fray.y) / fray.z;
  float erosion = uDispersion * exp(-gap * gap) * smoothstep(0.66, 1.0, s.rim);
  float edge = max(fwidth(s.rim), 0.004);
  s.cover = place.w * (1.0 - smoothstep(1.0 - edge * 1.5, 1.0 + edge * 0.5, s.rim)) * smoothstep(erosion - 0.06, erosion + 0.06, grains + 0.16);
  // Photo entière : ni détourage ni effritement, seulement les limites de l'image.
  float inside = 1.0 - step(1.0, max(abs(q.x), abs(q.y)));
  s.cover = mix(s.cover, place.w * inside, uPlain);
  return s;
}

// Ombres portées entre fibres : on remonte vers la lampe et on cherche ce qui dépasse.
float selfShadow(sampler2D relief, Skin s, vec2 toLight) {
  float hidden = 0.0;
  for (int i = 1; i <= 8; i++) {
    float t = float(i) / 8.0;
    vec2 q = s.q + toLight * DEPTH * uRelief * t;
    hidden = max(hidden, textureLod(relief, q * 0.5 + 0.5, 1.0).b - s.height - t);
  }
  return 1.0 - 0.42 * smoothstep(0.0, 0.3, hidden);
}

float brightness(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

void main() {
  vec3 V = normalize(cameraPosition - vWorld);
  vec2 view = V.xy / max(V.z, 0.35);
  Skin a = readIris(uColorA, uReliefA, uIrisA, uFrayA, view);
  Skin b = readIris(uColorB, uReliefB, uIrisB, uFrayB, view);

  // Le premier iris passe devant et pose une ombre douce sur le second.
  b.color *= 1.0 - 0.75 * uIrisA.w * (1.0 - smoothstep(0.98, 1.10, a.rim));
  vec3 photo = mix(b.color * b.cover, a.color, a.cover);
  float ink = max(a.cover, b.cover);

  vec3 toLamp = uLight - vWorld;
  vec3 L = normalize(toLamp);
  vec2 toLight = L.xy / max(L.z, 0.2);
  vec2 slope = mix(b.slope * b.cover, a.slope, a.cover) * uRelief;
  float shadow = mix(selfShadow(uReliefB, b, toLight), selfShadow(uReliefA, a, toLight), a.cover);
  float cavity = mix(mix(0.5, b.cavity, b.cover), a.cavity, a.cover);

  // Grain du papier, à l'échelle réelle ; les mipmaps l'effacent d'elles-mêmes vu de loin.
  vec3 tooth = texture2D(uNoise, vPos * uMetres * 7.0).rgb - 0.5;
  slope += tooth.gb * 0.30 * uGrain;

  float facing = max(0.0, 1.0 - dot(slope, toLight)) / sqrt(1.0 + dot(slope, slope));
  facing = facing < 1.0 ? facing : 1.0 + 0.9 * (1.0 - exp(1.0 - facing)); // les hautes lumières plafonnent
  float shading = mix(1.0, facing, 0.75) * mix(1.0, shadow, min(1.0, uRelief * 2.0)) * mix(1.0, smoothstep(0.05, 0.62, cavity), 0.4 * uRelief);

  // Halo du spot : l'éclairement baisse avec le cube de la distance oblique.
  float pool = clamp(pow(length(uLight - uCentre) / length(toLamp), 3.0), 0.35, 1.45);

  vec3 N = normalize(vec3(-slope, 1.0));
  float glint = pow(max(dot(N, normalize(L + V)), 0.0), uGloss) * uSheen;
  float light = brightness(photo);
  vec3 tint = mix(vec3(1.0), photo / max(light, 0.02), 0.6);
  vec3 lit = photo * shading * pool * (1.0 + 0.12 * tooth.r * uGrain) + glint * tint * min(1.0, light * 4.0) * pool;
  lit += uBlack * pool * (1.0 - 0.8 * ink) * (1.0 + 2.5 * uSheen * glint);

  // Caisson lumineux : la lumière traverse l'image et bave légèrement dans le diffuseur.
  vec3 bleed = textureLod(uColorA, a.q * 0.5 + 0.5, 5.5).rgb * a.cover + textureLod(uColorB, b.q * 0.5 + 0.5, 5.5).rgb * b.cover * (1.0 - a.cover);
  vec3 glowing = photo * mix(1.0, shading, 0.45) * 1.45 + bleed * 0.22 + uBlack;
  lit = mix(lit, glowing, uBacklight);

  gl_FragColor = vec4(mix(photo, lit * uExposure, uLit), 1.0);
  #include <colorspace_fragment>
  gl_FragColor.rgb += (textureLod(uNoise, gl_FragCoord.xy / 256.0, 0.0).a - 0.5) / 255.0; // évite les paliers dans les noirs
}
