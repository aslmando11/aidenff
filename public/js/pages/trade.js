// Trade analyzer: value over replacement under your league's real scoring
// and roster slots, rest-of-season projections and schedule strength.
import { loadCore, searchPlayers } from '../lib/data.js';
import { store } from '../lib/store.js';
import { MSG } from '../lib/messages.js';
import { esc, fmt, signed, posBadge, injuryBadge, playerLink, skeleton, attachPlayerAutocomplete } from '../lib/ui.js';
import { listLeagues, leaguePickerHTML, toolContext, defaultLeague, myTeamId, teamName, leagueName } from '../lib/league.js';
import { allValues, sosText } from '../lib/proj.js';
import { evaluateTrade, balancePlayer, enrichRoster, leagueLevels, playerValue } from '../lib/analysis.js';

const ui = { leagueKey: undefined, partner: null, give: [], get: [] };

export async function render(root, params) {
  root.innerHTML = skeleton(3);
  const db = await loadCore();
  // #trade/{teamId} comes from My Teams → "Trade with this team".
  if (params?.[0]) {
    const lg = currentLeague();
    const tid = decodeURIComponent(params[0]);
    if (lg && (lg.teams || []).some((t) => String(t.team_id) === tid) && ui.partner !== tid) {
      ui.partner = tid;
      ui.get = [];
    }
  }
  drawPage(root, db);
}

function currentLeague() {
  if (ui.leagueKey === undefined) return defaultLeague();
  return ui.leagueKey ? store.getLeague(ui.leagueKey) : null;
}

function drawPage(root, db) {
  const league = currentLeague();
  const ctx = toolContext(league);
  const leagues = listLeagues();
  const mine = league ? myTeamId(league) : null;
  const teams = league ? (league.teams || []).filter((t) => String(t.team_id) !== mine) : [];
  if (ui.partner && !teams.some((t) => String(t.team_id) === ui.partner)) ui.partner = null;
  const myPlayers = league && mine ? enrichRoster(league, mine, db, ctx).filter((x) => x.pid) : [];
  const theirPlayers = league && ui.partner ? enrichRoster(league, ui.partner, db, ctx).filter((x) => x.pid) : [];
  const levels = leagueLevels(db, ctx);
  const valueOf = (id) => playerValue(db, ctx, levels, id);

  root.innerHTML = `<div class="page stack">
    <div class="page-head"><div><h1>Trade analyzer</h1><p>${esc(ctx.formatName)} · values are rest-of-season points above a replacement-level player</p></div></div>
    ${leagues.length ? '' : `<div class="msg warn"><p>${esc(MSG.noLeagueForTool(ctx.formatName))}</p></div>`}
    <div class="card">
      <div class="inline-fields">
        ${leaguePickerHTML('trade-league', league ? league.key : '')}
        ${league ? `<div class="field"><label for="trade-team">Trade with</label><select id="trade-team"><option value="">Any team (type names)</option>${teams.map((t) => `<option value="${esc(t.team_id)}" ${String(t.team_id) === ui.partner ? 'selected' : ''}>${esc(t.name)}${t.manager ? ` (${esc(t.manager)})` : ''}</option>`).join('')}</select></div>` : ''}
      </div>
    </div>
    <div class="grid grid-2">
      ${sideHTML('give', 'You give', ui.give, db, valueOf, myPlayers)}
      ${sideHTML('get', `You get${ui.partner ? ` from ${esc(teamName(league, ui.partner))}` : ''}`, ui.get, db, valueOf, theirPlayers)}
    </div>
    <div class="card" id="trade-result" aria-live="polite"></div>
  </div>`;

  for (const side of ['give', 'get']) {
    const input = root.querySelector(`#trade-${side}`);
    attachPlayerAutocomplete(input, {
      search: (q) => searchPlayers(db, q).slice(0, 8),
      onPick: (p) => { addPlayer(side, p.id); drawPage(root, db); root.querySelector(`#trade-${side}`)?.focus(); },
    });
    root.querySelector(`#trade-${side}-roster`)?.addEventListener('change', (e) => { if (e.target.value) { addPlayer(side, e.target.value); drawPage(root, db); } });
  }
  root.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', () => {
    const [side, id] = b.dataset.remove.split('|');
    ui[side] = ui[side].filter((x) => x !== id);
    drawPage(root, db);
  }));
  root.querySelector('#trade-league')?.addEventListener('change', (e) => { ui.leagueKey = e.target.value || null; if (e.target.value) store.setActiveLeague(e.target.value); ui.partner = null; ui.give = []; ui.get = []; drawPage(root, db); });
  root.querySelector('#trade-team')?.addEventListener('change', (e) => { ui.partner = e.target.value || null; ui.get = []; drawPage(root, db); });
  root.querySelector('#trade-clear-btn')?.addEventListener('click', () => { ui.give = []; ui.get = []; drawPage(root, db); });

  drawResult(root, db, league, ctx, myPlayers, theirPlayers);
}

function addPlayer(side, id) {
  const other = side === 'give' ? 'get' : 'give';
  ui[other] = ui[other].filter((x) => x !== id);
  if (!ui[side].includes(id)) ui[side].push(id);
}

function sideHTML(side, title, ids, db, valueOf, roster) {
  const vals = ids.map((id) => ({ p: db.player(id), v: valueOf(id) })).filter((x) => x.p);
  const total = vals.reduce((a, x) => a + x.v, 0);
  const available = roster.filter((r) => !ids.includes(r.pid)).sort((a, b) => valueOf(b.pid) - valueOf(a.pid));
  return `<div class="card">
    <div class="card-head"><h2>${title}</h2><strong>${fmt(total, 1)}</strong></div>
    <div class="inline-fields">
      ${roster.length ? `<div class="field"><label for="trade-${side}-roster">${side === 'give' ? 'From my roster' : 'From their roster'}</label><select id="trade-${side}-roster"><option value="">Choose a player…</option>${available.map((r) => `<option value="${esc(r.pid)}">${esc(r.pos)} – ${esc(r.name)} (${fmt(valueOf(r.pid), 1)})</option>`).join('')}</select></div>` : ''}
      <div class="field"><label for="trade-${side}">Add any player</label><input id="trade-${side}" type="text" placeholder="Type a name"></div>
    </div>
    <ul class="list" id="trade-${side}-list">${vals.length ? vals.map((x) => `<li>${posBadge(x.p.pos)} ${playerLink(x.p)} ${injuryBadge(x.p.injury)} <small>${esc(x.p.team || 'FA')}</small><span class="spacer"></span><strong>${fmt(x.v, 1)}</strong><button type="button" class="btn btn-sm btn-ghost" data-remove="${side}|${esc(x.p.id)}" aria-label="Remove ${esc(x.p.name)}">Remove</button></li>`).join('') : '<li class="muted">No players yet.</li>'}</ul>
  </div>`;
}

function drawResult(root, db, league, ctx, myPlayers, theirPlayers) {
  const el = root.querySelector('#trade-result');
  if (!ui.give.length || !ui.get.length) {
    el.innerHTML = '<h2>Verdict</h2><p class="muted">Add at least one player to each side.</p>';
    return;
  }
  const res = evaluateTrade(db, ctx, ui.give, ui.get, { myPlayers: myPlayers.length ? myPlayers : null });
  const vals = allValues(db, ctx.scoring, ctx.lastWeek);
  // Balance suggestion: the side that's behind adds a player worth about the gap.
  let balance = '';
  if (res.verdict.kind !== 'fair') {
    const gap = Math.abs(res.diff);
    const exclude = new Set([...ui.give, ...ui.get]);
    let pool;
    if (res.verdict.kind === 'win') {
      // I'm ahead: I should add one of my players to my side.
      pool = myPlayers.length ? myPlayers.map((r) => r.pid) : db.players.map((p) => p.id);
    } else {
      pool = theirPlayers.length ? theirPlayers.map((r) => r.pid) : db.players.map((p) => p.id);
    }
    const pick = balancePlayer(db, ctx, res.levels, pool, gap, exclude);
    if (pick) balance = `<p class="msg">${esc(MSG.tradeBalance(db.player(pick).name))} <small>(${res.verdict.kind === 'win' ? 'you add' : 'they add'}, worth ${fmt(res.val(pick), 1)})</small></p>`;
  }
  const row = (id) => {
    const p = db.player(id);
    const v = vals.get(id) || {};
    return `<tr><td>${playerLink(p)}</td><td>${esc(p.pos)}</td><td class="num">${fmt(v.ros, 0)}</td><td class="num">${fmt(v.perGame, 1)}</td><td>${esc(sosText(v.sos))}</td><td class="num">${fmt(res.val(id), 1)}</td></tr>`;
  };
  el.innerHTML = `<div class="card-head"><h2>Verdict</h2><button type="button" class="btn btn-sm btn-ghost" id="trade-clear-btn">Clear trade</button></div>
    <p class="msg ${res.verdict.kind === 'fair' ? 'good' : res.verdict.kind === 'win' ? 'good' : 'bad'} result-line" id="trade-verdict">${esc(res.verdict.text)}</p>
    ${balance}
    <div class="stat-row">
      <div class="stat"><div class="label">You give</div><div class="value">${fmt(res.giveVal, 1)}</div></div>
      <div class="stat"><div class="label">You get</div><div class="value">${fmt(res.getVal, 1)}</div></div>
      <div class="stat"><div class="label">Difference</div><div class="value">${signed(res.diff, 1)}</div></div>
      ${res.lineupDelta !== null ? `<div class="stat"><div class="label">Your starting lineup</div><div class="value">${signed(res.lineupDelta, 1)}</div><div class="sub">points per week</div></div>` : ''}
    </div>
    <div class="table-wrap"><table id="trade-table"><caption class="visually-hidden">Players in this trade</caption>
      <thead><tr><th scope="col">Player</th><th scope="col">Pos</th><th scope="col" class="num">ROS pts</th><th scope="col" class="num">Per game</th><th scope="col">Schedule</th><th scope="col" class="num">Value</th></tr></thead>
      <tbody><tr><th colspan="6" scope="rowgroup">You give</th></tr>${ui.give.map(row).join('')}<tr><th colspan="6" scope="rowgroup">You get</th></tr>${ui.get.map(row).join('')}</tbody>
    </table></div>
    <p class="muted small">Replacement level (${esc(league ? leagueName(league) : '12 teams, standard roster')}): ${Object.entries(res.levels.level).map(([pos, v]) => `${pos} ${fmt(v, 0)}`).join(' · ')}. A trade within ${fmt(res.threshold, 0)} points is called fair.</p>`;
  el.querySelector('#trade-clear-btn').addEventListener('click', () => { ui.give = []; ui.get = []; drawPage(root, db); });
}
