import test from 'node:test';
import assert from 'node:assert/strict';
import { winChance, simulateSeason, powerRankings, letterGrade } from '../../public/js/lib/sim.js';
import { toolContext } from '../../public/js/lib/league.js';
import { mergeLeague, cleanSections, toSections, matchLeague } from '../../public/js/lib/yahoo.js';
import { exampleLeague, testDb } from '../helpers.mjs';

const league = () => {
  const lg = mergeLeague(null, cleanSections(toSections(exampleLeague()).sections));
  lg.key = 'yahoo:424242';
  matchLeague(lg, testDb());
  return lg;
};

test('win chance is 50% when even and grows with the edge', () => {
  assert.ok(Math.abs(winChance(100, 100) - 0.5) < 1e-6);
  assert.ok(winChance(120, 100) > 0.7 && winChance(120, 100) < 0.85);
  assert.ok(Math.abs(winChance(80, 100) + winChance(100, 80) - 1) < 1e-6);
});

test('playoff odds add up to the number of playoff spots', () => {
  const lg = league();
  const sim = simulateSeason(lg, testDb(), toolContext(lg), { runs: 1500 });
  assert.equal(sim.rows.length, 12);
  const playoffSum = sim.rows.reduce((a, r) => a + r.playoffPct, 0);
  const firstSum = sim.rows.reduce((a, r) => a + r.firstPct, 0);
  assert.ok(Math.abs(playoffSum - sim.spots) < 0.01, `playoff sum ${playoffSum}`);
  assert.ok(Math.abs(firstSum - 1) < 0.01, `first-place sum ${firstSum}`);
  for (const r of sim.rows) assert.ok(r.projWins >= r.wins);
});

test('power rankings give every team an all-play record', () => {
  const lg = league();
  const rows = powerRankings(lg, testDb(), toolContext(lg));
  assert.equal(rows.length, 12);
  const games = rows[0].allPlay.w + rows[0].allPlay.l + rows[0].allPlay.t;
  assert.equal(games, 14 * 11, 'all-play counts completed weeks only');
});

test('letter grades', () => {
  assert.equal(letterGrade(10), 'A+');
  assert.equal(letterGrade(0), 'B+');
  assert.equal(letterGrade(-20), 'D');
});
