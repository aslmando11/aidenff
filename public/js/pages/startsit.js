// Start/Sit: compare 2-4 players, plus the Lineup Optimizer for your team.
import { loadCore, loadOdds, searchPlayers } from '../lib/data.js';
import { store } from '../lib/store.js';
import { MSG } from '../lib/messages.js';
import { esc, fmt, posBadge, injuryBadge, playerLink, skeleton, attachPlayerAutocomplete, emptyState, toast } from '../lib/ui.js';
import { listLeagues, leaguePickerHTML, toolContext, defaultLeague, myTeamId, leagueName, normalizePos } from '../lib/league.js';
import { allValues } from '../lib/proj.js';
import { gameInfo, matchupTone } from '../lib/matchup.js';
import { lineupCheck } from '../lib/analysis.js';
import { optimizeLineup } from '../lib/lineup.js';
import { injuryKind, enrichRoster, STATUS_TEXT } from '../lib/analysis.js';

const ui = { leagueKey: undefined, picks: [null, null], pool: [] };

export async function render(root, params) {
  root.innerHTML = skeleton(3);
  const [db, odds] = await Promise.all([loadCore(), loadOdds()]);
  // #startsit/id1,id2 pre-fills the comparison.
  if (params?.[0]) {
    const ids = decodeURIComponent(params[0]).split(',').filter((id) => db.player(id));
    if (ids.length) ui.picks = [...ids.slice(0, 4), ...(ids.length < 2 ? [null] : [])];
  }
  drawPage(root, db, odds);
}

function currentLeague() {
  if (ui.leagueKey === undefined) return defaultLeague();
  return ui.leagueKey ? store.getLeague(ui.leagueKey) : null;
}

function drawPage(root, db, odds) {
  const league = currentLeague();
  const ctx = toolContext(league);
  const leagues = listLeagues();
  const mine = league ? myTeamId(league) : null;
  const myRoster = league && mine ? enrichRoster(league, mine, db, ctx).filter((x) => x.pid) : [];

  root.innerHTML = `<div class="page stack">
    <div class="page-head"><div><h1>Start/Sit</h1><p>Week ${esc(db.week)} · ${esc(ctx.formatName)}${league ? ` · ${esc(leagueName(league))}` : ''}</p></div></div>
    ${leagues.length ? '' : `<div class="msg warn"><p>${esc(MSG.noLeagueForTool(ctx.formatName))}</p></div>`}
    <div class="card">
      <div class="card-head"><h2>Compare players</h2></div>
      <form id="startsit-form" class="stack" autocomplete="off">
        <div class="inline-fields">
          ${leaguePickerHTML('ss-league', league ? league.key : '')}
          ${myRoster.length ? `<div class="field"><label for="ss-from-roster">Add from my roster</label><select id="ss-from-roster"><option value="">Choose a player…</option>${myRoster.sort((a, b) => (a.pos || '').localeCompare(b.pos || '') || b.proj - a.proj).map((r) => `<option value="${esc(r.pid)}">${esc(r.pos)} – ${esc(r.name)}</option>`).join('')}</select></div>` : ''}
        </div>
        <div class="inline-fields" id="ss-inputs">
          ${ui.picks.map((id, i) => {
            const p = id ? db.player(id) : null;
            return `<div class="field"><label for="ss-player-${i + 1}">Player ${i + 1}</label><input id="ss-player-${i + 1}" type="text" placeholder="Type a name" value="${esc(p ? p.name : '')}" data-i="${i}"></div>`;
          }).join('')}
        </div>
        <div class="row">
          <button type="submit" class="btn btn-primary" id="ss-compare-btn">Compare</button>
          ${ui.picks.length < 4 ? '<button type="button" class="btn" id="ss-add-btn">Add a player</button>' : ''}
          ${ui.picks.length > 2 ? '<button type="button" class="btn btn-ghost" id="ss-remove-btn">Remove last</button>' : ''}
          <button type="button" class="btn btn-ghost" id="ss-clear-btn">Clear</button>
        </div>
      </form>
      <div id="ss-result" class="stack" aria-live="polite"></div>
    </div>
    <div class="card" id="optimizer">
      <div class="card-head"><h2>Lineup Optimizer</h2></div>
      <div id="opt-body"></div>
    </div>
  </div>`;

  // Autocomplete on each player input.
  root.querySelectorAll('#ss-inputs input').forEach((input) => {
    attachPlayerAutocomplete(input, {
      search: (q) => searchPlayers(db, q).slice(0, 8),
      onPick: (p) => { ui.picks[Number(input.dataset.i)] = p.id; input.value = p.name; showResult(root, db, odds); },
    });
    input.addEventListener('input', () => { if (!input.value.trim()) ui.picks[Number(input.dataset.i)] = null; });
  });
  const on = (id, ev, fn) => root.querySelector(`#${id}`)?.addEventListener(ev, fn);
  on('ss-league', 'change', (e) => { ui.leagueKey = e.target.value || null; if (e.target.value) store.setActiveLeague(e.target.value); drawPage(root, db, odds); });
  on('ss-from-roster', 'change', (e) => {
    const id = e.target.value;
    if (!id) return;
    if (ui.picks.includes(id)) { e.target.value = ''; return; }
    let slot = ui.picks.findIndex((x) => !x);
    if (slot < 0 && ui.picks.length < 4) { ui.picks.push(null); slot = ui.picks.length - 1; }
    if (slot < 0) slot = ui.picks.length - 1;
    ui.picks[slot] = id;
    drawPage(root, db, odds);
  });
  on('ss-add-btn', 'click', () => { ui.picks.push(null); drawPage(root, db, odds); root.querySelector(`#ss-player-${ui.picks.length}`)?.focus(); });
  on('ss-remove-btn', 'click', () => { ui.picks.pop(); drawPage(root, db, odds); });
  on('ss-clear-btn', 'click', () => { ui.picks = [null, null]; drawPage(root, db, odds); });
  on('startsit-form', 'submit', (e) => {
    e.preventDefault();
    // Resolve typed names that weren't picked from the list.
    root.querySelectorAll('#ss-inputs input').forEach((input) => {
      const i = Number(input.dataset.i);
      if (!ui.picks[i] && input.value.trim()) {
        const hit = searchPlayers(db, input.value)[0];
        if (hit) { ui.picks[i] = hit.id; input.value = hit.name; } else toast(MSG.noResults(input.value.trim()), 'warn');
      }
    });
    showResult(root, db, odds);
  });
  showResult(root, db, odds);
  drawOptimizer(root, db, league, ctx);
}

function showResult(root, db, odds) {
  const el = root.querySelector('#ss-result');
  const league = currentLeague();
  const ctx = toolContext(league);
  const ids = [...new Set(ui.picks.filter(Boolean))];
  if (ids.length < 2) {
    el.innerHTML = '<p class="muted">Pick at least two players to compare.</p>';
    return;
  }
  const vals = allValues(db, ctx.scoring, ctx.lastWeek);
  const hasProps = !!(odds && odds.props && Object.keys(odds.props).length);
  const cards = ids.map((id) => {
    const p = db.player(id);
    const v = vals.get(id) || {};
    const gi = gameInfo(db, p);
    const kind = injuryKind(p.injury);
    const out = gi.none || ['out', 'ir', 'pup', 'suspended'].includes(kind);
    let proj = out ? 0 : v.week || 0;
    if (kind === 'doubtful') proj *= 0.35;
    return { p, v, gi, kind, out, proj, floor: out ? 0 : v.floor || 0, ceil: out ? 0 : v.ceil || 0, props: hasProps ? odds.props[id] : null };
  });
  const ranked = cards.slice().sort((a, b) => b.proj - a.proj);
  const best = ranked[0], second = ranked[1];
  const reason = buildReason(best, second);
  const verdict = best.proj <= 0 ? 'None of these players is expected to play this week.' : MSG.startSit(best.p.name, reason);
  const anyLines = cards.some((c) => c.gi.hasLines);

  el.innerHTML = `<p class="msg good result-line" id="ss-verdict">${esc(verdict)}</p>
    <div class="compare">${ranked.map((c, i) => `<div class="card ${i === 0 && c.proj > 0 ? 'best' : ''}">
      <div class="card-head"><h3>${playerLink(c.p)}</h3><span>${posBadge(c.p.pos)} ${esc(c.p.team || 'FA')} ${injuryBadge(c.p.injury)}</span></div>
      <div class="stat-row">
        <div class="stat"><div class="label">Projection</div><div class="value">${fmt(c.proj)}</div></div>
        <div class="stat"><div class="label">Floor / ceiling</div><div class="value">${fmt(c.floor)}–${fmt(c.ceil)}</div></div>
      </div>
      <dl class="kv">
        <dt>Matchup</dt><dd>${esc(c.gi.none ? c.gi.text : c.gi.oppText)}${c.gi.rankText ? ` <span class="badge ${matchupTone(c.gi.rank)}">${esc(c.gi.rankText)}</span>` : ''}</dd>
        ${c.gi.allowed ? `<dt>Opponent allows</dt><dd>${fmt(c.gi.allowed)} pts/game to ${esc(c.p.pos)}</dd>` : ''}
        <dt>Vegas</dt><dd>${c.gi.vegasText ? esc(c.gi.vegasText) : esc(MSG.oddsMissing)}</dd>
        <dt>Weather</dt><dd>${esc(c.gi.weather || (c.gi.none ? '—' : 'Forecast not out yet'))}</dd>
        <dt>Injury</dt><dd>${c.p.injury ? `${esc(c.p.injury)}${c.p.injury_detail ? ` (${esc(c.p.injury_detail)})` : ''}` : 'Healthy'}</dd>
        ${c.gi.played ? '<dt>Status</dt><dd>Game already played</dd>' : ''}
        ${c.props ? Object.entries(c.props).map(([k, val]) => `<dt>Prop: ${esc(k.replace('_', ' '))}</dt><dd>${esc(val)}</dd>`).join('') : ''}
      </dl>
    </div>`).join('')}</div>
    ${anyLines ? '' : `<p class="muted small">${esc(MSG.oddsMissing)}</p>`}`;
}

function buildReason(best, second) {
  const parts = [];
  const diff = best.proj - second.proj;
  if (second.out && !best.out) {
    parts.push(`${second.p.name} is ${second.gi.bye ? 'on bye' : second.gi.none ? 'without a game' : STATUS_TEXT[injuryKind(second.p.injury)] || 'out'} this week.`);
  } else {
    parts.push(`He's projected for ${fmt(best.proj)} points vs ${fmt(second.proj)} for ${second.p.name}.`);
  }
  if (best.gi.rank && second.gi.rank && best.gi.rank + 4 <= second.gi.rank) parts.push(`He has the better matchup (${best.gi.oppText}, ${best.gi.rankText}).`);
  if (best.gi.hasLines && second.gi.hasLines && best.gi.implied - second.gi.implied >= 3) parts.push(`His team is expected to score more (${fmt(best.gi.implied, 1)} vs ${fmt(second.gi.implied, 1)}).`);
  if (second.gi.weatherFlag && !best.gi.weatherFlag) parts.push(`${second.p.name} faces rough weather.`);
  if (Math.abs(diff) < 1 && !second.out) parts.push('It\'s close, so go with the higher ceiling if you need a big week.');
  return parts.join(' ');
}

function drawOptimizer(root, db, league, ctx) {
  const el = root.querySelector('#opt-body');
  const mine = league ? myTeamId(league) : null;
  if (league && mine) {
    const check = lineupCheck(league, db, ctx, mine);
    const rows = check.best.lineup;
    const bench = check.best.bench.filter((p) => p.proj > 0).sort((a, b) => b.proj - a.proj);
    el.innerHTML = `
      ${check.warnings.map((w) => `<p class="msg bad">${esc(w.text)}</p>`).join('')}
      ${check.swaps.length ? check.swaps.map((s) => `<p class="msg warn">${esc(s.text)}</p>`).join('') : `<p class="msg good">${esc(MSG.lineupGood)}</p>`}
      <p class="muted">Best lineup: <strong>${fmt(check.best.total)}</strong> projected points${check.gain > 0.05 ? ` (your current lineup: ${fmt(check.currentTotal)})` : ''}.</p>
      <div class="table-wrap"><table id="optimizer-table"><caption class="visually-hidden">Optimal lineup</caption>
        <thead><tr><th scope="col">Slot</th><th scope="col">Player</th><th scope="col">Opp</th><th scope="col" class="num">Proj</th><th scope="col">Now</th></tr></thead>
        <tbody>${rows.map((x) => {
          const pl = x.player;
          if (!pl) return `<tr><td>${esc(x.slot.label)}</td><td colspan="4" class="muted">Empty – no eligible player</td></tr>`;
          const gi = pl.p ? gameInfo(db, pl.p) : { text: '' };
          return `<tr><td>${esc(x.slot.label)}</td><td>${pl.p ? playerLink(pl.p, pl.name) : esc(pl.name)} ${injuryBadge(pl.injury)}</td><td>${esc(gi.none ? gi.text : gi.oppText || '')}</td><td class="num">${fmt(pl.proj)}</td><td>${esc(pl.slot || '')}</td></tr>`;
        }).join('')}</tbody></table></div>
      ${bench.length ? `<details><summary>Bench (${bench.length})</summary><ul class="list">${bench.map((b) => `<li>${b.p ? playerLink(b.p, b.name) : esc(b.name)} <small>${esc(b.pos)} · ${fmt(b.proj)}</small></li>`).join('')}</ul></details>` : ''}`;
    return;
  }
  // No league: build a pool by hand.
  el.innerHTML = `<p class="muted">${league ? 'This league has no team marked as yours. ' : ''}Add your players and AidenFF fills the best lineup (QB, 2 RB, 2 WR, TE, flex, K, DEF).</p>
    <div class="inline-fields"><div class="field"><label for="opt-player">Add a player</label><input id="opt-player" type="text" placeholder="Type a name"></div></div>
    <div class="pill-list" id="opt-pool">${ui.pool.map((id) => `<span class="pill">${esc(db.player(id)?.name || id)} <button type="button" aria-label="Remove" data-id="${esc(id)}">×</button></span>`).join('')}</div>
    <div id="opt-out"></div>`;
  const input = el.querySelector('#opt-player');
  attachPlayerAutocomplete(input, {
    search: (q) => searchPlayers(db, q).slice(0, 8),
    onPick: (p) => { if (!ui.pool.includes(p.id)) ui.pool.push(p.id); drawOptimizer(root, db, league, ctx); root.querySelector('#opt-player')?.focus(); },
  });
  el.querySelectorAll('#opt-pool button').forEach((b) => b.addEventListener('click', () => { ui.pool = ui.pool.filter((x) => x !== b.dataset.id); drawOptimizer(root, db, league, ctx); }));
  const out = el.querySelector('#opt-out');
  if (!ui.pool.length) { out.innerHTML = emptyState('No players added yet.'); return; }
  const vals = allValues(db, ctx.scoring, ctx.lastWeek);
  const players = ui.pool.map((id) => { const p = db.player(id); return { key: id, p, name: p.name, positions: [normalizePos(p.pos)], proj: gameInfo(db, p).none ? 0 : vals.get(id)?.week || 0 }; });
  const res = optimizeLineup(players, ctx.starters);
  out.innerHTML = `<p class="muted">Best lineup: <strong>${fmt(res.total)}</strong> projected points.</p><div class="table-wrap"><table id="optimizer-table"><thead><tr><th scope="col">Slot</th><th scope="col">Player</th><th scope="col" class="num">Proj</th></tr></thead><tbody>
    ${res.lineup.map((x) => `<tr><td>${esc(x.slot.label)}</td><td>${x.player ? playerLink(x.player.p) : '<span class="muted">Empty</span>'}</td><td class="num">${x.player ? fmt(x.player.proj) : ''}</td></tr>`).join('')}
    </tbody></table></div>`;
}
