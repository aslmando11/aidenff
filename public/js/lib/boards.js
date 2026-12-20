// Ranking boards shared by Rankings and Mock Draft.
import { allValues } from './proj.js';
import { store } from './store.js';
import { listLeagues } from './league.js';
import { auth } from './auth.js';
import { formatLabel, normalizeFormat } from './scoring.js';

export const SOURCES = [
  { id: 'proj', label: 'My projections' },
  { id: 'yahoo_week', label: 'Yahoo PPR – this week' },
  { id: 'yahoo_ros', label: 'Yahoo PPR – rest of season' },
  { id: 'adp', label: 'Sleeper ADP' },
  { id: 'custom', label: 'My custom ranks' },
];

export const POSITIONS = ['QB', 'RB', 'WR', 'TE', 'K', 'DEF'];

const YAHOO_VIEW = { yahoo_week: 'week_projected', yahoo_ros: 'ros_projected' };

/** Yahoo's rankings are only shown inside a logged-in account, never on public pages. */
export function yahooRanksVisible() {
  return !!auth.user;
}

/** "Yahoo PPR – this week", using the Yahoo league's real scoring format. */
export function sourceLabel(id, league) {
  const base = SOURCES.find((s) => s.id === id)?.label || id;
  if (!id.startsWith('yahoo')) return base;
  const lg = yahooRankLeague(league, { ignoreLogin: true });
  const fmt = lg?.league?.scoring_format ? formatLabel(normalizeFormat(lg.league.scoring_format)) : 'PPR';
  return base.replace('PPR', fmt);
}

/** The Yahoo league whose private rankings to use (the given one if it has rankings). */
export function yahooRankLeague(preferred, { ignoreLogin = false } = {}) {
  if (!ignoreLogin && !yahooRanksVisible()) return null;
  if (preferred?.source === 'yahoo' && preferred.rankings?.length) return preferred;
  return listLeagues().find((l) => l.source === 'yahoo' && Array.isArray(l.rankings) && l.rankings.length) || null;
}

/** pid -> { rank, position } for one Yahoo view. */
export function yahooRankMap(league, view) {
  const m = new Map();
  if (!league) return m;
  for (const r of league.rankings || []) {
    if (r.view !== view || !r.pid) continue;
    const prev = m.get(r.pid);
    const rank = Number(r.rank);
    if (!prev || rank < prev.rank) m.set(r.pid, { rank, position: r.position });
  }
  return m;
}

/** pid -> { adp, rank } using Sleeper ADP for the format (falls back to Sleeper's search rank). */
export function adpMap(db, format = 'PPR') {
  const list = [];
  for (const p of db.players) {
    const a = p.adp?.[format] ?? p.adp?.PPR;
    if (a && a < 500) list.push({ id: p.id, adp: a });
  }
  let kind = 'adp';
  if (!list.length) {
    kind = 'search_rank';
    for (const p of db.players) if (p.search_rank) list.push({ id: p.id, adp: p.search_rank });
  }
  list.sort((a, b) => a.adp - b.adp);
  const m = new Map();
  list.forEach((x, i) => m.set(x.id, { adp: x.adp, rank: i + 1 }));
  m.kind = list.length ? kind : null;
  return m;
}

function modeValue(v, mode) {
  if (!v) return 0;
  if (mode === 'week') return v.week;
  if (mode === 'dynasty') return v.dynasty;
  return v.ros;
}

/**
 * Builds an ordered board for a source.
 * Returns { rows: [{ p, value }], available, message, league }.
 */
export function buildBoard(db, ctx, { source = 'proj', mode = 'ros', league = null, listId = null } = {}) {
  const vals = allValues(db, ctx.scoring, ctx.lastWeek);
  const val = (p) => modeValue(vals.get(p.id), mode);
  if (source === 'proj') {
    const rows = db.players.map((p) => ({ p, value: val(p) })).filter((r) => r.value > 0.05);
    rows.sort((a, b) => b.value - a.value);
    return { rows, available: true };
  }
  if (source === 'yahoo_week' || source === 'yahoo_ros') {
    if (!yahooRanksVisible()) return { rows: [], available: false, message: 'Log in to see Yahoo\'s rankings. They are shown only inside your own account.' };
    const lg = yahooRankLeague(league);
    if (!lg) return { rows: [], available: false, message: 'Import your Yahoo league (with its Rankings section) to see Yahoo\'s rankings here. They stay private to your account.' };
    const view = YAHOO_VIEW[source];
    const yr = yahooRankMap(lg, view);
    if (!yr.size) return { rows: [], available: false, league: lg, message: 'Your Yahoo import has no rankings for this view yet. Paste the Rankings section on the Yahoo import page.' };
    // Yahoo ranks by position. To blend positions into one list, each player
    // takes the projected value of the player at the same position rank in
    // AidenFF's own list.
    const vmode = source === 'yahoo_week' ? 'week' : 'ros';
    const ladder = {};
    for (const pos of POSITIONS) {
      ladder[pos] = db.players.filter((p) => p.pos === pos).map((p) => modeValue(vals.get(p.id), vmode)).sort((a, b) => b - a);
    }
    const rows = [];
    for (const [pid, r] of yr) {
      const p = db.player(pid);
      if (!p) continue;
      const lad = ladder[p.pos] || [];
      const blended = lad[Math.min(lad.length - 1, Math.max(0, r.rank - 1))] ?? 0;
      rows.push({ p, value: modeValue(vals.get(p.id), vmode), sortValue: blended - r.rank * 1e-6, yahooRank: r.rank });
    }
    rows.sort((a, b) => b.sortValue - a.sortValue);
    return { rows, available: true, league: lg };
  }
  if (source === 'adp') {
    const am = adpMap(db, ctx.scoring.format);
    if (!am.size) return { rows: [], available: false, message: 'Sleeper ADP isn\'t in the data right now. It comes back after the next data update.' };
    const rows = [...am].map(([id, a]) => ({ p: db.player(id), value: val(db.player(id)), adp: a.adp })).filter((r) => r.p);
    return { rows, available: true, note: am.kind === 'search_rank' ? 'ADP missing, so this uses Sleeper\'s overall player rank.' : '' };
  }
  if (source === 'custom') {
    const lists = store.get().rankLists;
    const list = lists[listId] || lists[store.get().activeRankList] || Object.values(lists)[0];
    if (!list) return { rows: [], available: false, message: 'You have no custom ranks yet. Pick any source, drag players into your order, then save.' };
    const seen = new Set();
    const rows = [];
    for (const id of list.ids || []) {
      const p = db.player(id);
      if (!p || seen.has(id)) continue;
      seen.add(id);
      rows.push({ p, value: val(p) });
    }
    return { rows, available: true, list };
  }
  return { rows: [], available: false, message: 'Unknown source.' };
}
