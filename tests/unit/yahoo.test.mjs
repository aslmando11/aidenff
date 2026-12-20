import test from 'node:test';
import assert from 'node:assert/strict';
import { extractJSON, toSections, cleanSections, mergeLeague, matchLeague, importCounts, missingSections, findPlayer } from '../../public/js/lib/yahoo.js';
import { exampleLeague, testDb } from '../helpers.mjs';

test('extractJSON copes with chat formatting', () => {
  assert.deepEqual(extractJSON('Here you go:\n```json\n{"a": 1}\n```\nDone!').value, { a: 1 });
  assert.deepEqual(extractJSON('{\u201ca\u201d: \u201cx\u201d, "b": [1, 2,],}').value, { a: 'x', b: [1, 2] });
  assert.ok(extractJSON('not json at all').error);
  assert.equal(extractJSON('').error, 'empty');
  assert.deepEqual(extractJSON('"teams": [{"team_id": 1}]').value, { teams: [{ team_id: 1 }] });
});

test('toSections accepts a whole league or a single section', () => {
  const ex = exampleLeague();
  const whole = toSections(ex);
  assert.deepEqual(whole.errors, []);
  assert.equal(whole.sections.teams.length, 12);
  const one = toSections(ex.teams, 'teams');
  assert.equal(one.sections.teams.length, 12);
  const wrapped = toSections({ rosters: ex.rosters }, 'rosters');
  assert.equal(wrapped.sections.rosters.length, 12);
});

test('cleanSections normalizes ids, numbers and playoff weeks', () => {
  const sec = cleanSections({
    league: { league_id: 123, playoff_weeks: '15-17', current_week: '14', num_teams: '10' },
    rankings: [{ view: 'Projected, rest of season', rank: '3', position: 'wr', owner_team_id: 'Free Agent' }],
  });
  assert.equal(sec.league.league_id, '123');
  assert.deepEqual(sec.league.playoff_weeks, [15, 16, 17]);
  assert.equal(sec.league.current_week, 14);
  assert.equal(sec.rankings[0].rank, 3);
  assert.equal(sec.rankings[0].position, 'WR');
  assert.equal(sec.rankings[0].owner_team_id, '');
  assert.equal(sec.rankings[0].view, 'ros_projected');
});

test('re-sync merges in place: missing sections kept, matchups replaced by week', () => {
  const ex = exampleLeague();
  const first = mergeLeague(null, cleanSections(toSections(ex).sections));
  const quick = cleanSections(toSections({
    league: { league_id: ex.league.league_id, current_week: 15 },
    matchups: ex.matchups.filter((m) => m.week === 15).map((m) => ({ ...m, score_a: 99 })),
  }).sections);
  const merged = mergeLeague(first, quick);
  assert.equal(merged.transactions.length, ex.transactions.length);
  assert.equal(merged.draft.length, ex.draft.length);
  assert.equal(merged.matchups.length, ex.matchups.length, 'no duplicate matchups');
  assert.ok(merged.matchups.filter((m) => m.week === 15).every((m) => m.score_a === 99));
  assert.equal(merged.league.name, ex.league.name, 'league fields not in the quick sync are kept');
});

test('example league players match, except the made-up one', () => {
  const db = testDb();
  const lg = mergeLeague(null, cleanSections(toSections(exampleLeague()).sections));
  const { unmatched } = matchLeague(lg, db);
  assert.deepEqual(unmatched.map((u) => u.row.name), ['Jordan Example']);
  const counts = importCounts(lg, unmatched);
  assert.equal(counts.teams, 12);
  assert.equal(counts.weeks, 15);
  assert.ok(counts.ranked > 200);
  assert.deepEqual(missingSections(lg), []);
  // A manual fix is remembered.
  lg.matches = { [unmatched[0].key]: db.players.find((p) => p.pos === 'WR').id };
  assert.equal(matchLeague(lg, db).unmatched.length, 0);
});

test('defenses match by city and names match without suffixes', () => {
  const db = testDb();
  assert.equal(findPlayer(db, { name: 'Minnesota', positions: ['DEF'] })?.id, 'DEF-MIN');
  assert.equal(findPlayer(db, { name: 'New York Jets', positions: ['DEF'] })?.id, 'DEF-NYJ');
  const withSuffix = db.players.find((p) => /\b(Jr\.|II|III)$/.test(p.name) && p.team && db.proj[p.id]);
  if (withSuffix) {
    const bare = withSuffix.name.replace(/\s+(Jr\.|II|III)$/, '');
    assert.equal(findPlayer(db, { name: bare, nfl_team: withSuffix.team, positions: [withSuffix.pos] })?.id, withSuffix.id);
  }
});
