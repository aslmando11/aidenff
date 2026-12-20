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

test('short stat keys parse', () => {
  const { values } = parseStatValues({ rec: 0.5, pass_yd: 0.04, pass_td: 4, rush_yd: 0.1, rec_td: 6, fum_lost: -2 });
  assert.equal(values.rec, 0.5);
  assert.equal(values.pass_td, 4);
  assert.ok(Math.abs(values.pass_yds - 0.04) < 1e-9);
  assert.ok(Math.abs(values.rush_yds - 0.1) < 1e-9);
  assert.equal(values.fum_lost, -2);
});

test('a long list of short stat keys maps without zero entries wiping values', () => {
  // A real league's full scoring list in short-key form (from Sleeper's public sample league).
  const sc = {"sack":1,"qb_hit":0,"fgm_40_49":4,"bonus_rec_yd_100":0,"bonus_rush_yd_100":0,"pass_int":-2,"pts_allow_0":10,"bonus_pass_yd_400":0,"pass_2pt":2,"blk_kick_ret_yd":0,"st_td":6,"sack_yd":0,"pr_td":0,"rec_td":6,"tkl_ast":0,"fgm_30_39":3,"kr_td":0,"xpmiss":-1,"rush_td":6,"fg_ret_yd":0,"idp_tkl":0,"fgm":0,"idp_blk":0,"rec_2pt":2,"int_ret_yd":0,"idp_tkl_solo":0,"pass_att":0,"st_fum_rec":1,"ff":1,"idp_int":0,"fgmiss_30_39":-1,"rec":1,"idp_safe":0,"pts_allow_14_20":1,"def_2pt":0,"fgm_0_19":3,"int":2,"def_st_fum_rec":0,"fum_lost":-2,"pts_allow_1_6":7,"kr_yd":0,"fgmiss_20_29":-1,"rush_att":0,"st_tkl_solo":0,"idp_sack":0,"fgm_20_29":3,"pts_allow_21_27":0,"bonus_pass_yd_300":0,"xpm":1,"pass_sack":0,"fgmiss_0_19":-1,"pass_cmp":0,"tkl_loss":0,"rush_2pt":2,"def_pass_def":0,"fum_rec":2,"idp_pass_def":0,"bonus_rec_yd_200":0,"def_st_td":0,"tkl":0,"fgm_50p":5,"def_td":6,"idp_fum_rec":0,"bonus_rush_yd_200":0,"safe":2,"pass_yd":0.04,"blk_kick":2,"pass_td":6,"tkl_solo":0,"rush_yd":0.1,"pr_yd":0,"fum":0,"pts_allow_28_34":-1,"pts_allow_35p":-4,"rec_yd":0.1,"fum_ret_yd":0,"def_st_ff":0,"pts_allow_7_13":4,"idp_ff":0,"st_ff":1,"idp_tkl_ast":0};
  const { values } = parseStatValues(sc);
  assert.equal(values.def_sack, 1, 'sack');
  assert.equal(values.def_fr, 2, 'fumble recovery');
  assert.equal(values.def_block, 2, 'blocked kick');
  assert.equal(values.def_int, 2);
  assert.equal(values.pass_int, -2);
  assert.equal(values.pass_td, 6);
  assert.equal(values.fg_30_39, 3, 'fgm: 0 does not wipe the 30-39 value');
  assert.equal(values.fg_50p, 5);
  assert.equal(values.pa_0, 10);
  assert.equal(values.pat_made, 1);
  assert.equal(values.pat_miss, -1);
});

test('"points per made field goal" adds to every distance', () => {
  const { values } = parseStatValues({ fgm: 3, fgm_50p: 2 });
  assert.equal(values.fg_0_19, 3);
  assert.equal(values.fg_50p, 5);
});
