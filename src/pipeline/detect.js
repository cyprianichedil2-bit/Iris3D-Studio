/**
 * Localise la pupille et l'iris dans une image en niveaux de gris (Float32Array, 0 = noir, 1 = blanc).
 * Fonctions pures, sans DOM : testables dans Node.
 */

/** Cherche la tache sombre, ronde, détachée du bord et bien contrastée. Renvoie null si rien ne convient. */
export function findPupil(gray, w, h) {
  const min = Math.min(w, h);
  const [lo, hi] = percentiles(gray, 0.01, 0.95);
  let best = null;

  // Plusieurs seuils : le bon dépend de l'exposition et de la couleur de l'iris.
  for (const k of [0.06, 0.1, 0.15, 0.2, 0.27, 0.35]) {
    for (const blob of darkBlobs(gray, w, h, lo + k * (hi - lo))) {
      const r = Math.sqrt(blob.area / Math.PI);
      if (blob.touchesEdge || r < 0.03 * min || r > 0.35 * min) continue;
      const fill = blob.area / ((Math.PI / 4) * blob.bw * blob.bh); // 1 pour un disque
      const round = Math.min(fill, 1 / fill) * (Math.min(blob.bw, blob.bh) / Math.max(blob.bw, blob.bh));
      const central = 1 - Math.hypot(blob.x - w / 2, blob.y - h / 2) / Math.hypot(w, h);
      const contrast = ringMedian(gray, w, h, blob.x, blob.y, r * 1.35) - ringMedian(gray, w, h, blob.x, blob.y, r * 0.6);
      const score = round * central * Math.min(1, r / (0.08 * min)) * Math.min(1, Math.max(0, contrast) * 6);
      // Un œil foncé forme aussi une tache ronde autour de sa pupille : on garde la plus intérieure.
      if (best && r > best.r * 1.5 && Math.hypot(blob.x - best.x, blob.y - best.y) < r) continue;
      if (score > (best?.score ?? 0.3)) best = { x: blob.x, y: blob.y, r, score };
    }
  }
  return best;
}

/** Mesure les rayons pupille et iris autour d'un centre donné (détecté ou cliqué par l'utilisateur). */
export function measureRadii(gray, w, h, cx, cy, pupilHint) {
  const min = Math.min(w, h);
  const profile = radialProfile(gray, w, h, cx, cy);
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
function radialProfile(gray, w, h, cx, cy) {
  const sides = [];
  for (let deg = -40; deg <= 40; deg += 2) sides.push((deg * Math.PI) / 180, ((deg + 180) * Math.PI) / 180);
  const out = [];
  for (let r = 0; r < Math.max(w, h); r++) {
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
