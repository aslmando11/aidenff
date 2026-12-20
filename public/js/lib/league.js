// Helpers for working with an imported league (Yahoo, Sleeper or ESPN — all
// stored in the same shape as schema/yahoo-league.schema.json).
import { store } from './store.js';
import { leagueScoring, formatScoring, formatLabel } from './scoring.js';
import { esc } from './ui.js';

const SOURCE_NAMES = { yahoo: 'Yahoo', sleeper: 'Sleeper', espn: 'ESPN' };
export const sourceName = (s) => SOURCE_NAMES[s] || s;

export function listLeagues() {
  return store.leagues().sort((a, b) => {
    if ((a.source === 'yahoo') !== (b.source === 'yahoo')) return a.source === 'yahoo' ? -1 : 1;
    return (b.syncedAt || 0) - (a.syncedAt || 0);
  });
}

export function defaultLeague() {
  const st = store.get();
  return store.getLeague(st.activeLeague) || listLeagues()[0] || null;
}

export function leagueName(lg) {
  return lg?.league?.name || `${sourceName(lg?.source)} league ${lg?.league?.league_id ?? ''}`;
}

/** <select> of leagues. Defaults to the active (Yahoo) league. */
export function leaguePickerHTML(id, selectedKey, { includeNone = true, label = 'League' } = {}) {
  const leagues = listLeagues();
  const sel = selectedKey === undefined ? defaultLeague()?.key ?? '' : selectedKey ?? '';
  const opts = leagues.map((l) => `<option value="${esc(l.key)}" ${l.key === sel ? 'selected' : ''}>${esc(leagueName(l))} (${esc(sourceName(l.source))})</option>`);
  if (includeNone) opts.push(`<option value="" ${!sel ? 'selected' : ''}>No league – use my scoring setting</option>`);
  return `<div class="field"><label for="${esc(id)}">${esc(label)}</label><select id="${esc(id)}">${opts.join('')}</select></div>`;
}

// Roster slots -------------------------------------------------------------
const SLOT_ALIASES = {
  'W/R/T': 'FLEX', 'WR/RB/TE': 'FLEX', 'RB/WR/TE': 'FLEX', 'W/R/TE': 'FLEX', FLEX: 'FLEX', 'RB/WR/TE FLEX': 'FLEX',
  'W/R': 'WR/RB', 'R/W': 'WR/RB', 'RB/WR': 'WR/RB', 'WR/RB': 'WR/RB',
  'W/T': 'WR/TE', 'WR/TE': 'WR/TE', REC_FLEX: 'WR/TE',
  'Q/W/R/T': 'SUPERFLEX', SUPER_FLEX: 'SUPERFLEX', SUPERFLEX: 'SUPERFLEX', 'SUPER FLEX': 'SUPERFLEX', OP: 'SUPERFLEX', 'QB/RB/WR/TE': 'SUPERFLEX',
  'D/ST': 'DEF', DST: 'DEF', DEF: 'DEF', 'D': 'DEF', DEFENSE: 'DEF',
  BN: 'BN', BENCH: 'BN', BE: 'BN', IR: 'IR', 'IR+': 'IR', RES: 'IR', RESERVE: 'IR', TAXI: 'TAXI', NA: 'IR',
  QB: 'QB', RB: 'RB', WR: 'WR', TE: 'TE', K: 'K', PK: 'K',
};
const ELIGIBLE = {
  QB: ['QB'], RB: ['RB'], WR: ['WR'], TE: ['TE'], K: ['K'], DEF: ['DEF'],
  FLEX: ['RB', 'WR', 'TE'], 'WR/RB': ['WR', 'RB'], 'WR/TE': ['WR', 'TE'], SUPERFLEX: ['QB', 'RB', 'WR', 'TE'],
};

export function normalizeSlot(raw) {
  const s = String(raw ?? '').trim().toUpperCase();
  if (!s) return 'BN';
  return SLOT_ALIASES[s] || SLOT_ALIASES[s.replace(/\s+/g, '')] || s;
}

export function normalizePos(raw) {
  const s = String(raw ?? '').trim().toUpperCase();
  if (['D/ST', 'DST', 'DEF', 'D', 'DEFENSE'].includes(s)) return 'DEF';
  if (s === 'PK') return 'K';
  return s;
}

export function slotEligible(slot, positions) {
  const allowed = ELIGIBLE[normalizeSlot(slot)];
  if (!allowed) return false;
  return (positions || []).some((p) => allowed.includes(normalizePos(p)));
}

export const DEFAULT_SLOTS = [
  { slot: 'QB', count: 1 }, { slot: 'WR', count: 2 }, { slot: 'RB', count: 2 }, { slot: 'TE', count: 1 },
  { slot: 'W/R/T', count: 1 }, { slot: 'K', count: 1 }, { slot: 'DEF', count: 1 }, { slot: 'BN', count: 6 }, { slot: 'IR', count: 1 },
];

/** Accepts ["QB","WR",...], [{slot,count}], [{position,count}] or {QB:1,...}. */
export function rosterSlots(league) {
  const raw = league?.league?.roster_slots;
  let list = [];
  if (Array.isArray(raw) && raw.length) {
    for (const item of raw) {
      if (typeof item === 'string') list.push({ slot: item, count: 1 });
      else if (item && typeof item === 'object') {
        const slot = item.slot || item.position || item.name || item.pos;
        const count = Number(item.count ?? item.num ?? item.number ?? 1) || 1;
        if (slot) list.push({ slot, count });
      }
    }
  } else if (raw && typeof raw === 'object') {
    for (const [slot, count] of Object.entries(raw)) list.push({ slot, count: Number(count) || 0 });
  }
  if (!list.length) list = DEFAULT_SLOTS.map((s) => ({ ...s }));
  // Merge duplicates while keeping first-seen order.
  const merged = new Map();
  for (const s of list) {
    const code = normalizeSlot(s.slot);
    const prev = merged.get(code);
    if (prev) prev.count += s.count;
    else merged.set(code, { slot: s.slot, code, count: s.count });
  }
  return [...merged.values()];
}

/** Expanded starting slots, e.g. [{code:'QB',label:'QB'}, {code:'FLEX',label:'W/R/T'}, …]. */
export function starterSlots(slots) {
  const out = [];
  for (const s of slots) {
    if (['BN', 'IR', 'TAXI'].includes(s.code) || !ELIGIBLE[s.code]) continue;
    for (let i = 0; i < s.count; i++) out.push({ code: s.code, label: s.slot });
  }
  return out;
}

export function slotStatus(raw) {
  const s = String(raw ?? '').trim().toUpperCase();
  if (!s || s === 'BN' || s === 'BENCH' || s === 'BE') return 'BN';
  if (s.startsWith('IR') || s === 'RES' || s === 'RESERVE' || s === 'NA' || s === 'INJURED RESERVE') return 'IR';
  if (s === 'TAXI') return 'TAXI';
  if (s === 'STARTER' || s === 'START' || s === 'STARTING' || s === 'ACTIVE') return 'START';
  return normalizeSlot(s);
}
export const isStarting = (p) => !['BN', 'IR', 'TAXI'].includes(slotStatus(p.slot));

// Teams and rosters ---------------------------------------------------------
export function myTeamId(league) {
  const id = league?.league?.my_team_id;
  if (id !== undefined && id !== null && id !== '') return String(id);
  const mine = (league?.teams || []).find((t) => t.is_mine || t.mine);
  return mine ? String(mine.team_id) : null;
}

export function team(league, teamId) {
  return (league?.teams || []).find((t) => String(t.team_id) === String(teamId)) || null;
}

export function teamName(league, teamId) {
  return team(league, teamId)?.name || `Team ${teamId}`;
}

export function roster(league, teamId) {
  const r = (league?.rosters || []).find((x) => String(x.team_id) === String(teamId));
  return r ? r.players || [] : [];
}

/** Map of matched player id -> team_id for everyone rostered in the league. */
export function ownerMap(league) {
  const m = new Map();
  for (const r of league?.rosters || []) for (const p of r.players || []) if (p.pid) m.set(p.pid, String(r.team_id));
  return m;
}

export function lastWeekOf(league) {
  const pw = (league?.league?.playoff_weeks || []).map(Number).filter(Boolean);
  return pw.length ? Math.max(...pw) : 17;
}

export function regularSeasonEnd(league) {
  const pw = (league?.league?.playoff_weeks || []).map(Number).filter(Boolean);
  return pw.length ? Math.min(...pw) - 1 : 14;
}

export function numTeams(league) {
  return Number(league?.league?.num_teams) || (league?.teams || []).length || 12;
}

/** Scoring + slot context for any tool. Without a league, uses the Settings format. */
export function toolContext(league, formatOverride) {
  const fmt = formatOverride || store.get().settings.scoring || 'PPR';
  if (!league) {
    const slots = DEFAULT_SLOTS.map((s) => ({ ...s, code: normalizeSlot(s.slot) }));
    return { league: null, scoring: formatScoring(fmt), slots, starters: starterSlots(slots), numTeams: 12, lastWeek: 17, formatName: formatLabel(fmt) };
  }
  const slots = rosterSlots(league);
  return {
    league,
    scoring: leagueScoring(league, fmt),
    slots,
    starters: starterSlots(slots),
    numTeams: numTeams(league),
    lastWeek: lastWeekOf(league),
    formatName: leagueScoring(league, fmt).label,
  };
}

export function staleDays(league) {
  if (!league?.syncedAt) return null;
  return (Date.now() - league.syncedAt) / 86400000;
}
