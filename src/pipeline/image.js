/** Partie du pipeline qui a besoin du navigateur : décodage, recadrage, texture couleur. */
import { findPupil, measureRadii } from './detect.js';
import { extractDetail } from './relief.js';

export const MAP_SIZE = 1024; // côté de la carte de relief
const MAX_COLOR = 2048; // côté maximal de la texture couleur
const DETECT_SIDE = 320; // la détection travaille sur une vignette
const MAX_BYTES = 40e6;

/** Décode un File ou une URL. Lève une erreur au message affichable tel quel. */
export async function loadBitmap(source) {
  const blob = typeof source === 'string' ? await (await fetch(source)).blob() : source;
  if (blob.size > MAX_BYTES) throw new Error('Image trop lourde : 40 Mo maximum.');
  let bitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    throw new Error('Fichier illisible par ce navigateur. Utilisez une image JPG, PNG ou WebP.');
  }
  if (Math.min(bitmap.width, bitmap.height) < 200) throw new Error('Image trop petite : 200 pixels de côté minimum.');
  return bitmap;
}

/**
 * Renvoie le cadrage { x, y, pupil, iris, found } en pixels de l'image source.
 * `center` impose le centre (clic de l'utilisateur) ; sinon il est détecté.
 */
export function detectIris(bitmap, center) {
  const scale = Math.min(1, DETECT_SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale), h = Math.round(bitmap.height * scale);
  const gray = toGray(draw(w, h, (ctx) => ctx.drawImage(bitmap, 0, 0, w, h)));
  const pupil = center ? null : findPupil(gray, w, h);
  const x = center ? center.x * scale : pupil?.x ?? w / 2;
  const y = center ? center.y * scale : pupil?.y ?? h / 2;
  const radii = measureRadii(gray, w, h, x, y, pupil?.r);
  return { x: x / scale, y: y / scale, pupil: radii.pupil / scale, iris: radii.iris / scale, found: Boolean(center || pupil) };
}

/** Recadre l'iris au centre d'un carré, nettoie la pupille, et prépare les données de relief. */
export function prepareIris(bitmap, { x, y, pupil, iris }) {
  const size = Math.round(Math.min(MAX_COLOR, Math.max(MAP_SIZE, iris * 2)));
  const color = draw(size, size, (ctx) => {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(bitmap, x - iris, y - iris, iris * 2, iris * 2, 0, 0, size, size);
  });
  const small = draw(MAP_SIZE, MAP_SIZE, (ctx) => ctx.drawImage(color, 0, 0, MAP_SIZE, MAP_SIZE));
  const pupilR = pupil / iris;
  const detail = extractDetail(toGray(small), MAP_SIZE, pupilR);
  const tint = irisTint(small, detail);

  // Pupille noire (le reflet du flash disparaît) et bord fondu au noir pour se poser sur le support.
  const ctx = color.getContext('2d');
  const c = size / 2;
  const fill = ctx.createRadialGradient(c, c, 0, c, c, c);
  fill.addColorStop(0, '#000');
  fill.addColorStop(pupilR * 0.9, '#000');
  fill.addColorStop(pupilR, '#0000');
  fill.addColorStop(0.93, '#0000');
  fill.addColorStop(1, '#000');
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, size, size);

  return { color, detail, tint };
}

/** Couleur moyenne de l'iris : elle teinte l'interface. */
function irisTint(canvas, { radius, pupilR }) {
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  const sum = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < radius.length; i += 7) {
    if (radius[i] < pupilR * 1.1 || radius[i] > 0.9) continue;
    for (let k = 0; k < 3; k++) sum[k] += data[i * 4 + k];
    n++;
  }
  return `rgb(${sum.map((v) => Math.round(v / n)).join(' ')})`;
}

function draw(w, h, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  paint(ctx);
  return canvas;
}

function toGray(canvas) {
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  const gray = new Float32Array(data.length / 4);
  for (let i = 0; i < gray.length; i++) gray[i] = (0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2]) / 255;
  return gray;
}
