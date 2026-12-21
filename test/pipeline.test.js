import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findPupil, measureRadii } from '../src/pipeline/detect.js';
import { buildHeight, buildNormals, downsample, extractDetail } from '../src/pipeline/relief.js';

/** Œil schématique : fibres radiales, reflet de flash dans la pupille, blanc de l'œil ou fond noir autour. */
function eye({ w = 320, h = 240, x = 160, y = 120, pupil = 30, iris = 90, around = 0.9, tone = 0.45 }) {
  const gray = new Float32Array(w * h);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const r = Math.hypot(i - x, j - y), a = Math.atan2(j - y, i - x);
      let v = tone + tone * 0.3 * Math.sin(a * 40);
      if (r > iris) v = around;
      if (r < pupil) v = 0.03;
      if (Math.hypot(i - x + pupil * 0.4, j - y + pupil * 0.4) < pupil * 0.18) v = 1;
      gray[j * w + i] = v;
    }
  }
  return gray;
}

const near = (actual, expected, tolerance, label) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label} : ${actual}, attendu ${expected} ± ${tolerance}`);

for (const [name, options] of Object.entries({
  'iris clair décentré, blanc de l’œil autour': { x: 190, y: 105 },
  'iris foncé': { tone: 0.16 },
  'iris détouré sur fond noir': { around: 0 },
})) {
  test(`détection : ${name}`, () => {
    const o = { x: 160, y: 120, pupil: 30, iris: 90, ...options };
    const gray = eye(o);
    const found = findPupil(gray, 320, 240);
    assert.ok(found, 'pupille introuvable');
    near(found.x, o.x, 3, 'x');
    near(found.y, o.y, 3, 'y');
    for (const hint of [found.r, undefined]) {
      const radii = measureRadii(gray, 320, 240, o.x, o.y, hint);
      near(radii.pupil, o.pupil, 3, 'rayon pupille');
      near(radii.iris, o.iris, 4, 'rayon iris');
    }
  });
}

test('détection : aucune pupille dans une image unie ou un dégradé', () => {
  assert.equal(findPupil(new Float32Array(320 * 240).fill(0.5), 320, 240), null);
  assert.equal(findPupil(Float32Array.from({ length: 320 * 240 }, (_, i) => (i % 320) / 320), 320, 240), null);
});

test('relief : pupille et bord au niveau zéro, fibres claires au-dessus des sombres', () => {
  const size = 256;
  const gray = eye({ w: size, h: size, x: 127.5, y: 127.5, pupil: 38, iris: 128 });
  const height = buildHeight(extractDetail(gray, size, 0.3), { contrast: 2, smoothing: 1 });
  const at = (r, a) => height[Math.round(127.5 + r * Math.sin(a)) * size + Math.round(127.5 + r * Math.cos(a))];
  assert.ok(height.every((v) => v >= 0 && v <= 1), 'hauteur hors de 0..1');
  assert.ok(at(0, 0) < 0.02 && at(127, 0) < 0.05);
  const bright = Math.PI / 80, dark = (3 * Math.PI) / 80; // sin(40a) = 1 puis -1
  assert.ok(at(75, bright) > at(75, dark) + 0.15, `${at(75, bright)} vs ${at(75, dark)}`);
});

test('relief : une image unie ne produit ni NaN ni fausses fibres', () => {
  const size = 128;
  const height = buildHeight(extractDetail(new Float32Array(size * size).fill(0.5), size, 0), { contrast: 3, smoothing: 0 });
  assert.ok(height.every(Number.isFinite));
  near(height[64 * size + 84], height[84 * size + 64], 0.001, 'même rayon, même hauteur');
});

test('normales : une pente montant vers la droite penche vers la gauche', () => {
  const size = 8;
  const ramp = Float32Array.from({ length: 64 }, (_, i) => (i % size) / size);
  const n = buildNormals(ramp, size, 1);
  const i = (4 * size + 4) * 4;
  assert.ok(n[i] < 100);
  near(n[i + 1], 127, 1, 'y');
});

test('réduction par moyenne', () => {
  assert.deepEqual([...downsample(Float32Array.from([0, 1, 1, 0]), 2, 2)], [0.5]);
});
