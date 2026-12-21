/**
 * Poussière de pigments : chaque grain naît sur le bord d'un iris, prend la couleur de cet iris à cet angle,
 * puis dérive dans un champ de tourbillons. Fonction pure et reproductible : même graine, même nuage.
 */
const STEPS = 9;

/**
 * @param layout   résultat de composeLayout
 * @param swatches une vignette { size, pupilR, data } par iris, dans l'ordre de layout.irises
 * @returns tableaux prêts pour THREE.BufferAttribute
 */
export function buildDust(layout, swatches, count, seed = 7) {
  const rand = mulberry(seed);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  const { density, current } = curlNoise(seed);
  const { irises, burst } = layout;
  const reach = irises.length === 2 ? 1.5 : 1.0;

  const origin = new Float32Array(count * 2); // point de départ
  const drift = new Float32Array(count * 2); // déplacement complet, dosé par le réglage de dispersion
  const color = new Uint8Array(count * 3);
  const grain = new Float32Array(count * 4); // rayon, rang d'apparition, opacité, profondeur

  for (let i = 0; i < count; i++) {
    const k = irises.length === 2 && rand() < 0.5 ? 1 : 0;
    const iris = irises[k];
    const side = burst.sides[(rand() * burst.sides.length) | 0];
    const toward = burst.axis + (k === 1 ? Math.PI : 0); // direction du point de contact, vue de cet iris

    let ox, oy, x, y, travel, angle;
    for (let attempt = 0; attempt < 6; attempt++) {
      // Duo : naissance de part et d'autre du contact. Le second iris regarde le contact à l'envers, d'où le signe.
      angle = side ? toward + (k === 1 ? -side : side) * Math.abs(0.12 + 0.62 * gauss() * 0.75 + 0.35) : toward + 0.6 * gauss();
      const depart = iris.r * (1.0 - 0.07 * rand() ** 2);
      ox = x = iris.x + depart * Math.cos(angle);
      oy = y = iris.y + depart * Math.sin(angle);
      const heading = side ? burst.axis + (side * Math.PI) / 2 : angle;
      const dir = heading + 0.34 * gauss();
      travel = rand() ** 1.9;
      const step = (travel * reach) / STEPS;
      const goX = Math.cos(dir) * 0.8, goY = Math.sin(dir) * 0.8, outX = Math.cos(angle), outY = Math.sin(angle);
      for (let s = 0; s < STEPS; s++) {
        const at = current.index(x, y);
        const push = 0.5 * (1 - s / STEPS); // l'élan de départ s'épuise, puis le courant l'emporte
        x += (goX + push * outX + current.x[at] * 0.75) * step;
        y += (goY + push * outY + current.y[at] * 0.75) * step;
      }
      const eddy = current.index(y * 1.7, x * 1.7); // petits remous, lus plus serrés dans le même champ
      x += current.x[eddy] * 0.12 * travel * reach;
      y += current.y[eddy] * 0.12 * travel * reach;
      // Densité en volutes : les zones creuses du bruit gardent peu de grains.
      const wisp = density(x * 2.6 + 3, y * 2.6) * 0.65 + density(y * 7 + 5, -x * 9) * 0.35;
      if (rand() < 0.12 + 1.5 * Math.max(0, wisp - 0.32)) break;
    }

    const [r, g, b] = pigment(swatches[k], angle, rand);
    origin[i * 2] = ox;
    origin[i * 2 + 1] = oy;
    drift[i * 2] = x - ox;
    drift[i * 2 + 1] = y - oy;
    color[i * 3] = r;
    color[i * 3 + 1] = g;
    color[i * 3 + 2] = b;

    // Trois familles : poudre très fine, quelques éclats nets, et une brume presque invisible qui lie l'ensemble.
    const kind = rand();
    // Moins opaque au ras du bord : la poudre prolonge l'iris au lieu de le cerner.
    const fade = Math.exp(-1.4 * travel) * (0.45 + 0.55 * Math.min(1, travel / 0.06));
    if (kind < 0.86) grain.set([0.00085 * Math.exp(0.42 * gauss()), rand(), fade * (0.45 + 0.55 * rand())], i * 4);
    else if (kind < 0.89) grain.set([0.0019 * Math.exp(0.3 * gauss()), rand(), fade * (0.55 + 0.45 * rand())], i * 4);
    else grain.set([0.016 * Math.exp(0.4 * gauss()), rand(), 0.035 * fade], i * 4);
    grain[i * 4 + 3] = rand() * travel;
  }
  return { origin, drift, color, grain };
}

/** Prélève une couleur dans l'iris, près de l'angle de départ, en évitant les creux trop sombres. */
function pigment({ size, pupilR, data }, angle, rand) {
  let best = [0, 0, 0], light = -1;
  for (let attempt = 0; attempt < 5; attempt++) {
    const a = angle + (rand() - 0.5) * 0.9;
    const r = (pupilR + 0.08 + (0.88 - pupilR) * rand()) * (size / 2);
    const i = (Math.floor(size / 2 - r * Math.sin(a)) * size + Math.floor(size / 2 + r * Math.cos(a))) * 4; // y image vers le bas
    const l = Math.max(data[i], data[i + 1], data[i + 2]);
    if (l > light) { light = l; best = [data[i], data[i + 1], data[i + 2]]; }
    if (l > 110) break;
  }
  // Un grain isolé paraît plus terne que la matière dont il vient : on relève sa lumière, sans changer sa teinte.
  const gain = Math.min(255 / Math.max(light, 1), (1.15 + 0.7 * rand()) * Math.max(1, 120 / Math.max(light, 30)));
  return best.map((v) => Math.min(255, v * gain));
}

/**
 * `density` : bruit lisse entre 0 et 1. `current` : champ à divergence nulle (rotationnel de ce bruit), où les
 * grains tournoient sans s'agglutiner. Il est tabulé une fois, car il est lu des millions de fois.
 */
function curlNoise(seed) {
  const rand = mulberry(seed + 1);
  const table = Float32Array.from({ length: 65536 }, rand);
  const cell = (i, j) => table[((i & 255) << 8) | (j & 255)];
  const density = (px, py) => {
    const x = px * 0.8 - py * 0.6, y = px * 0.6 + py * 0.8; // grille tournée : ses axes ne se voient pas dans le cadre
    const i = Math.floor(x), j = Math.floor(y);
    let u = x - i, v = y - j;
    u = u * u * (3 - 2 * u);
    v = v * v * (3 - 2 * v);
    return (cell(i, j) * (1 - u) + cell(i + 1, j) * u) * (1 - v) + (cell(i, j + 1) * (1 - u) + cell(i + 1, j + 1) * u) * v;
  };

  const n = 320, span = 3.2, e = 0.05; // couvre largement le plus grand format, dérive comprise
  const current = { x: new Float32Array(n * n), y: new Float32Array(n * n) };
  const clamp = (v) => (v < 0 ? 0 : v >= n ? n - 1 : v);
  current.index = (x, y) => clamp(((y + span) * n / (2 * span)) | 0) * n + clamp(((x + span) * n / (2 * span)) | 0);
  for (let j = 0, k = 0; j < n; j++) {
    for (let i = 0; i < n; i++, k++) {
      const x = ((i / n) * 2 - 1) * span * 1.9, y = ((j / n) * 2 - 1) * span * 1.9, here = density(x, y);
      current.x[k] = (density(x, y + e) - here) / e;
      current.y[k] = -(density(x + e, y) - here) / e;
    }
  }
  return { density, current };
}

/** Générateur pseudo-aléatoire à graine (mulberry32). */
function mulberry(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
