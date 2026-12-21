/** De la photo importée aux données d'un iris prêt à composer : décodage, détection, recadrage. */
import { findPair, findPupil, measureRadii, percentiles } from './detect.js';

const DETECT_SIDE = 320; // la détection travaille sur une vignette
const PAIR_SIDE = 480; // chaque iris y est plus petit : il faut plus de pixels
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
  const { gray, w, h, scale } = shrink(bitmap, DETECT_SIDE);
  const pupil = center ? null : findPupil(gray, w, h);
  const x = center ? center.x * scale : pupil?.x ?? w / 2;
  const y = center ? center.y * scale : pupil?.y ?? h / 2;
  const radii = measureRadii(gray, w, h, x, y, pupil?.r);
  return { x: x / scale, y: y / scale, pupil: radii.pupil / scale, iris: radii.iris / scale, found: Boolean(center || pupil) };
}

/** Cadrages des deux iris d'une même photo, ou null s'il n'y en a pas deux. */
export function detectPair(bitmap) {
  const { gray, w, h, scale } = shrink(bitmap, PAIR_SIDE);
  const pair = findPair(gray, w, h)?.map((eye) => ({ x: eye.x / scale, y: eye.y / scale, pupil: eye.pupil / scale, iris: eye.iris / scale, found: true }));
  if (!pair) return null;
  // Chaque iris retient la place de son voisin, à effacer si on l'affiche seul.
  return pair.map((eye, i) => ({ ...eye, other: { x: pair[1 - i].x, y: pair[1 - i].y, iris: pair[1 - i].iris } }));
}

/**
 * Prépare une photo de duo gardée telle quelle, centrée dans un carré noir. Aucune retouche, même de la pupille.
 * `eyes` : cadrages détectés, ou null ; ils orientent le relief des fibres et le limitent aux iris.
 */
export function prepareWhole(bitmap, eyes, maxSize) {
  const { width: w, height: h } = bitmap, long = Math.max(w, h);
  const size = Math.min(maxSize, Math.max(1024, long));
  const paint = (n) => (ctx) => {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, n, n);
    ctx.drawImage(bitmap, ((1 - w / long) / 2) * n, ((1 - h / long) / 2) * n, (w / long) * n, (h / long) * n);
  };
  const gray = toGray(draw(SWATCH, SWATCH, paint(SWATCH), true));
  // Repère de la texture : centre en (0, 0), demi-côté 1, y vers le haut.
  const places = eyes?.map((eye) => [(eye.x * 2 - w) / long, (h - eye.y * 2) / long, (eye.iris * 2) / long, eye.pupil / eye.iris]);
  return {
    color: draw(size, size, paint(size)),
    eyes: places ?? [[0, 0, 4, -1]], // sans détection : relief partout, fibres supposées rayonner du centre
    levels: percentiles(gray, 0.01, 0.985, (i) => gray[i] > 0.06),
    aspect: w / h,
    reach: places ? Math.max(...places.map(([x, y, r]) => Math.hypot(x, y) + r)) : 1,
  };
}

/**
 * Recadre l'iris dans un carré centré sur la pupille, à la définition de la photo (jamais agrandie au-delà de 1024).
 * Les couleurs ne sont pas retouchées ; seule la pupille est noircie, pour effacer le reflet du flash.
 */
export function prepareIris(bitmap, { x, y, pupil, iris, other }, maxSize) {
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
  if (other && Math.hypot(other.x - x, other.y - y) < (iris + other.iris) * 1.08) hideNeighbour(color, { x, y, iris, other });

  const small = draw(SWATCH, SWATCH, (ctx) => ctx.drawImage(color, 0, 0, SWATCH, SWATCH), true);
  const c = (SWATCH - 1) / 2;
  const inIris = (i) => {
    const r = Math.hypot((i % SWATCH) - c, Math.floor(i / SWATCH) - c) / c;
    return r > pupilR * 1.08 && r < 0.93;
  };
  return {
    color,
    eyes: [[0, 0, 1, pupilR]],
    levels: percentiles(toGray(small), 0.01, 0.985, inIris),
    swatch: { size: SWATCH, pupilR, data: small.getContext('2d').getImageData(0, 0, SWATCH, SWATCH).data },
  };
}

/**
 * Efface l'iris voisin d'une photo de duo, et la poussière du montage qui ronge le bord de part et d'autre.
 * La matière cachée est perdue : on la remplace par le secteur opposé du même iris, tourné d'un demi-tour
 * pour que les fibres restent radiales, avec un raccord fondu.
 */
function hideNeighbour(color, { x, y, iris, other }) {
  const size = color.width, c = size / 2;
  const dx = (other.x - x) / iris, dy = (other.y - y) / iris, r = (other.iris / iris) * c;
  /** Demi-tour de l'iris, gardé seulement là où tous les masques sont opaques. */
  const patch = (...masks) => draw(size, size, (ctx) => {
    ctx.translate(size, size);
    ctx.rotate(Math.PI);
    ctx.drawImage(color, 0, 0);
    ctx.resetTransform();
    ctx.globalCompositeOperation = 'destination-in';
    for (const [gradient, stops] of masks.map((make) => make(ctx))) {
      for (const [at, tint] of stops) gradient.addColorStop(at, tint);
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, size, size);
    }
  });
  const solid = '#000', clear = '#0000';
  const neighbour = patch((ctx) => [ctx.createRadialGradient(c + dx * c, c + dy * c, r * 1.05, c + dx * c, c + dy * c, r * 1.25), [[0, solid], [1, clear]]]);
  // Bordure : 95° de chaque côté du contact, pas plus, sinon le secteur opposé serait lui-même poussiéreux.
  const turn = (deg) => (180 + deg) / 360;
  const border = patch(
    (ctx) => [ctx.createRadialGradient(c, c, c * 0.64, c, c, c * 0.78), [[0, clear], [1, solid]]],
    (ctx) => [ctx.createConicGradient(Math.atan2(dy, dx) - Math.PI, c, c), [[turn(-95), clear], [turn(-85), solid], [turn(85), solid], [turn(95), clear]]],
  );
  const ctx = color.getContext('2d');
  ctx.drawImage(neighbour, 0, 0);
  ctx.drawImage(border, 0, 0);
}

function shrink(bitmap, side) {
  const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale), h = Math.round(bitmap.height * scale);
  return { w, h, scale, gray: toGray(draw(w, h, (ctx) => ctx.drawImage(bitmap, 0, 0, w, h), true)) };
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
