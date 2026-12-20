import test from 'node:test';
import assert from 'node:assert/strict';
import { assign, optimizeLineup, lineupSwaps } from '../../public/js/lib/lineup.js';

const starters = [
  { code: 'QB', label: 'QB' }, { code: 'RB', label: 'RB' }, { code: 'RB', label: 'RB' },
  { code: 'WR', label: 'WR' }, { code: 'WR', label: 'WR' }, { code: 'TE', label: 'TE' }, { code: 'W/R/T', label: 'FLEX' },
];
const P = (key, pos, proj, slot = 'BN') => ({ key, name: key, positions: [pos], proj, slot });

test('Hungarian assignment matches brute force on random matrices', () => {
  const perms = (n) => (n === 0 ? [[]] : perms(n - 1).flatMap((p) => Array.from({ length: n }, (_, i) => [...p.slice(0, i), n - 1, ...p.slice(i)])));
  for (let t = 0; t < 30; t++) {
    const n = 2 + (t % 4);
    const w = Array.from({ length: n }, () => Array.from({ length: n }, () => Math.round(Math.random() * 50)));
    const got = assign(w).reduce((a, j, i) => a + w[i][j], 0);
    const best = Math.max(...perms(n).map((p) => p.reduce((a, j, i) => a + w[i][j], 0)));
    assert.equal(got, best);
  }
});

test('optimizer fills flex with the best leftover player', () => {
  const players = [P('qb', 'QB', 20), P('rb1', 'RB', 18), P('rb2', 'RB', 15), P('rb3', 'RB', 14), P('wr1', 'WR', 16), P('wr2', 'WR', 12), P('wr3', 'WR', 9), P('te', 'TE', 8)];
  const { lineup, total } = optimizeLineup(players, starters);
  assert.equal(lineup.find((x) => x.slot.code === 'W/R/T').player.key, 'rb3');
  assert.equal(Math.round(total), 20 + 18 + 15 + 16 + 12 + 8 + 14);
});

test('swaps list the bench player to start and who to sit', () => {
  const players = [P('qb', 'QB', 20, 'QB'), P('rb1', 'RB', 18, 'RB'), P('rb2', 'RB', 6, 'RB'), P('rb3', 'RB', 14), P('wr1', 'WR', 16, 'WR'), P('wr2', 'WR', 12, 'WR'), P('te', 'TE', 8, 'TE'), P('wr3', 'WR', 9, 'W/R/T')];
  const { swaps, gain } = lineupSwaps(players, starters);
  assert.equal(swaps.length, 1);
  assert.equal(swaps[0].inPlayer.key, 'rb3');
  assert.equal(swaps[0].outPlayer.key, 'rb2');
  assert.equal(Math.round(gain), 8);
});

test('an empty starting slot becomes a swap with no one to sit', () => {
  const players = [P('qb', 'QB', 20, 'QB'), P('rb1', 'RB', 18, 'RB'), P('rb2', 'RB', 10, 'RB'), P('wr1', 'WR', 16, 'WR'), P('wr2', 'WR', 12, 'WR'), P('te', 'TE', 8, 'TE'), P('wr3', 'WR', 9)];
  const { swaps } = lineupSwaps(players, starters);
  assert.equal(swaps.length, 1);
  assert.equal(swaps[0].outPlayer, null);
  assert.equal(swaps[0].inPlayer.key, 'wr3');
});
