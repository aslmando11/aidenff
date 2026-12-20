// Yahoo import: forgiving JSON reading, validation against the league format
// (schema/yahoo-league.schema.json), merging re-syncs in place, and matching
// Yahoo players to AidenFF's player database.
import { normName } from './data.js';
import { normalizePos } from './league.js';

export const SECTIONS = ['league', 'teams', 'rosters', 'matchups', 'transactions', 'draft', 'rankings'];
const ARRAY_SECTIONS = new Set(['teams', 'rosters', 'matchups', 'transactions', 'draft', 'rankings']);

/** Pulls a JSON value out of pasted text (code fences, extra words, trailing commas, smart quotes). */
export function extractJSON(text) {
  let s = String(text || '').trim();
  if (!s) return { error: 'empty' };
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  const tryParse = (t) => { try { return { value: JSON.parse(t) }; } catch (e) { return { error: e.message }; } };
  let r = tryParse(s);
  if (!r.error) return r;
  // Trim to the outermost object or array.
  const first = s.search(/[[{]/);
  const lastObj = Math.max(s.lastIndexOf('}'), s.lastIndexOf(']'));
  if (first >= 0 && lastObj > first) s = s.slice(first, lastObj + 1);
  const repaired = s
    .replace(/[\u201c\u201d]/g, '"').replace(/[\u2018\u2019]/g, "'")
    .replace(/,\s*([}\]])/g, '$1');
  r = tryParse(repaired);
  if (!r.error) return r;
  // "rosters": [...] pasted without the outer braces.
  if (/^\s*"[a-z_]+"\s*:/.test(repaired)) {
    const r2 = tryParse(`{${repaired}}`);
    if (!r2.error) return r2;
  }
  return r;
}

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

/**
 * Turns parsed JSON into sections. `hint` is the section name when the text
 * came from one section's box. Returns { sections: {name: value}, errors: [] }.
 */
export function toSections(value, hint = null) {
  const out = {};
  const errors = [];
  if (hint) {
    let v = value;
    if (isObj(v) && v[hint] !== undefined) v = v[hint];
    else if (isObj(v) && hint !== 'league' && SECTIONS.some((s) => v[s] !== undefined)) {
      // A whole league pasted into a section box: take everything.
      return toSections(value, null);
    }
    if (ARRAY_SECTIONS.has(hint) && isObj(v)) v = [v];
    out[hint] = v;
  } else if (Array.isArray(value)) {
    errors.push('top');
  } else if (isObj(value)) {
    const root = isObj(value.data) && SECTIONS.some((s) => value.data[s] !== undefined) ? value.data : value;
    for (const s of SECTIONS) if (root[s] !== undefined && root[s] !== null) out[s] = root[s];
    // A bare league object (league fields at the top level).
    if (!Object.keys(out).length && (root.league_id || root.name) && (root.scoring_format || root.roster_slots || root.num_teams)) out.league = root;
  }
  for (const [s, v] of Object.entries(out)) {
    if (s === 'league' && !isObj(v)) errors.push(s);
    if (ARRAY_SECTIONS.has(s)) {
      if (isObj(v)) out[s] = [v];
      else if (!Array.isArray(v)) errors.push(s);
    }
  }
  if (!Object.keys(out).length) errors.push('top');
  return { sections: out, errors };
}

/** Light validation of each section's rows; drops rows that are clearly not data. */
export function cleanSections(sec) {
  const c = { ...sec };
  const str = (v) => (v === null || v === undefined ? '' : String(v).trim());
  if (c.league) {
    const L = { ...c.league };
    if (L.league_id !== undefined) L.league_id = str(L.league_id);
    if (L.my_team_id !== undefined && L.my_team_id !== null) L.my_team_id = str(L.my_team_id);
    for (const k of ['season', 'current_week', 'num_teams', 'faab_budget']) if (L[k] !== undefined && L[k] !== null && L[k] !== '') L[k] = Number(String(L[k]).replace(/[^0-9.]/g, '')) || L[k];
    if (typeof L.playoff_weeks === 'string') L.playoff_weeks = (L.playoff_weeks.match(/\d+/g) || []).map(Number);
    if (Array.isArray(L.playoff_weeks) && L.playoff_weeks.length === 2 && L.playoff_weeks[1] - L.playoff_weeks[0] > 1) {
      const [a, b] = L.playoff_weeks.map(Number);
      L.playoff_weeks = Array.from({ length: b - a + 1 }, (_, i) => a + i); // "15-17"
    }
    c.league = L;
  }
  if (c.teams) c.teams = c.teams.filter(isObj).filter((t) => t.team_id !== undefined || t.name).map((t, i) => ({ ...t, team_id: str(t.team_id ?? t.id ?? i + 1) }));
  if (c.rosters) {
    c.rosters = c.rosters.filter(isObj).map((r) => ({
      ...r,
      team_id: str(r.team_id ?? r.id),
      players: (Array.isArray(r.players) ? r.players : []).filter(isObj).map((p) => ({
        ...p,
        yahoo_id: str(p.yahoo_id ?? p.player_id ?? p.id),
        positions: Array.isArray(p.positions) ? p.positions.map(str) : str(p.positions ?? p.position).split(/[,/ ]+/).filter(Boolean),
      })),
    })).filter((r) => r.team_id);
  }
  if (c.matchups) c.matchups = c.matchups.filter(isObj).filter((m) => m.team_a !== undefined && m.team_b !== undefined).map((m) => ({ ...m, week: Number(m.week) || 0, team_a: str(m.team_a), team_b: str(m.team_b) }));
  if (c.transactions) c.transactions = c.transactions.filter(isObj).map((t) => ({ ...t, team_id: str(t.team_id), yahoo_id: str(t.yahoo_id) }));
  if (c.draft) c.draft = c.draft.filter(isObj).map((d) => ({ ...d, team_id: str(d.team_id), yahoo_id: str(d.yahoo_id) }));
  if (c.rankings) {
    c.rankings = c.rankings.filter(isObj).map((r) => ({
      ...r,
      view: normView(r.view),
      position: normalizePos(r.position || ''),
      rank: Number(r.rank) || 0,
      yahoo_id: str(r.yahoo_id),
      owner_team_id: /free|^fa$|^w$|waiver|^$/i.test(str(r.owner_team_id)) ? '' : str(r.owner_team_id),
    })).filter((r) => r.rank > 0);
  }
  return c;
}

function normView(v) {
  const s = String(v || '').toLowerCase();
  if (s.includes('week')) return 'week_projected';
  if (s.includes('actual') || s.includes('season_')) return s.includes('ros') ? 'ros_projected' : 'season_actual';
  return 'ros_projected';
}

/** Build or update a league from sections. Missing sections keep their old values. */
export function mergeLeague(existing, sec) {
  const lg = existing ? structuredClone(existing) : { source: 'yahoo', league: {}, teams: [], rosters: [], matchups: [], transactions: [], draft: [], rankings: [], matches: {} };
  if (sec.league) lg.league = { ...lg.league, ...dropEmpty(sec.league) };
  for (const s of ['teams', 'rosters', 'transactions', 'draft']) if (sec[s]) lg[s] = sec[s];
  if (sec.matchups) {
    // Quick sync sends only this week's matchup: keep earlier weeks.
    const weeks = new Set(sec.matchups.map((m) => m.week));
    lg.matchups = [...(lg.matchups || []).filter((m) => !weeks.has(m.week)), ...sec.matchups].sort((a, b) => a.week - b.week);
  }
  if (sec.rankings) {
    const views = new Set(sec.rankings.map((r) => r.view));
    lg.rankings = [...(lg.rankings || []).filter((r) => !views.has(r.view)), ...sec.rankings];
  }
  if (!lg.league.num_teams && lg.teams.length) lg.league.num_teams = lg.teams.length;
  if (!lg.league.current_week && lg.matchups.length) lg.league.current_week = Math.max(...lg.matchups.map((m) => m.week));
  lg.source = 'yahoo';
  lg.matches = lg.matches || {};
  return lg;
}

function dropEmpty(o) {
  const r = {};
  for (const [k, v] of Object.entries(o)) if (v !== null && v !== undefined && v !== '') r[k] = v;
  return r;
}

// Player matching ------------------------------------------------------------
const TEAM_FIX = { JAC: 'JAX', LAR: 'LA', WSH: 'WAS', WAS: 'WAS', OAK: 'LV', SD: 'LAC', STL: 'LA', ARZ: 'ARI', BLT: 'BAL', CLV: 'CLE', HST: 'HOU', GNB: 'GB', KAN: 'KC', NWE: 'NE', NOR: 'NO', SFO: 'SF', TAM: 'TB', LVR: 'LV' };
export function normTeam(t) {
  const s = String(t || '').trim().toUpperCase().replace(/[^A-Z]/g, '');
  return TEAM_FIX[s] || s;
}

const DEF_CITY = {
  arizona: 'ARI', atlanta: 'ATL', baltimore: 'BAL', buffalo: 'BUF', carolina: 'CAR', chicago: 'CHI', cincinnati: 'CIN', cleveland: 'CLE',
  dallas: 'DAL', denver: 'DEN', detroit: 'DET', 'green bay': 'GB', houston: 'HOU', indianapolis: 'IND', jacksonville: 'JAX', 'kansas city': 'KC',
  'las vegas': 'LV', miami: 'MIA', minnesota: 'MIN', 'new england': 'NE', 'new orleans': 'NO', philadelphia: 'PHI', pittsburgh: 'PIT',
  seattle: 'SEA', 'san francisco': 'SF', 'tampa bay': 'TB', tennessee: 'TEN', washington: 'WAS',
};

export function matchKey(p) {
  if (p.yahoo_id) return `y:${p.yahoo_id}`;
  return `n:${normName(p.name || p.player)}|${normTeam(p.nfl_team)}`;
}

/** Find the AidenFF player for one Yahoo player row. Returns a player or null. */
export function findPlayer(db, row, manual = {}) {
  const key = matchKey(row);
  if (manual[key]) return db.player(manual[key]);
  const yid = String(row.yahoo_id || '').trim();
  if (yid && db.byYahoo.get(yid)) return db.byYahoo.get(yid);
  const name = row.name || row.player || '';
  const team = normTeam(row.nfl_team);
  const positions = (Array.isArray(row.positions) ? row.positions : [row.positions ?? row.position]).filter(Boolean).map(normalizePos);
  // Team defenses: "Arizona", "Arizona Cardinals", "ARI", "Arizona D/ST".
  if (positions.includes('DEF') || /\b(d\/st|dst|defense)\b/i.test(name)) {
    const lower = name.toLowerCase().replace(/\s*(d\/st|dst|defense|def)\s*$/i, '').trim();
    let code = team && db.player(`DEF-${team}`) ? team : null;
    if (!code) code = Object.entries(DEF_CITY).find(([city]) => lower.startsWith(city))?.[1] || null;
    if (!code && /new york|los angeles/.test(lower)) {
      const nick = lower.split(' ').pop();
      code = { giants: 'NYG', jets: 'NYJ', rams: 'LA', chargers: 'LAC' }[nick] || null;
    }
    if (code && db.player(`DEF-${code}`)) return db.player(`DEF-${code}`);
  }
  const n = normName(name);
  if (!n) return null;
  let cands = db.byName.get(n) || [];
  if (!cands.length) {
    // "Kenneth Walker" vs "Kenneth Walker III", "D.J." vs "DJ", nicknames by last name + team.
    const parts = n.split(' ');
    const last = parts[parts.length - 1];
    cands = db.players.filter((p) => p.norm === n || (p.norm.split(' ').pop() === last && p.team === team && (p.norm[0] === n[0])));
  }
  if (cands.length > 1 && team) {
    const byTeam = cands.filter((p) => p.team === team);
    if (byTeam.length) cands = byTeam;
  }
  if (cands.length > 1 && positions.length) {
    const byPos = cands.filter((p) => positions.includes(p.pos));
    if (byPos.length) cands = byPos;
  }
  if (cands.length === 1) return cands[0];
  if (cands.length > 1) {
    // Prefer the player with a projection (the active one).
    const active = cands.filter((p) => db.proj[p.id]);
    if (active.length === 1) return active[0];
  }
  return null;
}

/** Sets pid on every player row. Returns { unmatched: [{key, row, team_id}] } for rosters. */
export function matchLeague(lg, db) {
  const manual = lg.matches || {};
  const unmatched = [];
  const seen = new Set();
  for (const r of lg.rosters || []) {
    for (const p of r.players || []) {
      const hit = findPlayer(db, p, manual);
      p.pid = hit ? hit.id : null;
      if (!hit) {
        const key = matchKey(p);
        if (!seen.has(key)) { seen.add(key); unmatched.push({ key, row: p, team_id: r.team_id }); }
      }
    }
  }
  for (const list of [lg.transactions || [], lg.draft || [], lg.rankings || []]) {
    for (const row of list) {
      const hit = findPlayer(db, { ...row, name: row.name || row.player }, manual);
      row.pid = hit ? hit.id : null;
    }
  }
  return { unmatched };
}

export function importCounts(lg, unmatched) {
  const players = (lg.rosters || []).reduce((a, r) => a + (r.players || []).length, 0);
  const weeks = new Set((lg.matchups || []).map((m) => m.week)).size;
  const ranked = new Set((lg.rankings || []).filter((r) => r.pid).map((r) => r.pid)).size;
  return { teams: (lg.teams || []).length, players, weeks, ranked, unmatched: unmatched.length };
}

/** Sections a complete league should have but this one doesn't. */
export function missingSections(lg) {
  const missing = [];
  if (!lg.league?.league_id) missing.push('league');
  if (!(lg.teams || []).length) missing.push('teams');
  if (!(lg.rosters || []).length) missing.push('rosters');
  if (!(lg.matchups || []).length) missing.push('matchups');
  if (!(lg.transactions || []).length) missing.push('transactions');
  if (!(lg.draft || []).length) missing.push('draft');
  if (!(lg.rankings || []).length) missing.push('rankings');
  return missing;
}
