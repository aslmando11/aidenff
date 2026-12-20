// Mock draft: CPU teams pick from a chosen board. Any league size, scoring
// and roster. Optional pick timer. Grades every team at the end.
import { loadCore } from '../lib/data.js';
import { store } from '../lib/store.js';
import { esc, fmt, posBadge, playerLink, skeleton, toast, debounce } from '../lib/ui.js';
import { normName } from '../lib/data.js';
import { listLeagues, leaguePickerHTML, defaultLeague, rosterSlots, numTeams, toolContext, normalizeSlot, starterSlots, slotEligible } from '../lib/league.js';
import { allValues } from '../lib/proj.js';
import { buildBoard, SOURCES } from '../lib/boards.js';
import { replacementLevels } from '../lib/value.js';
import { optimizeLineup, assign } from '../lib/lineup.js';
import { formatScoring } from '../lib/scoring.js';

const SLOT_KEYS = ['QB', 'RB', 'WR', 'TE', 'FLEX', 'SUPERFLEX', 'K', 'DEF', 'BN'];
const SLOT_LABEL = { FLEX: 'Flex (RB/WR/TE)', SUPERFLEX: 'Superflex (QB/RB/WR/TE)', BN: 'Bench' };
const CAP = { QB: 3, RB: 8, WR: 8, TE: 3, K: 1, DEF: 1 };

let setup = null;
let draft = null; // { setup, order: [teamIndex per pick], picks: [], taken:Set, board:[ids], values:Map, timerLeft }
let timers = { cpu: null, clock: null };

function defaultSetup() {
  const league = defaultLeague();
  const s = { teams: 12, slot: 1, format: store.get().settings.scoring || 'PPR', board: 'proj', timer: 60, leagueKey: '', counts: { QB: 1, RB: 2, WR: 2, TE: 1, FLEX: 1, SUPERFLEX: 0, K: 1, DEF: 1, BN: 6 } };
  if (league) applyLeague(s, league);
  return s;
}

function applyLeague(s, league) {
  s.leagueKey = league.key;
  s.teams = numTeams(league);
  const counts = { QB: 0, RB: 0, WR: 0, TE: 0, FLEX: 0, SUPERFLEX: 0, K: 0, DEF: 0, BN: 0 };
  for (const sl of rosterSlots(league)) {
    const code = normalizeSlot(sl.slot);
    if (code === 'IR' || code === 'TAXI') continue;
    const key = ['WR/RB', 'WR/TE'].includes(code) ? 'FLEX' : code;
    if (counts[key] !== undefined) counts[key] += sl.count;
  }
  s.counts = counts;
}

export async function render(root) {
  root.innerHTML = skeleton(3);
  const db = await loadCore();
  if (!setup) setup = defaultSetup();
  if (draft) drawDraft(root, db); else drawSetup(root, db);
  return () => stopTimers();
}

function stopTimers() {
  clearTimeout(timers.cpu); clearInterval(timers.clock);
  timers = { cpu: null, clock: null };
}

function slotsFromCounts(counts) {
  const map = { QB: 'QB', RB: 'RB', WR: 'WR', TE: 'TE', FLEX: 'W/R/T', SUPERFLEX: 'Q/W/R/T', K: 'K', DEF: 'DEF', BN: 'BN' };
  return SLOT_KEYS.filter((k) => counts[k] > 0).map((k) => ({ slot: map[k], code: normalizeSlot(map[k]), count: counts[k] }));
}

function drawSetup(root, db) {
  const leagues = listLeagues();
  const rounds = SLOT_KEYS.reduce((a, k) => a + (Number(setup.counts[k]) || 0), 0);
  const lists = Object.values(store.get().rankLists);
  const boardOptions = SOURCES.filter((s) => s.id !== 'yahoo_week' && (s.id !== 'custom' || lists.length));
  root.innerHTML = `<div class="page stack">
    <div class="page-head"><div><h1>Mock draft</h1><p>Draft against CPU teams that pick from the board you choose.</p></div></div>
    <form class="card stack" id="draft-setup-form">
      <div class="inline-fields">
        ${leagues.length ? leaguePickerHTML('draft-league', setup.leagueKey || '', { label: 'Copy settings from league' }) : ''}
        <div class="field"><label for="draft-teams">Teams</label><input id="draft-teams" type="number" min="4" max="20" value="${esc(setup.teams)}"></div>
        <div class="field"><label for="draft-slot">My pick</label><select id="draft-slot"><option value="random">Random</option>${Array.from({ length: setup.teams }, (_, i) => `<option value="${i + 1}" ${String(setup.slot) === String(i + 1) ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></div>
        <div class="field"><label for="draft-format">Scoring</label><select id="draft-format" ${setup.leagueKey ? 'disabled' : ''}>${[['PPR', 'PPR'], ['HALF', 'Half PPR'], ['STD', 'Standard']].map(([v, l]) => `<option value="${v}" ${setup.format === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="field"><label for="draft-board-source">CPU teams draft from</label><select id="draft-board-source">${boardOptions.map((s) => `<option value="${s.id}" ${setup.board === s.id ? 'selected' : ''}>${esc(s.id === 'proj' ? 'My projections' : s.id === 'yahoo_ros' ? 'Yahoo rest of season ranks' : s.label)}</option>`).join('')}</select></div>
        <div class="field"><label for="draft-timer">Pick timer (seconds, 0 = off)</label><input id="draft-timer" type="number" min="0" max="600" value="${esc(setup.timer)}"></div>
      </div>
      <fieldset><legend>Roster (${rounds} rounds)</legend>
        <div class="inline-fields">${SLOT_KEYS.map((k) => `<div class="field"><label for="draft-count-${k}">${esc(SLOT_LABEL[k] || k)}</label><input id="draft-count-${k}" type="number" min="0" max="${k === 'BN' ? 15 : 6}" value="${esc(setup.counts[k] || 0)}" data-count="${k}"></div>`).join('')}</div>
      </fieldset>
      <div class="row"><button type="submit" class="btn btn-primary" id="draft-start-btn">Start draft</button></div>
    </form>
  </div>`;
  const readForm = () => {
    setup.teams = Math.min(20, Math.max(4, Number(root.querySelector('#draft-teams').value) || 12));
    const slot = root.querySelector('#draft-slot').value;
    setup.slot = slot === 'random' ? 'random' : Math.min(setup.teams, Number(slot) || 1);
    const f = root.querySelector('#draft-format');
    if (!f.disabled) setup.format = f.value;
    setup.board = root.querySelector('#draft-board-source').value;
    setup.timer = Math.max(0, Number(root.querySelector('#draft-timer').value) || 0);
    root.querySelectorAll('[data-count]').forEach((i) => { setup.counts[i.dataset.count] = Math.max(0, Number(i.value) || 0); });
  };
  root.querySelector('#draft-league')?.addEventListener('change', (e) => {
    readForm();
    const lg = store.getLeague(e.target.value);
    if (lg) applyLeague(setup, lg); else setup.leagueKey = '';
    drawSetup(root, db);
  });
  root.querySelector('#draft-teams').addEventListener('change', () => { readForm(); drawSetup(root, db); });
  root.querySelectorAll('[data-count]').forEach((i) => i.addEventListener('change', () => { readForm(); drawSetup(root, db); }));
  root.querySelector('#draft-setup-form').addEventListener('submit', (e) => {
    e.preventDefault();
    readForm();
    const starters = SLOT_KEYS.filter((k) => k !== 'BN').reduce((a, k) => a + setup.counts[k], 0);
    if (!starters) { toast('Add at least one starting slot.', 'warn'); return; }
    startDraft(root, db);
  });
}

function draftContext(db) {
  const league = setup.leagueKey ? store.getLeague(setup.leagueKey) : null;
  const slots = slotsFromCounts(setup.counts);
  const scoring = league ? toolContext(league).scoring : formatScoring(setup.format);
  return { league, slots, starters: starterSlots(slots), scoring, numTeams: setup.teams, lastWeek: 17 };
}

function startDraft(root, db) {
  const ctx = draftContext(db);
  const vals = allValues(db, ctx.scoring, 17);
  // Draft value = full-season pace (points per game x 17).
  const values = new Map();
  for (const p of db.players) values.set(p.id, (vals.get(p.id)?.perGame || 0) * 17);
  const pool = db.players.filter((p) => values.get(p.id) > 1);
  const own = pool.slice().sort((a, b) => values.get(b.id) - values.get(a.id)).map((p) => p.id);
  let board = own;
  let boardNote = '';
  if (setup.board !== 'proj') {
    const b = buildBoard(db, ctx, { source: setup.board, mode: 'ros', league: ctx.league });
    if (b.available && b.rows.length) {
      const ids = b.rows.map((r) => r.p.id);
      const seen = new Set(ids);
      board = [...ids, ...own.filter((id) => !seen.has(id))];
    } else boardNote = `${b.message || 'That board is empty.'} CPU teams use your projections instead.`;
  }
  const rounds = SLOT_KEYS.reduce((a, k) => a + setup.counts[k], 0);
  const mySlot = setup.slot === 'random' ? 1 + Math.floor(Math.random() * setup.teams) : setup.slot;
  const order = [];
  for (let r = 0; r < rounds; r++) {
    for (let i = 0; i < setup.teams; i++) order.push(r % 2 === 0 ? i : setup.teams - 1 - i);
  }
  const levels = replacementLevels(pool.map((p) => ({ id: p.id, pos: p.pos, value: values.get(p.id) })), ctx.slots, setup.teams);
  draft = { order, picks: [], taken: new Set(), board, values, levels, me: mySlot - 1, rounds, boardNote, done: false, search: '', pos: 'ALL', fast: false };
  if (boardNote) toast(boardNote, 'warn', 6000);
  drawDraft(root, db);
  advance(root, db);
}

function teamRoster(t) {
  return draft.picks.filter((pk) => pk.team === t).map((pk) => pk.id);
}

function needs(db, t) {
  const ids = teamRoster(t);
  const counts = {};
  for (const id of ids) { const pos = db.player(id)?.pos; counts[pos] = (counts[pos] || 0) + 1; }
  const c = setup.counts;
  const need = {
    QB: Math.max(0, c.QB - (counts.QB || 0)), RB: Math.max(0, c.RB - (counts.RB || 0)), WR: Math.max(0, c.WR - (counts.WR || 0)),
    TE: Math.max(0, c.TE - (counts.TE || 0)), K: Math.max(0, c.K - (counts.K || 0)), DEF: Math.max(0, c.DEF - (counts.DEF || 0)),
  };
  const extra = (pos) => Math.max(0, (counts[pos] || 0) - (c[pos] || 0));
  const flexFilled = extra('RB') + extra('WR') + extra('TE');
  const flexNeed = Math.max(0, c.FLEX - flexFilled);
  const sfFilled = Math.max(0, flexFilled - c.FLEX) + extra('QB');
  const sfNeed = Math.max(0, c.SUPERFLEX - sfFilled);
  const required = need.QB + need.RB + need.WR + need.TE + need.K + need.DEF + flexNeed + sfNeed;
  return { counts, need, flexNeed, sfNeed, required, picksLeft: draft.rounds - ids.length };
}

function allowed(db, t, id, n) {
  const pos = db.player(id)?.pos;
  if (!pos) return false;
  const cap = pos === 'QB' && setup.counts.SUPERFLEX ? 4 : CAP[pos];
  if ((n.counts[pos] || 0) >= (cap ?? 9) + Math.max(0, (setup.counts[pos] || 0) - 1)) return false;
  // Kickers and defenses wait until the last rounds.
  if ((pos === 'K' || pos === 'DEF') && n.picksLeft > n.need.K + n.need.DEF + 1) return false;
  if (n.picksLeft <= n.required) {
    // Must fill a starting need now.
    if (n.need[pos] > 0) return true;
    if (['RB', 'WR', 'TE'].includes(pos) && n.flexNeed > 0) return true;
    if (['QB', 'RB', 'WR', 'TE'].includes(pos) && n.sfNeed > 0) return true;
    return false;
  }
  return true;
}

function cpuPick(db, t) {
  const n = needs(db, t);
  const cands = [];
  for (const id of draft.board) {
    if (draft.taken.has(id)) continue;
    if (!allowed(db, t, id, n)) continue;
    cands.push(id);
    if (cands.length >= 3) break;
  }
  if (!cands.length) {
    const any = draft.board.find((id) => !draft.taken.has(id));
    return any;
  }
  const r = Math.random();
  return r < 0.62 || cands.length === 1 ? cands[0] : r < 0.88 || cands.length === 2 ? cands[1] : cands[2];
}

// Lineup value above replacement, per week. Flex slots compare against the
// best flex-eligible replacement, so a second TE isn't overrated.
function lineupVOR(db, ids, starters) {
  if (!ids.length) return 0;
  const lv = draft.levels.level;
  const slotRepl = (code) => {
    if (code === 'FLEX') return Math.max(lv.RB ?? 0, lv.WR ?? 0, lv.TE ?? 0);
    if (code === 'WR/RB') return Math.max(lv.RB ?? 0, lv.WR ?? 0);
    if (code === 'WR/TE') return Math.max(lv.WR ?? 0, lv.TE ?? 0);
    if (code === 'SUPERFLEX') return Math.max(lv.QB ?? 0, lv.RB ?? 0, lv.WR ?? 0, lv.TE ?? 0);
    return lv[code] ?? 0;
  };
  const pl = ids.map((id) => ({ pos: db.player(id).pos, pg: (draft.values.get(id) || 0) / 17 }));
  const weights = starters.map((s) => pl.map((p) => (slotEligible(s.code, [p.pos]) ? Math.max(0, p.pg - slotRepl(s.code) / 17) + 1e-3 : -1e9)));
  const picks = assign(weights);
  return picks.reduce((a, j, i) => a + (j >= 0 ? Math.max(0, weights[i][j]) : 0), 0);
}

function suggestions(db) {
  const t = draft.me;
  const n = needs(db, t);
  const mine = teamRoster(t);
  const starters = starterSlots(slotsFromCounts(setup.counts));
  const base = lineupVOR(db, mine, starters);
  const out = [];
  const pool = draft.board.filter((id) => !draft.taken.has(id)).slice(0, 120);
  for (const id of pool) {
    const p = db.player(id);
    const v = draft.values.get(id) || 0;
    if (!p || v <= 1 || !allowed(db, t, id, n)) continue;
    const gain = (lineupVOR(db, [...mine, id], starters) - base) * 17;
    // Bench depth matters less for each extra player you already have there.
    const have = n.counts[p.pos] || 0;
    const extra = Math.max(0, have - (setup.counts[p.pos] || 0));
    const depth = Math.max(0, v - (draft.levels.level[p.pos] ?? 0)) / (1 + extra);
    out.push({ p, v, score: gain + 0.2 * depth });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 5);
}

function makePick(db, id) {
  const overall = draft.picks.length;
  const team = draft.order[overall];
  draft.picks.push({ overall: overall + 1, round: Math.floor(overall / setup.teams) + 1, team, id });
  draft.taken.add(id);
  if (draft.picks.length >= draft.order.length) draft.done = true;
}

function advance(root, db) {
  stopTimers();
  if (draft.done) { drawDraft(root, db); return; }
  const team = draft.order[draft.picks.length];
  if (team === draft.me) {
    draft.timerLeft = setup.timer;
    drawDraft(root, db);
    if (setup.timer > 0) {
      timers.clock = setInterval(() => {
        draft.timerLeft -= 1;
        const el = root.querySelector('#draft-timer-display');
        if (el) { el.textContent = `${draft.timerLeft}s`; el.classList.toggle('low', draft.timerLeft <= 10); }
        if (draft.timerLeft <= 0) {
          const best = suggestions(db)[0];
          if (best) { toast(`Time's up. Auto-picked ${best.p.name}.`, 'warn'); makePick(db, best.p.id); }
          advance(root, db);
        }
      }, 1000);
    }
    return;
  }
  drawDraft(root, db);
  timers.cpu = setTimeout(() => {
    const id = cpuPick(db, team);
    if (id) makePick(db, id); else draft.done = true;
    advance(root, db);
  }, draft.fast ? 0 : 280);
}

function teamLabel(t) { return t === draft.me ? 'You' : `Team ${t + 1}`; }

function drawDraft(root, db) {
  const cur = draft.picks.length;
  const onClock = draft.done ? null : draft.order[cur];
  const myTurn = onClock === draft.me;
  const prevFocus = document.activeElement?.id;
  if (draft.done) { drawResults(root, db); return; }
  const sug = myTurn ? suggestions(db) : [];
  const q = normName(draft.search);
  const avail = draft.board.filter((id) => !draft.taken.has(id)).map((id) => db.player(id)).filter((p) => p && (draft.pos === 'ALL' || p.pos === draft.pos) && (!q || p.norm.includes(q))).slice(0, 60);
  const myIds = teamRoster(draft.me);
  const round = Math.floor(cur / setup.teams) + 1;

  root.innerHTML = `<div class="page stack">
    <div class="page-head"><div><h1>Mock draft</h1><p>Round ${round} of ${draft.rounds} · pick ${cur + 1} of ${draft.order.length} · you pick ${draft.me + 1}${ordSuffix(draft.me + 1)}</p></div>
      <div class="row"><button type="button" class="btn btn-sm" id="draft-fast-btn" aria-pressed="${draft.fast}">${draft.fast ? 'Normal speed' : 'Skip to my pick'}</button><button type="button" class="btn btn-sm btn-ghost" id="draft-restart-btn">Restart</button></div></div>
    <div class="card" aria-live="polite">
      <div class="row-between">
        <strong id="draft-status">${myTurn ? 'You’re on the clock.' : `${esc(teamLabel(onClock))} is picking…`}</strong>
        ${myTurn && setup.timer > 0 ? `<span class="timer ${draft.timerLeft <= 10 ? 'low' : ''}" id="draft-timer-display">${draft.timerLeft}s</span>` : ''}
      </div>
      ${myTurn ? `<div class="stack" style="margin-top:.5rem"><div class="muted small">Suggested picks</div><div class="row">${sug.map((s, i) => `<button type="button" class="btn ${i === 0 ? 'btn-primary' : ''}" data-draft="${esc(s.p.id)}">${esc(s.p.pos)} ${esc(s.p.name)} <small>${fmt(s.v, 0)}</small></button>`).join('')}</div></div>` : ''}
    </div>
    <div class="grid grid-3">
      <div class="card span-2">
        <div class="table-tools">
          <div class="field"><label for="draft-search">Find player</label><input id="draft-search" type="search" value="${esc(draft.search)}" placeholder="Name"></div>
          <div class="field"><label for="draft-pos">Position</label><select id="draft-pos">${['ALL', 'QB', 'RB', 'WR', 'TE', 'K', 'DEF'].map((p) => `<option value="${p}" ${p === draft.pos ? 'selected' : ''}>${p === 'ALL' ? 'All' : p}</option>`).join('')}</select></div>
        </div>
        <div class="table-wrap"><table id="draft-available"><caption class="visually-hidden">Available players in board order</caption><thead><tr><th scope="col" class="num">Board</th><th scope="col">Player</th><th scope="col">Pos</th><th scope="col">Team</th><th scope="col" class="num">Proj (season)</th><th scope="col"><span class="visually-hidden">Draft</span></th></tr></thead>
        <tbody>${avail.map((p) => `<tr><td class="num">${draft.board.indexOf(p.id) + 1}</td><td>${playerLink(p)}</td><td>${posBadge(p.pos)}</td><td>${esc(p.team || 'FA')}</td><td class="num">${fmt(draft.values.get(p.id), 0)}</td><td><button type="button" class="btn btn-sm" data-draft="${esc(p.id)}" ${myTurn ? '' : 'disabled'}>Draft</button></td></tr>`).join('') || '<tr><td colspan="6" class="muted">No players match.</td></tr>'}</tbody></table></div>
      </div>
      <div class="card"><h2>My team</h2>${rosterList(db, myIds)}</div>
    </div>
    <div class="card"><h2>Draft board</h2>${boardGrid(db)}</div>
  </div>`;

  root.querySelectorAll('[data-draft]').forEach((b) => b.addEventListener('click', () => {
    if (draft.order[draft.picks.length] !== draft.me) return;
    makePick(db, b.dataset.draft);
    advance(root, db);
  }));
  root.querySelector('#draft-search').addEventListener('input', debounce((e) => { draft.search = e.target.value; drawDraft(root, db); }, 200));
  root.querySelector('#draft-pos').addEventListener('change', (e) => { draft.pos = e.target.value; drawDraft(root, db); });
  root.querySelector('#draft-fast-btn').addEventListener('click', () => { draft.fast = !draft.fast; if (!myTurn) advance(root, db); else drawDraft(root, db); });
  root.querySelector('#draft-restart-btn').addEventListener('click', () => { stopTimers(); draft = null; drawSetup(root, db); });
  if (prevFocus) { const el = root.querySelector(`#${prevFocus}`); if (el) { el.focus(); if (el.setSelectionRange && el.type === 'search') el.setSelectionRange(el.value.length, el.value.length); } }
}

function ordSuffix(n) { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return s[(v - 20) % 10] || s[v] || s[0]; }

function rosterList(db, ids) {
  if (!ids.length) return '<p class="muted">No picks yet.</p>';
  return `<ul class="list">${ids.map((id) => { const p = db.player(id); return `<li>${posBadge(p.pos)} ${playerLink(p)} <small>${esc(p.team || 'FA')}</small><span class="spacer"></span><small>${fmt(draft.values.get(id), 0)}</small></li>`; }).join('')}</ul>`;
}

function boardGrid(db) {
  const cols = setup.teams;
  const head = Array.from({ length: cols }, (_, t) => `<div class="draft-head">${esc(teamLabel(t))}</div>`).join('');
  const cells = [];
  for (let r = 0; r < draft.rounds; r++) {
    for (let t = 0; t < cols; t++) {
      const overall = r * cols + (r % 2 === 0 ? t : cols - 1 - t);
      const pk = draft.picks[overall];
      const p = pk ? db.player(pk.id) : null;
      const cls = ['draft-cell', t === draft.me ? 'mine' : '', overall === draft.picks.length ? 'current' : ''].join(' ');
      cells.push(`<div class="${cls}"><div class="pn">${r + 1}.${String((r % 2 === 0 ? t : cols - 1 - t) + 1).padStart(2, '0')}</div>${p ? `${esc(p.name)}<div class="pn">${esc(p.pos)} ${esc(p.team || '')}</div>` : ''}</div>`);
    }
  }
  return `<div class="draft-board" style="grid-template-columns: repeat(${cols}, minmax(92px, 1fr))">${head}${cells.join('')}</div>`;
}

function teamStrength(db, t, starters) {
  const ids = teamRoster(t);
  const players = ids.map((id) => ({ key: id, positions: [db.player(id).pos], proj: (draft.values.get(id) || 0) / 17 }));
  const best = optimizeLineup(players, starters);
  const benchVal = best.bench.reduce((a, p) => a + p.proj, 0);
  return best.total + benchVal * 0.12;
}

function grade(pct) {
  if (pct >= 8) return 'A+'; if (pct >= 5) return 'A'; if (pct >= 2.5) return 'A-'; if (pct >= 0) return 'B+';
  if (pct >= -2.5) return 'B'; if (pct >= -5) return 'B-'; if (pct >= -8) return 'C+'; if (pct >= -11) return 'C'; return 'D';
}

function drawResults(root, db) {
  const starters = starterSlots(slotsFromCounts(setup.counts));
  const strengths = Array.from({ length: setup.teams }, (_, t) => teamStrength(db, t, starters));
  const avg = strengths.reduce((a, b) => a + b, 0) / strengths.length;
  const teams = strengths.map((s, t) => ({ t, s, pct: ((s - avg) / avg) * 100 })).sort((a, b) => b.s - a.s);
  const mine = teams.find((x) => x.t === draft.me);
  const myRank = teams.indexOf(mine) + 1;
  root.innerHTML = `<div class="page stack">
    <div class="page-head"><div><h1>Mock draft results</h1><p>${setup.teams} teams · ${draft.rounds} rounds</p></div><button type="button" class="btn btn-primary" id="draft-again-btn">Draft again</button></div>
    <div class="grid grid-3">
      <div class="card"><h2>Your grade</h2><div class="grade" id="draft-grade">${grade(mine.pct)}</div><p>Your starting lineup projects ${fmt(mine.s, 1)} points per week, ${mine.pct >= 0 ? `${fmt(mine.pct, 1)}% above` : `${fmt(-mine.pct, 1)}% below`} the league average. That ranks ${myRank} of ${setup.teams}.</p></div>
      <div class="card span-2"><h2>All teams</h2><div class="table-wrap"><table><thead><tr><th scope="col">Team</th><th scope="col">Grade</th><th scope="col" class="num">Weekly pts</th><th scope="col" class="num">vs avg</th></tr></thead>
      <tbody>${teams.map((x) => `<tr class="${x.t === draft.me ? 'mine-row' : ''}"><td>${esc(teamLabel(x.t))}</td><td><strong>${grade(x.pct)}</strong></td><td class="num">${fmt(x.s, 1)}</td><td class="num">${x.pct >= 0 ? '+' : ''}${fmt(x.pct, 1)}%</td></tr>`).join('')}</tbody></table></div></div>
    </div>
    <div class="card"><h2>My picks</h2>${rosterList(db, teamRoster(draft.me))}</div>
    <div class="card"><h2>Draft board</h2>${boardGrid(db)}</div>
  </div>`;
  root.querySelector('#draft-again-btn').addEventListener('click', () => { draft = null; drawSetup(root, db); });
}
