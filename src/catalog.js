/** Catalogue de démonstration : tous les prix sont fictifs, en euros. */
export const SIZES = [20, 30, 50, 80, 100];

export const FORMATS = {
  carre: { label: 'Carré', extra: 0 },
  rectangle: { label: 'Rectangle', extra: 0.2 }, // moitié plus de surface
  rond: { label: 'Rond', extra: 0.1 }, // découpe
};

/** `prices` suit l'ordre de SIZES : de 49 € (papier, 20 cm) à 249 € (Light Box, 100 cm). */
export const FINISHES = {
  papier: { label: 'Papier mat', note: 'Papier d’art, sans reflet', prices: [49, 69, 99, 139, 169] },
  dibond: { label: 'Alu Dibond', note: 'Aluminium satiné, 3 mm', prices: [59, 79, 115, 159, 189] },
  acrylique: { label: 'Acrylique', note: 'Verre acrylique brillant, 5 mm', prices: [69, 95, 135, 185, 215] },
  bloc: { label: 'Bloc acrylique', note: '28 mm, chants polis', prices: [79, 109, 155, 205, 235] },
  lightbox: { label: 'Light Box', note: 'Caisson rétro-éclairé', prices: [89, 119, 169, 219, 249] },
};

const FRAME_PRICES = [25, 35, 49, 69, 89];
export const FRAMES = {
  aucun: { label: 'Sans cadre', factor: 0 },
  noir: { label: 'Caisse américaine noire', factor: 1 },
  chene: { label: 'Chêne', factor: 1.2 },
  blanc: { label: 'Blanc mat', factor: 1 },
  alu: { label: 'Alu brossé', factor: 1.1 },
};

/** Largeur × hauteur. Le rectangle garde la hauteur choisie et gagne moitié en largeur. */
export function dimensions(format, size) {
  if (format === 'rond') return `Ø ${size} cm`;
  return `${format === 'rectangle' ? size * 1.5 : size} × ${size} cm`;
}

export function quote({ format, size, finish, frame }) {
  const i = SIZES.indexOf(size);
  const base = FINISHES[finish].prices[i];
  const lines = [
    { label: `${FINISHES[finish].label}, ${dimensions(format, size)}`, price: base },
    { label: `Format ${FORMATS[format].label.toLowerCase()}`, price: Math.round(base * FORMATS[format].extra) },
    { label: FRAMES[frame].label, price: Math.round(FRAME_PRICES[i] * FRAMES[frame].factor) },
  ].filter((line) => line.price > 0);
  return { lines, total: lines.reduce((sum, line) => sum + line.price, 0) };
}

const euros = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
export const formatPrice = (value) => euros.format(value);
