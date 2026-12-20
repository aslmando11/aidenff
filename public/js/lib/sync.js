// Keeps localStorage and the user's Supabase account in step.
// All writes go through small SQL functions (see supabase/schema.sql) so each
// league is saved in one transaction and re-syncs replace rows in place.
import { store, leagueKey } from './store.js';
import { auth } from './auth.js';
import { MSG } from './messages.js';
import { toast, debounce } from './ui.js';

let pushing = false;
let pushAgain = false;
let lastError = null;

export function syncStatus() {
  return { pushing, lastError };
}

// League object <-> database payload ---------------------------------------
export function leagueToPayload(lg) {
  const L = lg.league || {};
  const rosterRows = [];
  for (const r of lg.rosters || []) {
    for (const p of r.players || []) rosterRows.push({ ...p, team_id: r.team_id });
  }
  return {
    source: lg.source,
    external_id: String(L.league_id),
    name: L.name || '',
    season: L.season || null,
    current_week: L.current_week || null,
    scoring_format: L.scoring_format || null,
    my_team_id: L.my_team_id != null ? String(L.my_team_id) : null,
    settings: {
      stat_values: L.stat_values || {},
      roster_slots: L.roster_slots || [],
      num_teams: L.num_teams || null,
      faab_budget: L.faab_budget ?? null,
      trade_deadline: L.trade_deadline || null,
      playoff_weeks: L.playoff_weeks || [],
      extra: lg.extra || {},
    },
    draft: lg.draft || [],
    matches: lg.matches || {},
    synced_at: lg.syncedAt ? new Date(lg.syncedAt).toISOString() : new Date().toISOString(),
    teams: lg.teams || [],
    rosters: rosterRows,
    matchups: lg.matchups || [],
    transactions: lg.transactions || [],
    rankings: lg.rankings || [],
  };
}

export function payloadToLeague(row) {
  const s = row.settings || {};
  const byTeam = new Map();
  for (const p of row.rosters || []) {
    const tid = String(p.team_id);
    if (!byTeam.has(tid)) byTeam.set(tid, []);
    const { team_id, ...rest } = p;
    byTeam.set(tid, [...byTeam.get(tid), rest]);
  }
  const lg = {
    source: row.source,
    league: {
      league_id: row.external_id,
      name: row.name,
      season: row.season,
      current_week: row.current_week,
      scoring_format: row.scoring_format,
      stat_values: s.stat_values || {},
      roster_slots: s.roster_slots || [],
      num_teams: s.num_teams,
      faab_budget: s.faab_budget,
      trade_deadline: s.trade_deadline,
      playoff_weeks: s.playoff_weeks || [],
      my_team_id: row.my_team_id,
    },
    teams: row.teams || [],
    rosters: [...byTeam.entries()].map(([team_id, players]) => ({ team_id, players })),
    matchups: row.matchups || [],
    transactions: row.transactions || [],
    draft: row.draft || [],
    rankings: row.rankings || [],
    matches: row.matches || {},
    extra: s.extra || {},
    syncedAt: row.synced_at ? new Date(row.synced_at).getTime() : Date.now(),
  };
  lg.key = leagueKey(lg.source, lg.league.league_id);
  return lg;
}

// Push / pull ----------------------------------------------------------------
export async function pushDirty() {
  const u = auth.user;
  if (!u || !auth.isConfigured()) return;
  if (pushing) { pushAgain = true; return; }
  pushing = true;
  try {
    const st = store.get();
    const d = st.dirty;
    for (const key of Object.keys(d.leagues)) {
      const lg = st.leagues[key];
      if (!lg) { delete d.leagues[key]; continue; }
      await auth.rpc('save_league', { p: leagueToPayload(lg) });
      store.update((s) => {
        delete s.dirty.leagues[key];
        if (s.leagues[key]) s.leagues[key]._owner = u.id;
      }, { kind: 'sync' });
    }
    for (const [key, info] of Object.entries(d.deletedLeagues)) {
      await auth.rpc('delete_league', { p_source: info.source, p_external_id: String(info.external_id) });
      store.update((s) => { delete s.dirty.deletedLeagues[key]; }, { kind: 'sync' });
    }
    for (const id of Object.keys(d.rankLists)) {
      const list = st.rankLists[id];
      if (!list) { delete d.rankLists[id]; continue; }
      const { _owner, ...data } = list;
      await auth.rpc('save_rank_list', { p_list_id: id, p_name: list.name || 'My ranks', p_data: data });
      store.update((s) => {
        delete s.dirty.rankLists[id];
        if (s.rankLists[id]) s.rankLists[id]._owner = u.id;
      }, { kind: 'sync' });
    }
    for (const id of Object.keys(d.deletedRankLists)) {
      await auth.rpc('delete_rank_list', { p_list_id: id });
      store.update((s) => { delete s.dirty.deletedRankLists[id]; }, { kind: 'sync' });
    }
    if (d.settings) {
      await auth.rpc('save_settings', { p_data: st.settings });
      store.update((s) => { s.dirty.settings = false; }, { kind: 'sync' });
    }
    lastError = null;
  } catch (err) {
    lastError = err;
    console.error('Sync failed', err);
  } finally {
    pushing = false;
    if (pushAgain) { pushAgain = false; pushDirty(); }
  }
}

export async function pullAll() {
  const u = auth.user;
  if (!u) return;
  const data = await auth.rpc('get_my_data');
  if (!data) return;
  store.update((s) => {
    const serverKeys = new Set();
    for (const row of data.leagues || []) {
      const lg = payloadToLeague(row);
      lg._owner = u.id;
      serverKeys.add(lg.key);
      // Local unsynced edits win; everything else follows the account.
      if (!s.dirty.leagues[lg.key]) s.leagues[lg.key] = lg;
    }
    for (const [k, lg] of Object.entries(s.leagues)) {
      if (lg._owner === u.id && !serverKeys.has(k) && !s.dirty.leagues[k]) delete s.leagues[k];
    }
    const listIds = new Set();
    for (const row of data.rank_lists || []) {
      listIds.add(row.list_id);
      if (!s.dirty.rankLists[row.list_id]) s.rankLists[row.list_id] = { ...(row.data || {}), id: row.list_id, name: row.name, _owner: u.id };
    }
    for (const [id, l] of Object.entries(s.rankLists)) {
      if (l._owner === u.id && !listIds.has(id) && !s.dirty.rankLists[id]) delete s.rankLists[id];
    }
    if (data.settings && !s.dirty.settings) s.settings = { ...s.settings, ...data.settings };
    if (!s.activeLeague || !s.leagues[s.activeLeague]) {
      const yahoo = Object.values(s.leagues).find((l) => l.source === 'yahoo');
      s.activeLeague = yahoo?.key || Object.keys(s.leagues)[0] || null;
    }
  }, { kind: 'pull' });
}

/**
 * Runs when someone logs in. Anything saved on this device while logged out is
 * added to the account; data that belongs to a different account is removed
 * from this device (it is still safe in that other account).
 */
export async function onLogin(u) {
  let moved = false;
  store.update((s) => {
    if (s.owner && s.owner !== u.id) {
      for (const [k, lg] of Object.entries(s.leagues)) if (lg._owner && lg._owner !== u.id) delete s.leagues[k];
      for (const [k, l] of Object.entries(s.rankLists)) if (l._owner && l._owner !== u.id) delete s.rankLists[k];
      s.dirty.deletedLeagues = {};
      s.dirty.deletedRankLists = {};
    }
    for (const [k, lg] of Object.entries(s.leagues)) if (!lg._owner) { s.dirty.leagues[k] = true; moved = true; }
    for (const [k, l] of Object.entries(s.rankLists)) if (!l._owner) { s.dirty.rankLists[k] = true; moved = true; }
    if (!s.owner && s.settingsUpdatedAt) s.dirty.settings = true;
    s.owner = u.id;
  }, { kind: 'sync' });
  await pushDirty();
  try {
    await pullAll();
  } catch (err) {
    console.error(err);
    toast(MSG.generalError, 'bad');
  }
  if (moved && !lastError) toast(MSG.dataMoved);
  return moved;
}

export async function deleteAccount() {
  await auth.rpc('delete_my_account');
  await auth.logout();
  store.clearAll();
}

const schedulePush = debounce(() => pushDirty(), 800);

export function startAutoSync() {
  store.subscribe((_s, info) => {
    if (!auth.user) return;
    if (['league', 'ranklist', 'settings', 'reset'].includes(info.kind)) schedulePush();
  });
  window.addEventListener('online', () => { if (auth.user) pushDirty(); });
}
