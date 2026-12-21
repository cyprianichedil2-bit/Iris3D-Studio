import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dimensions, FINISHES, FORMATS, FRAMES, quote, SIZES } from '../src/catalog.js';

const base = { format: 'carre', size: 20, finish: 'papier', frame: 'aucun' };

test('de 49 € à 249 € selon la taille et la finition', () => {
  const totals = SIZES.flatMap((size) => Object.keys(FINISHES).map((finish) => quote({ ...base, size, finish }).total));
  assert.equal(Math.min(...totals), 49);
  assert.equal(Math.max(...totals), 249);
});

test('le prix monte avec la taille et avec la gamme', () => {
  const grid = Object.values(FINISHES).map((f) => f.prices);
  for (const prices of grid) assert.ok(prices.length === SIZES.length && prices.every((p, i) => !i || p > prices[i - 1]));
  for (let i = 1; i < grid.length; i++) assert.ok(grid[i].every((p, j) => p > grid[i - 1][j]));
});

test('le total est la somme des lignes affichées, pour toutes les combinaisons', () => {
  for (const format in FORMATS) for (const size of SIZES) for (const finish in FINISHES) for (const frame in FRAMES) {
    const { lines, total } = quote({ format, size, finish, frame });
    assert.equal(total, lines.reduce((sum, l) => sum + l.price, 0));
    assert.ok(Number.isInteger(total) && total >= 49);
    assert.equal(lines.some((l) => l.label === 'Sans cadre'), false);
  }
});

test('dimensions affichées', () => {
  assert.equal(dimensions('carre', 80), '80 × 80 cm');
  assert.equal(dimensions('rectangle', 30), '45 × 30 cm');
  assert.equal(dimensions('rond', 50), 'Ø 50 cm');
});
