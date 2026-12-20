// Shared analysis used by My Teams, Home, Waivers, Trade and Advisor.
import { allValues } from './proj.js';
import { roster, myTeamId, ownerMap, isStarting, slotStatus, normalizePos } from './league.js';
import { replacementLevels, vor } from './value.js';
import { optimizeLineup, lineupSwaps } from './lineup.js';
import { MSG } from './messages.js';
import { fmt } from './ui.js';

const FANTASY = ['QB', 'RB', 'WR', 'TE', 'K', 'DEF'];

export function weekOf(league, db) {
  return Number(league?.league?.current_week) || db.week;
}

export function injuryKind(status) {
  const s = String(status || '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'o' || s.startsWith('out')) return 'out';
  if (s === 'ir' || s.includes('reserve') || s.startsWith('ir')) return 'ir';
  if (s === 'd' || s.startsWith('doubt')) return 'doubtful';
  if (s === 'q' || s.startsWith('quest')) return 'questionable';
  if (s.startsWith('pup')) return 'pup';
  if (s.startsWith('sus') || s === 'susp') return 'suspended';
  if (s.startsWith('nfi')) return 'pup';
  return null;
}

export const STATUS_TEXT = {
  out: 'out', ir: 'on injured reserve', doubtful: 'doubtful', questionable: 'questionable',
  pup: 'on the PUP list', suspended: 'suspended',
};

/** Roster players with matched data and projections under the league's scoring. */
export function enrichRoster(league, teamId, db, ctx) {
  const vals = allValues(db, ctx.scoring, ctx.lastWeek);
  const wk = weekOf(league, db);
  return roster(league, teamId).map((rp, i) => {
    const p = rp.pid ? db.player(rp.pid) : null;
    const v = p ? vals.get(p.id) : null;
    let positions = (Array.isArray(rp.positions) && rp.positions.length ? rp.positions : (typeof rp.positions === 'string' ? rp.positions.split(/[,/ ]+/) : []))
      .map(normalizePos).filter((x) => FANTASY.includes(x));
    if (!positions.length && p) positions = [p.pos];
    const bye = Number(rp.bye) || p?.bye || null;
    const onBye = bye === wk;
    const injury = rp.injury || p?.injury || '';
    const kind = injuryKind(injury);
    let proj = v?.week ?? 0;
    let floor = v?.floor ?? 0;
    let ceil = v?.ceil ?? 0;
    // Yahoo's status can be fresher than ours: respect "out" even if our data hasn't caught up.
    if (onBye || ['out', 'ir', 'pup', 'suspended'].includes(kind)) { proj = 0; floor = 0; ceil = 0; }
    return {
      key: String(rp.yahoo_id || rp.pid || `${teamId}-${i}`), rp, p, pid: p?.id || null,
      name: rp.name || p?.name || 'Unknown player', positions, slot: rp.slot, pos: positions[0] || p?.pos || '',
      proj, floor, ceil, ros: v?.ros ?? 0, perGame: v?.perGame ?? 0, sos: v?.sos ?? null,
      injury, injuryKind: kind, bye, onBye, nflTeam: p?.team || String(rp.nfl_team || '').toUpperCase(),
      pointsWeek: rp.points_week, pointsSeason: rp.points_season,
    };
  });
}

/** Lineup warnings for injured or bye-week starters. Returns message strings. */
export function lineupWarnings(players) {
  const out = [];
  for (const pl of players) {
    if (!isStarting(pl)) continue;
    if (pl.onBye) out.push({ player: pl, text: MSG.lineupWarning(pl.name, 'on bye') });
    else if (pl.injuryKind) out.push({ player: pl, text: MSG.lineupWarning(pl.name, STATUS_TEXT[pl.injuryKind]) });
  }
  return out;
}

/** Best lineup and the swaps to make. */
export function lineupCheck(league, db, ctx, teamId = myTeamId(league)) {
  const players = enrichRoster(league, teamId, db, ctx);
  const result = lineupSwaps(players, ctx.starters);
  const swaps = result.swaps.filter((s) => s.gain > 0.05).map((s) => ({
    ...s, text: s.outPlayer ? MSG.optimizerSwap(s.inPlayer.name, s.outPlayer.name, fmt(s.gain, 1)) : MSG.lineupEmpty(s.inPlayer.name, fmt(s.gain, 1)),
  }));
  const warnings = lineupWarnings(players);
  const empty = ctx.starters.length - players.filter(isStarting).length;
  if (empty > 0 && players.length) warnings.push({ player: null, text: MSG.lineupEmptyWarning(empty) });
  return { players, best: result.best, swaps, gain: result.gain, currentTotal: result.currentTotal, warnings };
}

/** Replacement levels for the league (rest-of-season points). */
export function leagueLevels(db, ctx) {
  const vals = allValues(db, ctx.scoring, ctx.lastWeek);
  const pool = db.players.map((p) => ({ id: p.id, pos: p.pos, value: vals.get(p.id)?.ros ?? 0 }));
  return replacementLevels(pool, ctx.slots, ctx.numTeams);
}

export function playerValue(db, ctx, levels, id) {
  const p = db.player(id);
  if (!p) return 0;
  const v = allValues(db, ctx.scoring, ctx.lastWeek).get(id);
  return vor(v?.ros ?? 0, p.pos, levels);
}

/** Team's best rest-of-season lineup strength (points per week). */
export function rosStrength(players, ctx) {
  const pool = players.filter((p) => slotStatus(p.slot) !== 'IR' || true).map((p) => ({ ...p, proj: p.perGame }));
  return optimizeLineup(pool, ctx.starters).total;
}

/**
 * Waiver wire: players on no roster in the league, ranked by rest-of-season
 * value plus how much they'd improve my lineup, with suggested FAAB bids.
 */
export function waiverList(league, db, ctx, { limit = 60, position = 'ALL' } = {}) {
  const vals = allValues(db, ctx.scoring, ctx.lastWeek);
  const owned = league ? ownerMap(league) : new Map();
  const levels = leagueLevels(db, ctx);
  const mineId = league ? myTeamId(league) : null;
  const mine = league && mineId ? enrichRoster(league, mineId, db, ctx).filter((p) => slotStatus(p.slot) !== 'IR') : [];
  const baseline = mine.length ? optimizeLineup(mine.map((p) => ({ ...p, proj: p.perGame })), ctx.starters).total : 0;
  const weeksLeft = Math.max(1, (ctx.lastWeek || 17) - db.week + 1);
  const pool = db.players
    .filter((p) => !owned.has(p.id) && (position === 'ALL' || p.pos === position))
    .map((p) => ({ p, v: vals.get(p.id) }))
    .filter((x) => x.v && x.v.ros > 0)
    .sort((a, b) => b.v.ros - a.v.ros)
    .slice(0, 160);
  const faabTotal = Number(league?.league?.faab_budget) || 0;
  const myTeam = league ? (league.teams || []).find((t) => String(t.team_id) === String(mineId)) : null;
  const faabLeft = myTeam && myTeam.faab_left !== undefined && myTeam.faab_left !== null && myTeam.faab_left !== ''
    ? Number(myTeam.faab_left) : (faabTotal || (league ? null : 100));
  const hasFaab = faabLeft !== null && !Number.isNaN(faabLeft) && (faabTotal > 0 || (myTeam && myTeam.faab_left !== undefined && myTeam.faab_left !== null));
  const rows = pool.map(({ p, v }) => {
    const value = vor(v.ros, p.pos, levels);
    let gain = 0;
    if (mine.length) {
      const withP = optimizeLineup([...mine.map((m) => ({ ...m, proj: m.perGame })), { key: `cand-${p.id}`, name: p.name, positions: [p.pos], proj: v.perGame }], ctx.starters).total;
      gain = Math.max(0, withP - baseline);
    }
    // Injured free agents help less, especially late in the season.
    const inj = injuryKind(p.injury);
    const avail = ['ir', 'pup', 'suspended'].includes(inj) ? 0.15 : inj === 'out' ? (weeksLeft <= 4 ? 0.35 : 0.6) : inj === 'doubtful' ? 0.75 : 1;
    const score = (value + gain * Math.min(weeksLeft, 4) * 1.5) * avail;
    const pct = Math.max(0, Math.min(40, Math.round((gain * 2.5 + (value / Math.max(1, weeksLeft)) * 1.5) * Math.min(1, weeksLeft / 3) * avail)));
    const bid = hasFaab ? Math.round((pct / 100) * faabLeft) : null;
    return { p, v, value, gain, score, pct, bid, need: gain > 0.5 };
  }).sort((a, b) => b.score - a.score).slice(0, limit);
  return { rows, faabLeft: hasFaab ? faabLeft : null, levels };
}

/** Value-over-replacement trade evaluation. give/get are arrays of player ids. */
export function evaluateTrade(db, ctx, give, get, { myPlayers = null } = {}) {
  const levels = leagueLevels(db, ctx);
  const vals = allValues(db, ctx.scoring, ctx.lastWeek);
  const val = (id) => playerValue(db, ctx, levels, id);
  const giveVal = give.reduce((a, id) => a + val(id), 0);
  const getVal = get.reduce((a, id) => a + val(id), 0);
  const diff = getVal - giveVal;
  const threshold = Math.max(5, 0.08 * Math.max(giveVal, getVal));
  let verdict;
  if (Math.abs(diff) <= threshold) verdict = { kind: 'fair', text: MSG.tradeFair };
  else if (diff > 0) verdict = { kind: 'win', text: MSG.tradeWin(`${fmt(diff, 1)} points`) };
  else verdict = { kind: 'lose', text: MSG.tradeLose(`${fmt(-diff, 1)} points`) };
  let lineupDelta = null;
  if (myPlayers) {
    const before = optimizeLineup(myPlayers.map((p) => ({ ...p, proj: p.perGame })), ctx.starters).total;
    const giveSet = new Set(give);
    const after = optimizeLineup([
      ...myPlayers.filter((p) => !giveSet.has(p.pid)).map((p) => ({ ...p, proj: p.perGame })),
      ...get.map((id) => ({ key: `in-${id}`, name: db.player(id)?.name, positions: [db.player(id)?.pos], proj: vals.get(id)?.perGame ?? 0 })),
    ], ctx.starters).total;
    lineupDelta = after - before;
  }
  return { giveVal, getVal, diff, threshold, verdict, val, levels, lineupDelta };
}

/** Pick the player whose value is closest to the gap, from a list of ids. */
export function balancePlayer(db, ctx, levels, candidates, gap, exclude = new Set()) {
  let best = null, bestErr = Infinity;
  for (const id of candidates) {
    if (exclude.has(id)) continue;
    const v = playerValue(db, ctx, levels, id);
    if (v <= 0) continue;
    const err = Math.abs(v - gap);
    if (err < bestErr) { bestErr = err; best = id; }
  }
  return best;
}
