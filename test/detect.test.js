import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findPair, findPupil, measureRadii } from '../src/iris/detect.js';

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

/** Réunit deux yeux schématiques sur un même fond. */
function twoEyes(a, b, around) {
  const w = 480, h = 360;
  const [ga, gb] = [a, b].map((o) => eye({ w, h, around, ...o }));
  return ga.map((v, i) => (Math.hypot((i % w) - b.x, Math.floor(i / w) - b.y) <= b.iris ? gb[i] : v));
}

for (const [name, around] of [['fond noir', 0], ['blanc de l’œil', 0.9]]) {
  test(`deux iris dans une photo, ${name} : chacun retrouvé, le plus à gauche d’abord`, () => {
    const a = { x: 150, y: 220, pupil: 26, iris: 90 }, b = { x: 315, y: 125, pupil: 24, iris: 80 };
    const pair = findPair(twoEyes(a, b, around), 480, 360);
    assert.ok(pair, 'paire introuvable');
    pair.forEach((found, i) => {
      const o = [a, b][i];
      near(found.x, o.x, 3, 'x');
      near(found.y, o.y, 3, 'y');
      near(found.pupil, o.pupil, 3, 'pupille');
      near(found.iris, o.iris, 8, 'iris');
    });
  });
}

test('un iris seul n’est jamais pris pour une paire, même avec une crypte sombre', () => {
  assert.equal(findPair(eye({}), 320, 240), null);
  const gray = eye({ pupil: 30, iris: 100 });
  for (let i = 0; i < gray.length; i++) if (Math.hypot((i % 320) - 222, Math.floor(i / 320) - 120) < 14) gray[i] = 0.04;
  assert.equal(findPair(gray, 320, 240), null);
});

test('duo dont les iris se chevauchent : le voisin ne gonfle pas les rayons', () => {
  const a = { x: 160, y: 215, pupil: 26, iris: 105 }, b = { x: 310, y: 115, pupil: 24, iris: 90 };
  const pair = findPair(twoEyes(a, b, 0), 480, 360);
  assert.ok(pair, 'paire introuvable');
  near(pair[0].iris, a.iris, 6, 'iris 1');
  near(pair[1].iris, b.iris, 6, 'iris 2');
});
