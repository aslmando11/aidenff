import test from 'node:test';
import assert from 'node:assert/strict';
import { ckmeansBreaks, autoTierBreaks } from '../../public/js/lib/tiers.js';

test('ckmeans splits obvious groups', () => {
  assert.deepEqual(ckmeansBreaks([20, 19.5, 19, 12, 11.8, 11, 5, 4.5], 3), [3, 6]);
});

test('auto tiers are sorted, inside the list, and scale with its size', () => {
  const values = Array.from({ length: 60 }, (_, i) => 300 - i * 4 - (i % 7 === 0 ? 15 : 0));
  const breaks = autoTierBreaks(values);
  assert.ok(breaks.length >= 2 && breaks.length <= 13, `got ${breaks.length} breaks`);
  for (let i = 1; i < breaks.length; i++) assert.ok(breaks[i] > breaks[i - 1]);
  assert.ok(breaks.every((b) => b > 0 && b < values.length));
});

test('auto tiers handle tiny lists', () => {
  assert.deepEqual(autoTierBreaks([]), []);
  assert.deepEqual(autoTierBreaks([5]), []);
});
