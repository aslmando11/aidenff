// Standings, playoff odds (Monte Carlo over the real schedule), power
// rankings and draft grades for an imported league.
import { regularSeasonEnd, myTeamId, isStarting } from './league.js';
import { enrichRoster } from './analysis.js';
import { optimizeLineup } from './lineup.js';
import { allValues } from './proj.js';
import { points } from './scoring.js';

export function letterGrade(pct) {
  if (pct >= 8) return 'A+'; if (pct >= 5) return 'A'; if (pct >= 2.5) return 'A-'; if (pct >= 0) return 'B+';
  if (pct >= -2.5) return 'B'; if (pct >= -5) return 'B-'; if (pct >= -8) return 'C+'; if (pct >= -11) return 'C'; return 'D';
}

const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

/** Final (completed) matchups: weeks before the current week with both scores. */
function completed(league, currentWeek) {
  return (league.matchups || []).filter((m) => m.week < currentWeek && num(m.score_a) !== null && num(m.score_b) !== null);
}

/** Expected weekly points of each team's best lineup (rest of season). */
export function teamStrengths(league, db, ctx) {
  const out = new Map();
  for (const t of league.teams || []) {
    const players = enrichRoster(league, t.team_id, db, ctx).filter((p) => p.pid && !['out', 'ir', 'pup', 'suspended'].includes(p.injuryKind));
    const best = optimizeLineup(players.map((p) => ({ ...p, proj: p.perGame })), ctx.starters);
    out.set(String(t.team_id), best.total);
  }
  return out;
}

function playoffTeamCount(league) {
  const explicit = num(league.league?.playoff_teams);
  if (explicit) return explicit;
  const k = (league.league?.playoff_weeks || []).length;
  const n = (league.teams || []).length || 12;
  const guess = k <= 1 ? 2 : k === 2 ? 4 : k === 3 ? 6 : 8;
  return Math.min(guess, n);
}

/** Pairings for a future week: real ones if known, else the round-robin cycle. */
function pairingsFor(league, week, teamIds) {
  const real = (league.matchups || []).filter((m) => m.week === week);
  if (real.length) return real.map((m) => [String(m.team_a), String(m.team_b)]);
  const cycle = teamIds.length - 1 + (teamIds.length % 2);
  for (let w = week - cycle; w >= 1; w -= cycle) {
    const prior = (league.matchups || []).filter((m) => m.week === w);
    if (prior.length) return prior.map((m) => [String(m.team_a), String(m.team_b)]);
  }
  return null;
}

function randn() {
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/**
 * Simulates the rest of the regular season.
 * Returns { rows: [{ team_id, name, wins, losses, ties, pf, projWins, playoffPct, firstPct, seed }], spots, weeksLeft, guessed }.
 */
export function simulateSeason(league, db, ctx, { runs = 5000 } = {}) {
  const teams = (league.teams || []).map((t) => ({ ...t, team_id: String(t.team_id) }));
  const ids = teams.map((t) => t.team_id);
  const current = Number(league.league?.current_week) || db.week;
  const regEnd = regularSeasonEnd(league);
  const strength = teamStrengths(league, db, ctx);
  const done = completed(league, current);
  const base = new Map(ids.map((id) => [id, { w: 0, l: 0, t: 0, pf: 0 }]));
  if (done.length) {
    for (const m of done) {
      const a = base.get(String(m.team_a)), b = base.get(String(m.team_b));
      if (!a || !b) continue;
      const sa = num(m.score_a), sb = num(m.score_b);
      a.pf += sa; b.pf += sb;
      if (sa > sb) { a.w++; b.l++; } else if (sb > sa) { b.w++; a.l++; } else { a.t++; b.t++; }
    }
  } else {
    // No matchup history: start from the standings as Yahoo shows them.
    for (const t of teams) Object.assign(base.get(t.team_id), { w: num(t.wins) || 0, l: num(t.losses) || 0, t: num(t.ties) || 0, pf: num(t.points_for) || 0 });
  }
  const weeks = [];
  let guessed = false;
  for (let w = current; w <= regEnd; w++) {
    const pairs = pairingsFor(league, w, ids);
    if (!pairs) continue;
    if (!(league.matchups || []).some((m) => m.week === w)) guessed = true;
    const live = new Map();
    for (const m of (league.matchups || []).filter((x) => x.week === w)) {
      live.set(String(m.team_a), { score: num(m.score_a) || 0, proj: num(m.projected_a) });
      live.set(String(m.team_b), { score: num(m.score_b) || 0, proj: num(m.projected_b) });
    }
    weeks.push({ w, pairs, live: w === current ? live : new Map() });
  }
  const spots = playoffTeamCount(league);
  const tally = new Map(ids.map((id) => [id, { wins: 0, playoff: 0, first: 0, seedSum: 0 }]));
  const SD = 24;
  for (let r = 0; r < runs; r++) {
    const rec = new Map(ids.map((id) => { const b = base.get(id); return [id, { w: b.w + b.t / 2, pf: b.pf }]; }));
    for (const wk of weeks) {
      for (const [a, b] of wk.pairs) {
        const score = (id) => {
          const mean = strength.get(id) || 100;
          const lv = wk.live.get(id);
          if (lv) {
            const projTotal = lv.proj !== null && lv.proj !== undefined ? lv.proj : mean;
            const remaining = Math.max(0, projTotal - lv.score);
            return lv.score + Math.max(0, remaining + randn() * SD * Math.sqrt(Math.min(1, remaining / Math.max(mean, 1))));
          }
          return mean + randn() * SD;
        };
        const sa = score(a), sb = score(b);
        const ra = rec.get(a), rb = rec.get(b);
        if (!ra || !rb) continue;
        ra.pf += sa; rb.pf += sb;
        if (sa > sb) ra.w += 1; else if (sb > sa) rb.w += 1; else { ra.w += 0.5; rb.w += 0.5; }
      }
    }
    const order = ids.slice().sort((x, y) => (rec.get(y).w - rec.get(x).w) || (rec.get(y).pf - rec.get(x).pf));
    order.forEach((id, i) => {
      const t = tally.get(id);
      t.wins += rec.get(id).w;
      t.seedSum += i + 1;
      if (i < spots) t.playoff += 1;
      if (i === 0) t.first += 1;
    });
  }
  const rows = teams.map((t) => {
    const b = base.get(t.team_id), y = tally.get(t.team_id);
    return {
      team_id: t.team_id, name: t.name, manager: t.manager, wins: b.w, losses: b.l, ties: b.t, pf: b.pf,
      projWins: y.wins / runs, playoffPct: y.playoff / runs, firstPct: y.first / runs, seed: y.seedSum / runs,
      strength: strength.get(t.team_id) || 0, yahooRank: num(t.rank),
    };
  }).sort((a, b) => a.seed - b.seed);
  return { rows, spots, weeksLeft: weeks.length, guessed, regEnd };
}

/** All-play records, points for, and rest-of-season strength combined into a power ranking. */
export function powerRankings(league, db, ctx) {
  const current = Number(league.league?.current_week) || db.week;
  const done = completed(league, current);
  const byWeek = new Map();
  for (const m of done) {
    if (!byWeek.has(m.week)) byWeek.set(m.week, []);
    byWeek.get(m.week).push([String(m.team_a), num(m.score_a)], [String(m.team_b), num(m.score_b)]);
  }
  const ap = new Map();
  for (const scores of byWeek.values()) {
    for (const [id, s] of scores) {
      const rec = ap.get(id) || { w: 0, l: 0, t: 0 };
      for (const [id2, s2] of scores) {
        if (id2 === id) continue;
        if (s > s2) rec.w++; else if (s < s2) rec.l++; else rec.t++;
      }
      ap.set(id, rec);
    }
  }
  const strength = teamStrengths(league, db, ctx);
  const teams = (league.teams || []).map((t) => {
    const id = String(t.team_id);
    const rec = ap.get(id) || { w: 0, l: 0, t: 0 };
    const games = rec.w + rec.l + rec.t;
    const pf = done.reduce((a, m) => a + (String(m.team_a) === id ? num(m.score_a) : String(m.team_b) === id ? num(m.score_b) : 0), 0) || num(t.points_for) || 0;
    return { team_id: id, name: t.name, allPlay: rec, allPlayPct: games ? (rec.w + rec.t / 2) / games : 0.5, pf, strength: strength.get(id) || 0 };
  });
  const norm = (key) => {
    const vals = teams.map((t) => t[key]);
    const lo = Math.min(...vals), hi = Math.max(...vals);
    return (v) => (hi > lo ? (v - lo) / (hi - lo) : 0.5);
  };
  const nA = norm('allPlayPct'), nP = norm('pf'), nS = norm('strength');
  for (const t of teams) t.score = 0.4 * nA(t.allPlayPct) + 0.2 * nP(t.pf) + 0.4 * nS(t.strength);
  return teams.sort((a, b) => b.score - a.score);
}

/** Draft grades: each pick's season points so far plus rest-of-season projection. */
export function draftGrades(league, db, ctx, weekly) {
  const picks = league.draft || [];
  if (!picks.length) return [];
  const vals = allValues(db, ctx.scoring, ctx.lastWeek);
  const valueOf = (pid) => {
    if (!pid) return 0;
    const rows = weekly.players?.[pid] || [];
    const season = rows.reduce((a, r) => a + points(r.s, ctx.scoring.values), 0);
    return season + (vals.get(pid)?.ros || 0);
  };
  const byTeam = new Map();
  for (const pk of picks) {
    const id = String(pk.team_id);
    if (!byTeam.has(id)) byTeam.set(id, []);
    byTeam.get(id).push({ ...pk, value: valueOf(pk.pid) });
  }
  // Expected value at each pick number (smoothed), to find steals and reaches.
  const sorted = picks.map((pk) => valueOf(pk.pid)).sort((a, b) => b - a);
  const expectedAt = (overall) => {
    const i = Math.max(0, Math.min(sorted.length - 1, overall - 1));
    const lo = Math.max(0, i - 3), hi = Math.min(sorted.length, i + 4);
    return sorted.slice(lo, hi).reduce((a, b) => a + b, 0) / (hi - lo);
  };
  const teamName = (id) => (league.teams || []).find((t) => String(t.team_id) === id)?.name || `Team ${id}`;
  const rows = [...byTeam.entries()].map(([id, list]) => {
    const total = list.reduce((a, p) => a + p.value, 0);
    let best = null, worst = null;
    for (const p of list) {
      p.overall = Number(p.pick) || 0;
      p.delta = p.value - expectedAt(p.overall);
      if (!best || p.delta > best.delta) best = p;
      if (!worst || p.delta < worst.delta) worst = p;
    }
    return { team_id: id, name: teamName(id), total, best, worst, picks: list };
  });
  const avg = rows.reduce((a, r) => a + r.total, 0) / rows.length;
  for (const r of rows) { r.pct = avg ? ((r.total - avg) / avg) * 100 : 0; r.grade = letterGrade(r.pct / 1.5); }
  return rows.sort((a, b) => b.total - a.total);
}

export function myRecord(league) {
  const id = myTeamId(league);
  return (league.teams || []).find((t) => String(t.team_id) === id) || null;
}

/** Approximate chance that a projected total beats another (normal model). */
export function winChance(myProj, oppProj, sd = 25) {
  const z = (myProj - oppProj) / (sd * Math.SQRT2);
  // erf approximation (Abramowitz-Stegun 7.1.26)
  const t = 1 / (1 + 0.3275911 * Math.abs(z));
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
  return 0.5 * (1 + (z >= 0 ? y : -y));
}

/** This week's matchup for my team: live scores, the source's projections and ours. */
export function currentMatchup(league, db, ctx, week) {
  const mine = myTeamId(league);
  if (!mine) return null;
  const m = (league.matchups || []).find((x) => Number(x.week) === Number(week) && (String(x.team_a) === mine || String(x.team_b) === mine));
  if (!m) return null;
  const iAmA = String(m.team_a) === mine;
  const oppId = String(iAmA ? m.team_b : m.team_a);
  const teamOf = (id) => (league.teams || []).find((t) => String(t.team_id) === id) || { team_id: id, name: `Team ${id}` };
  const starting = (id) => enrichRoster(league, id, db, ctx).filter(isStarting).reduce((a, p) => a + p.proj, 0);
  const myScore = num(iAmA ? m.score_a : m.score_b) ?? 0;
  const oppScore = num(iAmA ? m.score_b : m.score_a) ?? 0;
  const srcMy = num(iAmA ? m.projected_a : m.projected_b);
  const srcOpp = num(iAmA ? m.projected_b : m.projected_a);
  const ourMy = starting(mine);
  const ourOpp = starting(oppId);
  const pMy = srcMy ?? Math.max(myScore, ourMy);
  const pOpp = srcOpp ?? Math.max(oppScore, ourOpp);
  return {
    week: Number(week), me: teamOf(mine), opp: teamOf(oppId), myScore, oppScore, srcMy, srcOpp, ourMy, ourOpp,
    winP: winChance(pMy, pOpp), status: m.status || '',
  };
}
