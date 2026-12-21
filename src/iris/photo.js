/** De la photo importée aux données d'un iris prêt à composer : décodage, détection, recadrage. */
import { findPupil, measureRadii, percentiles } from './detect.js';

const DETECT_SIDE = 320; // la détection travaille sur une vignette
const SWATCH = 256; // petite copie lue par le processeur : niveaux et couleurs des pigments
const MAX_BYTES = 60e6;

/** Décode un File ou une URL. Lève une erreur au message affichable tel quel. */
export async function loadBitmap(source) {
  const blob = typeof source === 'string' ? await (await fetch(source)).blob() : source;
  if (blob.size > MAX_BYTES) throw new Error('Image trop lourde : 60 Mo maximum.');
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
  const gray = toGray(draw(w, h, (ctx) => ctx.drawImage(bitmap, 0, 0, w, h), true));
  const pupil = center ? null : findPupil(gray, w, h);
  const x = center ? center.x * scale : pupil?.x ?? w / 2;
  const y = center ? center.y * scale : pupil?.y ?? h / 2;
  const radii = measureRadii(gray, w, h, x, y, pupil?.r);
  return { x: x / scale, y: y / scale, pupil: radii.pupil / scale, iris: radii.iris / scale, found: Boolean(center || pupil) };
}

/**
 * Recadre l'iris dans un carré centré sur la pupille, à la définition de la photo (jamais agrandie au-delà de 1024).
 * Les couleurs ne sont pas retouchées ; seule la pupille est noircie, pour effacer le reflet du flash.
 */
export function prepareIris(bitmap, { x, y, pupil, iris }, maxSize) {
  const size = Math.round(Math.min(maxSize, Math.max(1024, iris * 2)));
  const pupilR = pupil / iris;
  const color = draw(size, size, (ctx) => {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(bitmap, x - iris, y - iris, iris * 2, iris * 2, 0, 0, size, size);
    const c = size / 2;
    const hole = ctx.createRadialGradient(c, c, 0, c, c, c * pupilR);
    hole.addColorStop(0.86, '#000');
    hole.addColorStop(0.97, '#0000');
    ctx.fillStyle = hole;
    ctx.fillRect(0, 0, size, size);
  });

  const small = draw(SWATCH, SWATCH, (ctx) => ctx.drawImage(color, 0, 0, SWATCH, SWATCH), true);
  const c = (SWATCH - 1) / 2;
  const inIris = (i) => {
    const r = Math.hypot((i % SWATCH) - c, Math.floor(i / SWATCH) - c) / c;
    return r > pupilR * 1.08 && r < 0.93;
  };
  return {
    color,
    pupilR,
    levels: percentiles(toGray(small), 0.01, 0.985, inIris),
    swatch: { size: SWATCH, pupilR, data: small.getContext('2d').getImageData(0, 0, SWATCH, SWATCH).data },
  };
}

function draw(w, h, paint, readBack = false) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: readBack });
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
