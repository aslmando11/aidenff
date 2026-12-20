import test from 'node:test';
import assert from 'node:assert/strict';
import { parseStatValues, leagueScoring, points, formatScoring } from '../../public/js/lib/scoring.js';
import { exampleLeague } from '../helpers.mjs';

test('Yahoo-style nested stat values map to internal stats', () => {
  const { values, unknown } = parseStatValues(exampleLeague().league.stat_values);
  assert.equal(values.rec, 1);
  assert.equal(values.pass_td, 4);
  assert.equal(values.rush_td, 6);
  assert.ok(Math.abs(values.pass_yds - 0.04) < 1e-9, 'passing yards per yard');
  assert.ok(Math.abs(values.rush_yds - 0.1) < 1e-9, 'rushing yards per yard');
  assert.ok(values.pass_int < 0, 'interceptions cost points');
  assert.equal(values.pa_0, 10, 'defense points-allowed tiers');
  assert.ok(unknown.length <= 2, `unexpected unknown stats: ${unknown}`);
});

test('array and "1 point per 25 yards" shapes parse', () => {
  const { values } = parseStatValues([{ stat: 'Passing Yards', value: '1 point per 25 yards' }, { name: 'Receptions', points: 0.5 }]);
  assert.ok(Math.abs(values.pass_yds - 0.04) < 1e-9);
  assert.equal(values.rec, 0.5);
});

test('league format is detected from scoring', () => {
  assert.equal(leagueScoring(exampleLeague()).format, 'PPR');
  assert.equal(leagueScoring({ league: { stat_values: { Receptions: 0.5 } } }).format, 'HALF');
  assert.equal(leagueScoring({ league: {} }, 'STD').format, 'STD');
});

test('points follow the scoring values', () => {
  const line = { rec: 5, rec_yds: 60, rec_td: 1 };
  assert.equal(Math.round(points(line, formatScoring('PPR').values) * 10) / 10, 17);
  assert.equal(Math.round(points(line, formatScoring('HALF').values) * 10) / 10, 14.5);
  assert.equal(Math.round(points(line, formatScoring('STD').values) * 10) / 10, 12);
});

test('Sleeper scoring keys parse', () => {
  const { values } = parseStatValues({ rec: 0.5, pass_yd: 0.04, pass_td: 4, rush_yd: 0.1, rec_td: 6, fum_lost: -2 });
  assert.equal(values.rec, 0.5);
  assert.equal(values.pass_td, 4);
  assert.ok(Math.abs(values.pass_yds - 0.04) < 1e-9);
  assert.ok(Math.abs(values.rush_yds - 0.1) < 1e-9);
  assert.equal(values.fum_lost, -2);
});
