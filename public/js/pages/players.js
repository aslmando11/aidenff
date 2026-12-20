// Players: advanced stats tables by position with percentile shading.
// Click a name for the player card (weekly chart and game log).
import { loadCore, loadAdvanced, loadWeekly, normName } from '../lib/data.js';
import { esc, fmt, pct, posBadge, injuryBadge, playerLink, skeleton, debounce } from '../lib/ui.js';
import { renderTable } from '../lib/table.js';
import { toolContext, defaultLeague } from '../lib/league.js';
import { allValues } from '../lib/proj.js';
import { points } from '../lib/scoring.js';
import { openPlayerCard } from '../lib/playercard.js';
import { MSG } from '../lib/messages.js';

const ui = { pos: 'WR', search: '', team: '', minGames: 3 };

const n1 = (v) => (v === null || v === undefined ? '—' : fmt(v, 1));
const n2 = (v) => (v === null || v === undefined ? '—' : fmt(v, 2));
const int = (v) => (v === null || v === undefined ? '—' : esc(Math.round(v)));
const pc = (v) => (v === null || v === undefined ? '—' : pct(v));

const COLS = {
  QB: [
    ['att', 'Att', int], ['cmp_pct', 'Cmp %', pc], ['pass_yds', 'Pass yds', int], ['pass_td', 'Pass TD', int], ['int', 'INT', int, 'low'],
    ['ypa', 'Y/A', n1], ['cpoe', 'CPOE', n1, 'high', 'Completion % over expected'], ['epa_db', 'EPA/db', n2, 'high', 'Expected points added per dropback'],
    ['car', 'Car', int], ['rush_yds', 'Rush yds', int], ['rush_td', 'Rush TD', int], ['rz_car', 'RZ car', int, 'high', 'Red zone carries'],
  ],
  RB: [
    ['car', 'Car', int], ['rush_sh', 'Rush share', pc], ['rush_yds', 'Rush yds', int], ['ypc', 'Y/C', n1], ['rush_td', 'Rush TD', int],
    ['tgt', 'Tgt', int], ['tgt_sh', 'Tgt share', pc], ['rec', 'Rec', int], ['rec_yds', 'Rec yds', int], ['yprr', 'YPRR', n2, 'high', 'Yards per route run'],
    ['rz_car', 'RZ car', int, 'high', 'Red zone carries'], ['rz_sh', 'RZ share', pc, 'high', 'Share of team red zone opportunities'],
  ],
  WR: [
    ['tgt', 'Tgt', int], ['tgt_sh', 'Tgt share', pc], ['air_sh', 'Air yds share', pc], ['adot', 'aDOT', n1, 'high', 'Average depth of target'], ['wopr', 'WOPR', n2, 'high', 'Weighted opportunity rating'],
    ['rec', 'Rec', int], ['catch', 'Catch %', pc], ['rec_yds', 'Rec yds', int], ['rec_td', 'Rec TD', int], ['yprr', 'YPRR', n2, 'high', 'Yards per route run'], ['rz_tgt', 'RZ tgt', int, 'high', 'Red zone targets'],
  ],
};
COLS.TE = COLS.WR;

export async function render(root, params) {
  root.innerHTML = skeleton(3);
  const [db, adv, weekly] = await Promise.all([loadCore(), loadAdvanced(), loadWeekly()]);
  drawPage(root, db, adv, weekly);
  if (params?.[0]) {
    const id = decodeURIComponent(params[0]);
    history.replaceState(null, '', '#players');
    openPlayerCard(id);
  }
  // Links to #players/{id} on this page open the card without leaving the table.
  const onClick = (e) => {
    const a = e.target.closest('a[href^="#players/"]');
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    openPlayerCard(decodeURIComponent(a.getAttribute('href').slice('#players/'.length)));
  };
  root.addEventListener('click', onClick);
  return () => root.removeEventListener('click', onClick);
}

function seasonFromWeekly(rows, pos, values) {
  const out = { g: rows.length, fpts: 0 };
  const sum = (k) => rows.reduce((a, r) => a + (r.s?.[k] || 0), 0);
  for (const r of rows) out.fpts += points(r.s, values);
  out.ppg = rows.length ? out.fpts / rows.length : 0;
  if (pos === 'K') {
    const made = ['fg_0_19', 'fg_20_29', 'fg_30_39', 'fg_40_49', 'fg_50p'].reduce((a, k) => a + sum(k), 0);
    out.fg_made = made;
    out.fg_att = made + sum('fg_miss');
    out.fg_pct = out.fg_att ? made / out.fg_att : null;
    out.fg_50 = sum('fg_50p');
    out.xp = sum('pat_made');
  } else if (pos === 'DEF') {
    out.sack = sum('def_sack'); out.int = sum('def_int'); out.fr = sum('def_fr'); out.td = sum('def_td') + sum('def_ret_td');
    const pa = rows.map((r) => r.pa).filter((v) => v !== undefined && v !== null);
    out.pa = pa.length ? pa.reduce((a, b) => a + b, 0) / pa.length : null;
  }
  return out;
}

function drawPage(root, db, adv, weekly) {
  const league = defaultLeague();
  const ctx = toolContext(league);
  const vals = allValues(db, ctx.scoring, ctx.lastWeek);
  const teams = [...new Set(db.players.map((p) => p.team).filter(Boolean))].sort();
  const q = normName(ui.search);

  const rows = [];
  for (const p of db.players) {
    if (p.pos !== ui.pos) continue;
    if (ui.team && p.team !== ui.team) continue;
    if (q && !p.norm.includes(q)) continue;
    const wk = weekly.players?.[p.id] || [];
    const season = seasonFromWeekly(wk, p.pos, ctx.scoring.values);
    if (season.g < ui.minGames) continue;
    const a = adv.players?.[p.id] || {};
    rows.push({ p, a, season, v: vals.get(p.id) || {} });
  }

  const base = [
    { key: 'name', label: 'Player', get: (r) => r.p.name, fmt: (v, r) => `<div class="player-cell">${playerLink(r.p)} ${injuryBadge(r.p.injury)}</div>` },
    { key: 'team', label: 'Team', get: (r) => r.p.team || 'FA' },
    { key: 'g', label: 'G', num: true, get: (r) => r.season.g },
    { key: 'fpts', label: 'Pts', num: true, get: (r) => r.season.fpts, fmt: n1, shade: 'high' },
    { key: 'ppg', label: 'PPG', num: true, get: (r) => r.season.ppg, fmt: n1, shade: 'high' },
  ];
  if (['QB', 'RB', 'WR', 'TE'].includes(ui.pos)) base.push({ key: 'snap', label: 'Snap %', num: true, get: (r) => r.a.snap ?? null, fmt: pc, shade: 'high' });
  let extra = [];
  if (COLS[ui.pos]) {
    extra = COLS[ui.pos].map(([key, label, f, shade = 'high', title]) => ({ key, label, num: true, get: (r) => r.a[key] ?? null, fmt: f, shade, title }));
  } else if (ui.pos === 'K') {
    extra = [
      { key: 'fg_made', label: 'FG', num: true, get: (r) => r.season.fg_made, shade: 'high' },
      { key: 'fg_att', label: 'FG att', num: true, get: (r) => r.season.fg_att },
      { key: 'fg_pct', label: 'FG %', num: true, get: (r) => r.season.fg_pct, fmt: pc, shade: 'high' },
      { key: 'fg_50', label: '50+', num: true, get: (r) => r.season.fg_50, shade: 'high' },
      { key: 'xp', label: 'XP', num: true, get: (r) => r.season.xp, shade: 'high' },
    ];
  } else if (ui.pos === 'DEF') {
    extra = [
      { key: 'sack', label: 'Sacks', num: true, get: (r) => r.season.sack, shade: 'high' },
      { key: 'int', label: 'INT', num: true, get: (r) => r.season.int, shade: 'high' },
      { key: 'fr', label: 'FR', num: true, get: (r) => r.season.fr, shade: 'high' },
      { key: 'td', label: 'TD', num: true, get: (r) => r.season.td, shade: 'high' },
      { key: 'pa', label: 'Pts allowed/g', num: true, get: (r) => r.season.pa, fmt: n1, shade: 'low' },
    ];
  }
  const proj = [
    { key: 'week', label: `Wk ${db.week} proj`, num: true, get: (r) => r.v.week ?? 0, fmt: n1, shade: 'high' },
    { key: 'ros', label: 'ROS', num: true, get: (r) => r.v.ros ?? 0, fmt: (v) => fmt(v, 0), shade: 'high' },
  ];

  root.innerHTML = `<div class="page stack">
    <div class="page-head"><div><h1>Players</h1><p>${esc(db.season)} season stats through week ${esc(adv.through_week || db.week)} · points in ${esc(ctx.formatName)}</p></div></div>
    <div class="card">
      <div class="subnav" role="group" aria-label="Position">${['QB', 'RB', 'WR', 'TE', 'K', 'DEF'].map((pos) => `<button type="button" id="players-pos-${pos}" data-pos="${pos}" aria-pressed="${pos === ui.pos}">${pos}</button>`).join('')}</div>
      <div class="table-tools" style="margin-top:.6rem">
        <div class="field"><label for="players-search">Search</label><input id="players-search" type="search" placeholder="Player name" value="${esc(ui.search)}"></div>
        <div class="field"><label for="players-team">Team</label><select id="players-team"><option value="">All teams</option>${teams.map((t) => `<option ${t === ui.team ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
        <div class="field"><label for="players-min-games">Min games</label><input id="players-min-games" type="number" min="0" max="18" value="${esc(ui.minGames)}"></div>
      </div>
      <p class="muted small">Green shading shows how a player compares with others at his position in this table (darker is better). Click a column to sort.</p>
      <div id="players-table"></div>
    </div>
  </div>`;
  renderTable(root.querySelector('#players-table'), [...base, ...extra, ...proj], {
    rows, sortKey: 'ppg', sortDir: 'desc', pageSize: 60, caption: `${ui.pos} advanced stats`,
    empty: ui.search ? MSG.noResults(ui.search) : 'No players match these filters.',
  });

  root.querySelectorAll('[data-pos]').forEach((b) => b.addEventListener('click', () => { ui.pos = b.dataset.pos; drawPage(root, db, adv, weekly); }));
  root.querySelector('#players-search').addEventListener('input', debounce((e) => {
    ui.search = e.target.value;
    drawPage(root, db, adv, weekly);
    const el = root.querySelector('#players-search');
    el.focus(); el.setSelectionRange(el.value.length, el.value.length);
  }, 250));
  root.querySelector('#players-team').addEventListener('change', (e) => { ui.team = e.target.value; drawPage(root, db, adv, weekly); });
  root.querySelector('#players-min-games').addEventListener('change', (e) => { ui.minGames = Math.max(0, Number(e.target.value) || 0); drawPage(root, db, adv, weekly); });
}

export { seasonFromWeekly };
