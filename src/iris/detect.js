/**
 * Localise la pupille et l'iris dans une image en niveaux de gris (Float32Array, 0 = noir, 1 = blanc).
 * Fonctions pures, sans DOM : testables dans Node.
 */

/** Cherche la tache sombre, ronde, détachée du bord et bien contrastée. Renvoie null si rien ne convient. */
export function findPupil(gray, w, h) {
  const min = Math.min(w, h);
  let best = null;
  for (const spot of darkSpots(gray, w, h)) {
    // Un œil foncé forme aussi une tache ronde autour de sa pupille : on garde la plus intérieure.
    if (best && surrounds(spot, best)) continue;
    const central = 1 - Math.hypot(spot.x - w / 2, spot.y - h / 2) / Math.hypot(w, h);
    const score = spot.quality * central * Math.min(1, spot.r / (0.08 * min));
    if (score > (best?.score ?? 0.3)) best = { ...spot, score };
  }
  return best;
}

/**
 * Cherche deux iris distincts dans la même photo. Renvoie deux { x, y, pupil, iris }, le plus à gauche
 * d'abord, ou null. Exigeante à dessein : une crypte sombre ne doit pas passer pour un second œil.
 */
export function findPair(gray, w, h) {
  const spots = [];
  for (const spot of darkSpots(gray, w, h)) {
    if (spot.quality < 0.55) continue;
    const same = spots.findIndex((s) => Math.hypot(s.x - spot.x, s.y - spot.y) < Math.max(s.r, spot.r));
    if (same < 0) spots.push(spot);
    else if (!surrounds(spot, spots[same]) && spot.quality > spots[same].quality) spots[same] = spot;
  }
  let best = null;
  for (const a of spots) {
    for (const b of spots) {
      const gap = Math.hypot(a.x - b.x, a.y - b.y);
      if (a.x >= b.x || Math.max(a.r, b.r) > 2.2 * Math.min(a.r, b.r) || gap < 2.5 * (a.r + b.r)) continue;
      const pair = [[a, b], [b, a]].map(([eye, other]) => ({ x: eye.x, y: eye.y, ...measureRadii(gray, w, h, eye.x, eye.y, eye.r, gap - other.r * 1.5, Math.atan2(eye.y - other.y, eye.x - other.x)) }));
      const [ra, rb] = pair.map((eye) => eye.iris);
      if (Math.max(ra, rb) > 2 * Math.min(ra, rb) || gap < 0.7 * (ra + rb)) continue;
      const score = a.quality * b.quality * Math.min(ra, rb);
      if (score > (best?.score ?? 0)) best = { pair, score };
    }
  }
  return best?.pair ?? null;
}

const surrounds = (outer, inner) => outer.r > inner.r * 1.5 && Math.hypot(outer.x - inner.x, outer.y - inner.y) < outer.r;

/** Taches candidates, à plusieurs seuils : le bon dépend de l'exposition et de la couleur de l'iris. */
function* darkSpots(gray, w, h) {
  const min = Math.min(w, h);
  const [lo, hi] = percentiles(gray, 0.01, 0.95);
  for (const k of [0.06, 0.1, 0.15, 0.2, 0.27, 0.35]) {
    for (const { area, x, y, bw, bh, touchesEdge } of darkBlobs(gray, w, h, lo + k * (hi - lo))) {
      const r = Math.sqrt(area / Math.PI);
      if (touchesEdge || r < 0.03 * min || r > 0.35 * min) continue;
      const fill = area / ((Math.PI / 4) * bw * bh); // 1 pour un disque
      const round = Math.min(fill, 1 / fill) * (Math.min(bw, bh) / Math.max(bw, bh));
      const contrast = ringMedian(gray, w, h, x, y, r * 1.35) - ringMedian(gray, w, h, x, y, r * 0.6);
      yield { x, y, r, quality: round * Math.min(1, Math.max(0, contrast) * 6) };
    }
  }
}

/**
 * Mesure les rayons autour d'un centre détecté ou cliqué. Avec un iris voisin,
 * `limit` arrête la mesure avant lui et `away` (radians) la fait du côté opposé. */
export function measureRadii(gray, w, h, cx, cy, pupilHint, limit = Infinity, away = null) {
  const min = Math.min(w, h);
  const profile = radialProfile(gray, w, h, cx, cy, limit, away);
  const win = Math.max(2, Math.round(min * 0.012));
  const step = (r) => mean(profile, r + 1, r + 1 + win) - mean(profile, r - win, r);

  // Pupille : première nette remontée en s'éloignant du centre. L'écart est relatif à la luminosité,
  // sinon le blanc de l'œil écrase le bord de pupille des iris foncés.
  const rise = (r) => step(r) / (mean(profile, r - win, r) + mean(profile, r + 1, r + 1 + win) + 0.1);
  const from = Math.max(win, Math.round(pupilHint ? pupilHint * 0.7 : min * 0.03));
  const to = Math.min(profile.length - win - 1, Math.round(pupilHint ? pupilHint * 1.4 : min * 0.35));
  let peak = 0;
  for (let r = from; r <= to; r++) peak = Math.max(peak, rise(r));
  let pupil = Math.round(pupilHint ?? min * 0.12);
  for (let r = from; r <= to; r++) {
    if (rise(r) >= 0.55 * peak && rise(r) >= rise(r + 1)) { pupil = r; break; }
  }

  // Iris détouré sur fond noir (rendu studio classique) : on revient du bord vers le premier pixel éclairé.
  const last = profile.length - 1;
  const start = Math.round(pupil * 1.5);
  if (mean(profile, last - win, last) < 0.03) {
    let r = last;
    while (r > start && profile[r] < 0.04) r--;
    if (r > start) return { pupil, iris: r };
  }

  // Sinon : la plus forte transition vers le blanc de l'œil, à défaut le plus grand cercle qui tient dans l'image.
  let iris = Math.max(start, Math.min(cx, cy, w - cx, h - cy));
  let strongest = 0.05;
  for (let r = start; r < profile.length - win - 1; r++) {
    if (step(r) > strongest) { strongest = step(r); iris = r; }
  }
  return { pupil, iris };
}

/** Composantes connexes des pixels plus sombres que `threshold` (remplissage 4-voisins). */
function darkBlobs(gray, w, h, threshold) {
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  const blobs = [];
  for (let seed = 0; seed < gray.length; seed++) {
    if (seen[seed] || gray[seed] > threshold) continue;
    let top = 0, area = 0, sx = 0, sy = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
    stack[top++] = seed;
    seen[seed] = 1;
    const push = (i) => { if (!seen[i] && gray[i] <= threshold) { seen[i] = 1; stack[top++] = i; } };
    while (top) {
      const i = stack[--top], x = i % w, y = (i - x) / w;
      area++; sx += x; sy += y;
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0) push(i - 1);
      if (x < w - 1) push(i + 1);
      if (y > 0) push(i - w);
      if (y < h - 1) push(i + w);
    }
    blobs.push({
      area, x: sx / area, y: sy / area, bw: x1 - x0 + 1, bh: y1 - y0 + 1,
      touchesEdge: x0 === 0 || y0 === 0 || x1 === w - 1 || y1 === h - 1,
    });
  }
  return blobs;
}

/** Luminosité médiane par rayon, sur les secteurs gauche et droit : les paupières masquent souvent le haut et le bas. */
function radialProfile(gray, w, h, cx, cy, limit, away) {
  const sides = [];
  if (away !== null) for (let deg = -60; deg <= 60; deg += 2) sides.push(away + (deg * Math.PI) / 180);
  else
  for (let deg = -40; deg <= 40; deg += 2) sides.push((deg * Math.PI) / 180, ((deg + 180) * Math.PI) / 180);
  const out = [];
  for (let r = 0; r < Math.min(limit, Math.max(w, h)); r++) {
    const values = sampleCircle(gray, w, h, cx, cy, r, sides);
    if (values.length < sides.length * 0.45) break;
    out.push(median(values));
  }
  return out;
}

const FULL_CIRCLE = Array.from({ length: 64 }, (_, i) => (i * Math.PI) / 32);
const ringMedian = (gray, w, h, cx, cy, r) => median(sampleCircle(gray, w, h, cx, cy, r, FULL_CIRCLE));

function sampleCircle(gray, w, h, cx, cy, r, angles) {
  const values = [];
  for (const a of angles) {
    const x = Math.round(cx + r * Math.cos(a)), y = Math.round(cy + r * Math.sin(a));
    if (x >= 0 && y >= 0 && x < w && y < h) values.push(gray[y * w + x]);
  }
  return values;
}

/** Médiane plutôt que moyenne : un reflet de flash dans la pupille ne la fausse pas. */
const median = (values) => values.sort((p, q) => p - q)[values.length >> 1] ?? 0;

function mean(values, from, to) {
  let sum = 0, n = 0;
  for (let i = Math.max(0, from); i < Math.min(values.length, to); i++) { sum += values[i]; n++; }
  return n ? sum / n : 0;
}

/** Percentiles approchés par histogramme de 256 classes ; `keep(i)` filtre les pixels pris en compte. */
export function percentiles(values, low, high, keep = () => true) {
  const bins = new Uint32Array(256);
  let n = 0;
  for (let i = 0; i < values.length; i++) if (keep(i)) { bins[Math.min(255, (values[i] * 255) | 0)]++; n++; }
  const at = (q) => {
    let acc = 0;
    for (let b = 0; b < 256; b++) { acc += bins[b]; if (acc >= q * n) return b / 255; }
    return 1;
  };
  return [at(low), at(high)];
}
