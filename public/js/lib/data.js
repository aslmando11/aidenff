// Loads the player data files that the pipeline writes to /data/.
// Falls back to the last saved copy (Cache API) when the network fails.
import { MSG } from './messages.js';
import { toast, setBanner } from './ui.js';

const CACHE = 'aidenff-data';
let metaPromise = null;
let corePromise = null;
const extraPromises = {};
let warnedFallback = false;

function noteFallback() {
  if (!navigator.onLine) {
    setBanner('offline', MSG.offline, 'warn');
  } else if (!warnedFallback) {
    warnedFallback = true;
    toast(MSG.dataLoadFailed, 'warn', 7000);
  }
}

async function cachePut(path, res) {
  try {
    if (!('caches' in window)) return;
    const c = await caches.open(CACHE);
    await c.put(`/data/${path}`, res);
  } catch { /* storage full or unavailable */ }
}

async function cacheGet(path) {
  try {
    if (!('caches' in window)) return null;
    const c = await caches.open(CACHE);
    const hit = await c.match(`/data/${path}`);
    return hit ? hit.json() : null;
  } catch {
    return null;
  }
}

async function fetchJSON(path, version) {
  const url = version ? `/data/${path}?v=${encodeURIComponent(version)}` : `/data/${path}`;
  try {
    const res = await fetch(url, { cache: version ? 'default' : 'no-cache' });
    if (!res.ok) throw new Error(`${res.status} for ${path}`);
    if (res.headers.get('x-aidenff-fallback')) noteFallback();
    cachePut(path, res.clone());
    return await res.json();
  } catch (err) {
    const cached = await cacheGet(path);
    if (cached) { noteFallback(); return cached; }
    throw err;
  }
}

export function loadMeta() {
  if (!metaPromise) {
    metaPromise = fetchJSON('meta.json').catch((err) => {
      console.error(err);
      return { version: 'none', season: new Date().getFullYear(), current_week: 1, missing: true };
    });
  }
  return metaPromise;
}

// Name normalization shared with Yahoo matching.
export function normName(name) {
  return String(name || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(jr|sr|ii|iii|iv|v)\b\.?/g, '')
    .replace(/[^a-z0-9 ]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildIndex(players) {
  const byId = new Map();
  const bySleeper = new Map();
  const byYahoo = new Map();
  const byEspn = new Map();
  const byName = new Map();
  for (const p of players) {
    p.norm = normName(p.name);
    byId.set(p.id, p);
    if (p.sleeper_id) bySleeper.set(String(p.sleeper_id), p);
    if (p.yahoo_id) byYahoo.set(String(p.yahoo_id), p);
    if (p.espn_id) byEspn.set(String(p.espn_id), p);
    const list = byName.get(p.norm) || [];
    list.push(p);
    byName.set(p.norm, list);
  }
  return { byId, bySleeper, byYahoo, byEspn, byName };
}

/** Build the in-memory player database (exported for tests). */
export function buildDb(meta, players, projections, schedule, defense) {
  const list = players.players || [];
  const idx = buildIndex(list);
  const db = {
    meta,
    season: meta.season,
    week: meta.current_week || projections.week || 1,
    players: list,
    ...idx,
    proj: projections.players || {},
    projWeeks: projections.weeks || [],
    schedule,
    defense,
    player: (id) => idx.byId.get(id) || null,
  };
  db.gamesByWeekTeam = new Map();
  for (const g of schedule.games || []) {
    db.gamesByWeekTeam.set(`${g.week}:${g.home}`, { ...g, isHome: true, opp: g.away, team: g.home });
    db.gamesByWeekTeam.set(`${g.week}:${g.away}`, { ...g, isHome: false, opp: g.home, team: g.away });
  }
  db.game = (team, week = db.week) => db.gamesByWeekTeam.get(`${week}:${team}`) || null;
  return db;
}

/** Core data used by almost every page: players, projections, schedule, defense. */
export function loadCore() {
  if (!corePromise) {
    corePromise = (async () => {
      const meta = await loadMeta();
      const v = meta.version;
      const [players, projections, schedule, defense] = await Promise.all([
        fetchJSON('players.json', v).catch(() => ({ players: [] })),
        fetchJSON('projections.json', v).catch(() => ({ players: {}, weeks: [] })),
        fetchJSON('schedule.json', v).catch(() => ({ games: [], byes: {} })),
        fetchJSON('defense.json', v).catch(() => ({ allowed: {}, ranks: {} })),
      ]);
      return buildDb(meta, players, projections, schedule, defense);
    })();
  }
  return corePromise;
}

function loadExtra(name, fallback) {
  if (!extraPromises[name]) {
    extraPromises[name] = loadMeta().then((m) => fetchJSON(`${name}.json`, m.version)).catch((err) => {
      console.warn(`No ${name}.json`, err);
      return fallback;
    });
  }
  return extraPromises[name];
}

export const loadWeekly = () => loadExtra('weekly', { cols: [], players: {} });
export const loadAdvanced = () => loadExtra('advanced', { cols: [], players: {} });
export const loadSleeper = () => loadExtra('sleeper', { trending_add: [], trending_drop: [] });
export const loadNews = () => loadExtra('news', { items: [] });
export const loadOdds = () => loadMeta().then((m) => (m.has_odds ? loadExtra('odds', null) : null));

/** Ctrl+K and autocomplete search. Ranks exact/prefix matches and relevant players first. */
export function searchPlayers(db, query, { positions } = {}) {
  const q = normName(query);
  if (!q) return [];
  const parts = q.split(' ');
  const out = [];
  for (const p of db.players) {
    if (positions && !positions.includes(p.pos)) continue;
    const n = p.norm;
    let score = 0;
    if (n === q) score = 100;
    else if (n.startsWith(q)) score = 80;
    else if (parts.every((part) => n.split(' ').some((w) => w.startsWith(part)))) score = 60;
    else if (n.includes(q)) score = 40;
    else if ((p.team || '').toLowerCase() === q && p.pos === 'DEF') score = 90;
    if (!score) continue;
    const pr = db.proj[p.id];
    const rel = pr && pr.pts ? pr.pts.PPR[0] : 0;
    out.push({ p, score: score + Math.min(rel, 30) / 3 + (p.team ? 2 : 0) });
  }
  out.sort((a, b) => b.score - a.score);
  return out.map((x) => x.p);
}
