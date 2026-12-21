import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildDust } from '../src/art/dust.js';
import { composeLayout, wholeLayout } from '../src/art/layout.js';

const FORMATS = ['carre', 'rectangle', 'rond'];

for (const format of FORMATS) {
  test(`duo ${format} : diagonale, léger chevauchement, rien hors du tirage`, () => {
    const { irises: [a, b], halfWidth, round, burst } = composeLayout(format, [0, 1]);
    assert.ok(a.x < 0 && a.y < 0 && b.x > 0 && b.y > 0, 'iris 1 en bas à gauche, iris 2 en haut à droite');
    assert.ok(a.r > b.r, 'composition asymétrique');
    assert.ok(burst.overlap > 0.02 && burst.overlap < 0.12, `chevauchement ${burst.overlap}`);
    for (const { x, y, r } of [a, b]) {
      if (round) assert.ok(Math.hypot(x, y) + r <= 1);
      else assert.ok(Math.abs(x) + r <= halfWidth && Math.abs(y) + r <= 1);
    }
  });
}

test('iris seul : centré, il garde l’emplacement demandé', () => {
  for (const format of FORMATS) {
    const { irises } = composeLayout(format, [1]);
    assert.equal(irises.length, 1);
    assert.deepEqual([irises[0].slot, irises[0].x, irises[0].y], [1, 0, 0]);
    assert.ok(irises[0].r < 1);
  }
});

/** Vignette unie, pour reconnaître la couleur des grains. */
const swatch = (r, g, b) => {
  const data = new Uint8ClampedArray(64 * 64 * 4);
  for (let i = 0; i < data.length; i += 4) data.set([r, g, b, 255], i);
  return { size: 64, pupilR: 0.25, data };
};

test('pigments : reproductibles, teintés par les deux iris, jamais NaN', () => {
  const layout = composeLayout('carre', [0, 1]);
  const swatches = [swatch(60, 110, 200), swatch(200, 110, 40)];
  const cloud = buildDust(layout, swatches, 4000);
  assert.deepEqual(cloud, buildDust(layout, swatches, 4000));
  for (const array of Object.values(cloud)) assert.ok(array.every(Number.isFinite));
  let blue = 0;
  for (let i = 0; i < 4000; i++) if (cloud.color[i * 3 + 2] > cloud.color[i * 3]) blue++;
  assert.ok(blue > 1600 && blue < 2400, `${blue} grains bleus sur 4000`);
});

test('pigments du duo : ils partent vers les deux coins vides, en travers de la diagonale', () => {
  const cloud = buildDust(composeLayout('carre', [0, 1]), [swatch(60, 110, 200), swatch(200, 110, 40)], 4000);
  let up = 0, down = 0, off = 0;
  for (let i = 0; i < 4000; i++) {
    const dx = cloud.drift[i * 2], dy = cloud.drift[i * 2 + 1];
    if (Math.hypot(dx, dy) < 0.25) continue;
    const across = (dy - dx) / Math.SQRT2, along = (dx + dy) / Math.SQRT2;
    if (Math.abs(across) < Math.abs(along)) off++;
    else if (across > 0) up++;
    else down++;
  }
  assert.ok(up > 300 && down > 300, `haut gauche ${up}, bas droite ${down}`);
  assert.ok(off < (up + down) * 0.25, `${off} grains hors direction`);
});

test('photo de duo : entière dans le format, iris dans le disque en rond', () => {
  for (const format of FORMATS) for (const aspect of [0.7, 1, 1.5, 2.2]) {
    const { irises: [{ r }], halfWidth, round } = wholeLayout(format, 2, { aspect, reach: 1.1 });
    const w = aspect >= 1 ? r : r * aspect, h = aspect >= 1 ? r / aspect : r;
    if (round) assert.ok(1.1 * r <= 1);
    else assert.ok(w <= halfWidth + 1e-9 && h <= 1 + 1e-9 && (w > halfWidth - 1e-9 || h > 1 - 1e-9), `${format} ${aspect} : ${w} × ${h}`);
  }
});
