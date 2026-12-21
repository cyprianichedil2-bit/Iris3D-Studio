import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CATALOG, quote } from '../src/catalog.js';

test('prix de base sans option', () => {
  assert.equal(quote({ size: 20, shape: 'carre', frame: 'aucun', finish: 'mat' }).total, 49);
});

test('les options suivent le coefficient de taille et le total est la somme des lignes', () => {
  const { lines, total } = quote({ size: 50, shape: 'rond', frame: 'bois', finish: 'acrylique' });
  assert.deepEqual(lines.map((l) => l.price), [139, 33, 86, 99]);
  assert.equal(total, 357);
});

test('toutes les combinaisons donnent un prix entier positif', () => {
  for (const size in CATALOG.size) for (const shape in CATALOG.shape) for (const frame in CATALOG.frame) for (const finish in CATALOG.finish) {
    const { total } = quote({ size, shape, frame, finish });
    assert.ok(Number.isInteger(total) && total > 0);
  }
});
