/**
 * Fabrique une carte de relief plausible à partir de la luminance d'un iris recadré.
 * L'image est un carré centré sur la pupille, dont le cercle inscrit est le bord de l'iris.
 * Fonctions pures, sans DOM : testables dans Node.
 */
import { percentiles } from './detect.js';

const ANGLES = 1440; // colonnes de la vue polaire (0,25° par colonne)
const RADII = 256;

/**
 * Étape coûteuse, faite une fois par image : isole les détails qui deviendront du relief.
 * @param gray    luminance 0..1, size × size
 * @param pupilR  rayon de la pupille rapporté à celui de l'iris (0 = pas de pupille)
 */
export function extractDetail(gray, size, pupilR) {
  const radius = new Float32Array(size * size);
  const angle = new Float32Array(size * size);
  const c = (size - 1) / 2;
  for (let y = 0, i = 0; y < size; y++) {
    for (let x = 0; x < size; x++, i++) {
      radius[i] = Math.hypot(x - c, y - c) / (size / 2);
      angle[i] = Math.atan2(y - c, x - c) / (2 * Math.PI) + 0.5;
    }
  }

  // Niveaux automatiques, mesurés dans l'anneau de l'iris seulement (ni pupille, ni reflet, ni blanc de l'œil).
  const [lo, hi] = percentiles(gray, 0.02, 0.98, (i) => radius[i] > pupilR * 1.05 && radius[i] < 0.95);
  const range = Math.max(hi - lo, 0.08);
  const lum = gray.map((v) => Math.min(1, Math.max(0, (v - lo) / range)));

  // Détail local : luminance moins son voisinage, pour ignorer l'éclairage inégal de la photo.
  const wide = blur(lum, size, size, Math.round(size / 40));
  const detail = lum.map((v, i) => v - wide[i]);

  // Détail radial : en vue polaire les fibres deviennent des lignes droites. On lisse le long
  // des fibres, puis on ne garde que ce qui varie d'un angle à l'autre.
  let polar = new Float32Array(ANGLES * RADII);
  for (let j = 0, i = 0; j < RADII; j++) {
    const r = (pupilR + ((1 - pupilR) * j) / (RADII - 1)) * (size / 2);
    for (let k = 0; k < ANGLES; k++, i++) {
      const a = (k / ANGLES - 0.5) * 2 * Math.PI;
      polar[i] = bilinear(lum, size, size, c + r * Math.cos(a), c + r * Math.sin(a), false);
    }
  }
  polar = blurColumns(polar, ANGLES, RADII, 7);
  const around = blurRows(polar, ANGLES, RADII, 16, true);
  for (let i = 0; i < polar.length; i++) polar[i] -= around[i];

  // Forme générale : pente au bord de la pupille, bourrelet de la collerette, retour à zéro au limbe.
  const shape = radius.map((r) => {
    const t = (r - pupilR) / (1 - pupilR);
    const inner = pupilR > 0 ? smoothstep(-0.02, 0.14, t) : 1;
    return inner * (1 - smoothstep(0.8, 1, t)) * (0.78 + 0.22 * Math.exp(-(((t - 0.27) / 0.16) ** 2)));
  });

  for (let i = 0; i < detail.length; i++) {
    const j = ((radius[i] - pupilR) / (1 - pupilR)) * (RADII - 1);
    if (j < 0 || j > RADII - 1) continue;
    detail[i] = 1.3 * detail[i] + 2.2 * bilinear(polar, ANGLES, RADII, angle[i] * ANGLES, j, true);
  }
  return { detail, shape, radius, pupilR, size };
}

/**
 * Étape rapide, rejouée à chaque réglage.
 * @param contrast   amplifie l'écart entre fibres et creux
 * @param smoothing  rayon de lissage, en pixels
 * @returns hauteurs 0..1 : 0 au fond de la pupille et au bord extérieur
 */
export function buildHeight({ detail, shape, size }, { contrast, smoothing }) {
  const height = new Float32Array(detail.length);
  for (let i = 0; i < height.length; i++) height[i] = shape[i] * (0.6 + 0.4 * Math.tanh(contrast * detail[i]));
  return smoothing > 0 ? blur(height, size, size, smoothing) : height;
}

/** Normal map RGBA 8 bits. `depth` est la hauteur, en rayons d'iris, pour laquelle les pentes sont exactes. */
export function buildNormals(height, size, depth) {
  const out = new Uint8Array(size * size * 4);
  const k = (depth * size) / 4; // différence centrée sur 2 pixels ; un pixel vaut 2/size rayon
  for (let y = 0, i = 0; y < size; y++) {
    const up = y > 0 ? -size : 0, down = y < size - 1 ? size : 0;
    for (let x = 0; x < size; x++, i++) {
      const nx = (height[i - (x > 0 ? 1 : 0)] - height[i + (x < size - 1 ? 1 : 0)]) * k;
      const ny = (height[i + down] - height[i + up]) * k; // y image vers le bas, v texture vers le haut
      const inv = 127.5 / Math.sqrt(nx * nx + ny * ny + 1);
      out[i * 4] = 127.5 + nx * inv;
      out[i * 4 + 1] = 127.5 + ny * inv;
      out[i * 4 + 2] = 127.5 + inv;
      out[i * 4 + 3] = 255;
    }
  }
  return out;
}

/** Réduit par moyenne : la grille 3D est plus grossière que la carte, sans cela elle scintille. */
export function downsample(src, size, factor) {
  const n = size / factor;
  const out = new Float32Array(n * n);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) out[((y / factor) | 0) * n + ((x / factor) | 0)] += src[y * size + x];
  }
  return out.map((v) => v / (factor * factor));
}

/** Deux passes de flou « boîte » par axe : proche d'un flou gaussien, coût indépendant du rayon. */
function blur(src, w, h, r) {
  let out = src;
  for (let pass = 0; pass < 2; pass++) out = blurColumns(blurRows(out, w, h, r), w, h, r);
  return out;
}

function blurRows(src, w, h, r, wrap = false) {
  const out = new Float32Array(src.length);
  const at = wrap ? (x) => (x + w) % w : (x) => (x < 0 ? 0 : x >= w ? w - 1 : x);
  for (let o = 0; o < src.length; o += w) {
    let sum = 0;
    for (let x = -r; x <= r; x++) sum += src[o + at(x)];
    for (let x = 0; x < w; x++) {
      out[o + x] = sum / (2 * r + 1);
      sum += src[o + at(x + r + 1)] - src[o + at(x - r)];
    }
  }
  return out;
}

/** Même calcul en vertical, mais ligne par ligne : lire colonne par colonne coûte plusieurs fois plus cher en cache. */
function blurColumns(src, w, h, r) {
  const out = new Float32Array(src.length);
  const sum = new Float64Array(w);
  const row = (y) => (y < 0 ? 0 : y >= h ? h - 1 : y) * w;
  for (let y = -r; y <= r; y++) for (let x = 0, o = row(y); x < w; x++) sum[x] += src[o + x];
  for (let y = 0; y < h; y++) {
    const o = y * w, enter = row(y + r + 1), leave = row(y - r);
    for (let x = 0; x < w; x++) {
      out[o + x] = sum[x] / (2 * r + 1);
      sum[x] += src[enter + x] - src[leave + x];
    }
  }
  return out;
}

function bilinear(src, w, h, x, y, wrapX) {
  const x0 = Math.floor(x), y0 = Math.floor(y), u = x - x0, v = y - y0;
  const cx = (i) => (wrapX ? (i + w) % w : i < 0 ? 0 : i >= w ? w - 1 : i);
  const cy = (j) => (j < 0 ? 0 : j >= h ? h - 1 : j) * w;
  const a = cx(x0), b = cx(x0 + 1), top = cy(y0), bot = cy(y0 + 1);
  return (src[top + a] * (1 - u) + src[top + b] * u) * (1 - v) + (src[bot + a] * (1 - u) + src[bot + b] * u) * v;
}

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
