/**
 * Place un ou deux iris dans le format choisi.
 * Repère de l'œuvre : centre en (0, 0), demi-hauteur 1, axe y vers le haut.
 */
const HALF_WIDTH = { carre: 1, rectangle: 1.5, rond: 1 };

const SOLO = { carre: 0.8, rectangle: 0.86, rond: 0.93 };

// Diagonale asymétrique : le premier iris, plus grand, en bas à gauche ; le second en haut à droite.
const DUO = {
  carre: [[-0.33, -0.35, 0.6], [0.39, 0.4, 0.5]],
  rectangle: [[-0.6, -0.21, 0.72], [0.53, 0.32, 0.6]],
  rond: [[-0.3, -0.31, 0.54], [0.36, 0.36, 0.45]],
};

export function composeLayout(format, slots) {
  const places = slots.length === 2 ? DUO[format] : [[0, 0, SOLO[format]]];
  const irises = places.map(([x, y, r], i) => ({ slot: slots[i], x, y, r }));
  return { halfWidth: HALF_WIDTH[format], round: format === 'rond', irises, burst: irises.length === 2 ? between(...irises) : rim(irises[0]) };
}

/** Photo de duo gardée telle quelle : entière dans le format ; en rond, les deux iris tiennent dans le disque. */
export function wholeLayout(format, slot, { aspect, reach }) {
  const halfWidth = HALF_WIDTH[format], round = format === 'rond';
  const r = round ? Math.min(1.4, 0.96 / reach) : Math.min(halfWidth, Math.max(1, aspect));
  return { halfWidth, round, plain: true, irises: [{ slot, x: 0, y: 0, r }], burst: { axis: 0 } };
}

/**
 * D'où et vers où s'échappent les pigments.
 * Duo : du point de contact, vers les deux coins laissés vides, donc en travers de la diagonale des iris.
 */
function between(a, b) {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  const ux = (b.x - a.x) / d, uy = (b.y - a.y) / d;
  const at = (a.r + d - b.r) / 2; // milieu de la zone de chevauchement
  return { x: a.x + ux * at, y: a.y + uy * at, axis: Math.atan2(uy, ux), sides: [1, -1], overlap: a.r + b.r - d };
}

/** Iris seul : une seule échappée, vers le haut à droite. */
function rim(iris) {
  const axis = Math.PI / 4;
  return { x: iris.x + iris.r * Math.cos(axis), y: iris.y + iris.r * Math.sin(axis), axis, sides: [0], overlap: 0 };
}
