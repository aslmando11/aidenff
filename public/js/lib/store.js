// Local-first app state. Everything is saved to localStorage so the site works
// logged out. When logged in, sync.js pushes "dirty" items to Supabase.
// API keys are stored separately and are never synced anywhere.

const KEY = 'aidenff:v1';
const KEYS_KEY = 'aidenff:keys';

export function leagueKey(source, leagueId) {
  return `${source}:${leagueId}`;
}

function defaultState() {
  return {
    version: 1,
    leagues: {},          // key "yahoo:123456" -> league object
    activeLeague: null,   // league key used as the default in every tool
    rankLists: {},        // id -> { id, name, ids: [playerId], tiers: [index], format, updatedAt }
    activeRankList: null,
    settings: { scoring: 'PPR', theme: 'dark', aiModel: 'claude-sonnet-5-5' },
    settingsUpdatedAt: 0,
    pendingYahoo: null,   // section-by-section import buffer
    owner: null,          // Supabase user id this device last synced with
    dirty: { leagues: {}, rankLists: {}, settings: false, deletedLeagues: {}, deletedRankLists: {} },
  };
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    const base = defaultState();
    return {
      ...base,
      ...parsed,
      settings: { ...base.settings, ...(parsed.settings || {}) },
      dirty: { ...base.dirty, ...(parsed.dirty || {}) },
    };
  } catch {
    return defaultState();
  }
}

let state = load();
const listeners = new Set();
let persistError = null;

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    persistError = null;
  } catch (err) {
    persistError = err;
    console.error('Could not save to localStorage', err);
  }
}

function emit(info) {
  for (const fn of listeners) {
    try { fn(state, info); } catch (err) { console.error(err); }
  }
}

export const store = {
  get: () => state,
  lastPersistError: () => persistError,
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },

  /** Apply a mutation. info.kind tells listeners what changed. */
  update(mutator, info = {}) {
    mutator(state);
    persist();
    emit(info);
  },

  // Leagues ---------------------------------------------------------------
  leagues() { return Object.values(state.leagues); },
  getLeague(key) { return key ? state.leagues[key] || null : null; },
  saveLeague(league, { markDirty = true } = {}) {
    const key = leagueKey(league.source, league.league.league_id);
    league.key = key;
    league.updatedAt = Date.now();
    this.update((s) => {
      s.leagues[key] = league;
      if (markDirty) s.dirty.leagues[key] = true;
      delete s.dirty.deletedLeagues[key];
      if (!s.activeLeague || !s.leagues[s.activeLeague]) s.activeLeague = key;
    }, { kind: 'league', key });
    return key;
  },
  removeLeague(key) {
    this.update((s) => {
      const lg = s.leagues[key];
      delete s.leagues[key];
      delete s.dirty.leagues[key];
      if (lg && lg._owner) s.dirty.deletedLeagues[key] = { source: lg.source, external_id: lg.league.league_id };
      if (s.activeLeague === key) s.activeLeague = Object.keys(s.leagues)[0] || null;
    }, { kind: 'league', key });
  },
  setActiveLeague(key) {
    this.update((s) => { s.activeLeague = key; }, { kind: 'active-league' });
  },

  // Custom rankings -------------------------------------------------------
  saveRankList(list) {
    list.updatedAt = Date.now();
    this.update((s) => {
      s.rankLists[list.id] = list;
      s.dirty.rankLists[list.id] = true;
      delete s.dirty.deletedRankLists[list.id];
      s.activeRankList = list.id;
    }, { kind: 'ranklist', id: list.id });
  },
  removeRankList(id) {
    this.update((s) => {
      const l = s.rankLists[id];
      delete s.rankLists[id];
      delete s.dirty.rankLists[id];
      if (l && l._owner) s.dirty.deletedRankLists[id] = true;
      if (s.activeRankList === id) s.activeRankList = Object.keys(s.rankLists)[0] || null;
    }, { kind: 'ranklist', id });
  },

  // Settings --------------------------------------------------------------
  setSettings(patch) {
    this.update((s) => {
      s.settings = { ...s.settings, ...patch };
      s.settingsUpdatedAt = Date.now();
      s.dirty.settings = true;
    }, { kind: 'settings' });
  },

  /** Wipe everything on this device (used by "Clear data" and account deletion). */
  clearAll() {
    const theme = state.settings.theme;
    state = defaultState();
    state.settings.theme = theme;
    persist();
    emit({ kind: 'reset' });
  },

  /** Replace state from an exported JSON file. */
  importAll(data) {
    const base = defaultState();
    this.update((s) => {
      s.leagues = data.leagues || {};
      s.rankLists = data.rankLists || {};
      s.settings = { ...base.settings, ...(data.settings || {}) };
      s.activeLeague = data.activeLeague || Object.keys(s.leagues)[0] || null;
      s.activeRankList = data.activeRankList || Object.keys(s.rankLists)[0] || null;
      for (const k of Object.keys(s.leagues)) { delete s.leagues[k]._owner; s.dirty.leagues[k] = true; }
      for (const k of Object.keys(s.rankLists)) { delete s.rankLists[k]._owner; s.dirty.rankLists[k] = true; }
      s.dirty.settings = true;
    }, { kind: 'reset' });
  },

  exportAll() {
    return {
      app: 'AidenFF',
      exported_at: new Date().toISOString(),
      leagues: state.leagues,
      activeLeague: state.activeLeague,
      rankLists: state.rankLists,
      activeRankList: state.activeRankList,
      settings: state.settings,
    };
  },
};

// Optional API keys: only ever kept in this browser.
export const keys = {
  all() {
    try { return JSON.parse(localStorage.getItem(KEYS_KEY) || '{}'); } catch { return {}; }
  },
  get(name) { return this.all()[name] || ''; },
  set(name, value) {
    const all = this.all();
    if (value) all[name] = value; else delete all[name];
    localStorage.setItem(KEYS_KEY, JSON.stringify(all));
  },
  clear() { localStorage.removeItem(KEYS_KEY); },
};
