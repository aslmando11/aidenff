// Waivers: free agents ranked by rest-of-season value plus how much they'd
// help your lineup, with suggested FAAB bids.
import { loadCore, loadSleeper } from '../lib/data.js';
import { store } from '../lib/store.js';
import { MSG } from '../lib/messages.js';
import { esc, fmt, posBadge, injuryBadge, playerLink, skeleton, emptyState } from '../lib/ui.js';
import { renderTable } from '../lib/table.js';
import { listLeagues, leaguePickerHTML, toolContext, defaultLeague, myTeamId, leagueName } from '../lib/league.js';
import { waiverList } from '../lib/analysis.js';
import { gameInfo } from '../lib/matchup.js';

const ui = { leagueKey: undefined, position: 'ALL' };

export async function render(root) {
  root.innerHTML = skeleton(3);
  const [db, sleeper] = await Promise.all([loadCore(), loadSleeper()]);
  drawPage(root, db, sleeper);
}

function currentLeague() {
  if (ui.leagueKey === undefined) return defaultLeague();
  return ui.leagueKey ? store.getLeague(ui.leagueKey) : null;
}

function drawPage(root, db, sleeper) {
  const league = currentLeague();
  const ctx = toolContext(league);
  const leagues = listLeagues();
  const { rows, faabLeft } = waiverList(league, db, ctx, { position: ui.position, limit: 80 });
  const trendAdd = new Map((sleeper.trending_add || []).map((t) => [t.id, t.count]));
  const hasTrend = trendAdd.size > 0;
  const mine = league ? myTeamId(league) : null;

  root.innerHTML = `<div class="page stack">
    <div class="page-head"><div><h1>Waivers</h1><p>${league ? `Free agents in ${esc(leagueName(league))}` : 'All players (no league picked, so nobody is marked as owned)'} · ${esc(ctx.formatName)}</p></div></div>
    ${leagues.length ? '' : `<div class="msg warn"><p>${esc(MSG.noLeagueForTool(ctx.formatName))}</p></div>`}
    <div class="card">
      <div class="table-tools">
        ${leaguePickerHTML('waiver-league', league ? league.key : '')}
        <div class="field"><label for="waiver-position">Position</label><select id="waiver-position">${['ALL', 'QB', 'RB', 'WR', 'TE', 'K', 'DEF'].map((p) => `<option value="${p}" ${p === ui.position ? 'selected' : ''}>${p === 'ALL' ? 'All positions' : p}</option>`).join('')}</select></div>
      </div>
      <p class="muted small">${league && mine ? '“Lineup gain” is how many points per week the player would add to your best lineup.' : ''}${faabLeft !== null ? ` Bids assume ${fmt(faabLeft, 0)} FAAB dollars left.` : league ? ' This league has no FAAB budget, so no bids are shown.' : ' Bids assume a $100 budget.'}</p>
      <div id="waiver-table"></div>
    </div>
    ${hasTrend ? `<div class="card"><h2>Trending adds on Sleeper (last 24 hours)</h2><ul class="list">${(sleeper.trending_add || []).slice(0, 10).map((t) => { const p = db.player(t.id); return p ? `<li>${posBadge(p.pos)} ${playerLink(p)} <small>${esc(p.team || 'FA')}</small><span class="spacer"></span><small>${esc(t.count)} adds</small></li>` : ''; }).join('')}</ul></div>` : ''}
  </div>`;

  const el = root.querySelector('#waiver-table');
  if (!rows.length) {
    el.innerHTML = emptyState('No free agents with projections at this position.');
  } else {
    const cols = [
      { key: 'name', label: 'Player', get: (r) => r.p.name, fmt: (v, r) => `<div class="player-cell">${playerLink(r.p)} ${injuryBadge(r.p.injury)}</div>` },
      { key: 'pos', label: 'Pos', get: (r) => r.p.pos, fmt: (v) => posBadge(v) },
      { key: 'team', label: 'Team', get: (r) => r.p.team || 'FA' },
      { key: 'opp', label: 'This week', get: (r) => { const g = gameInfo(db, r.p); return g.none ? g.text : g.oppText; }, sortable: false },
      { key: 'week', label: 'Week proj', num: true, get: (r) => r.v.week, fmt: (v) => fmt(v), shade: 'high' },
      { key: 'ros', label: 'ROS pts', num: true, get: (r) => r.v.ros, fmt: (v) => fmt(v, 0), shade: 'high' },
      { key: 'value', label: 'Value', num: true, get: (r) => r.value, fmt: (v) => fmt(v, 1), title: 'Rest-of-season points above replacement level', shade: 'high' },
      ...(league && mine ? [{ key: 'gain', label: 'Lineup gain', num: true, get: (r) => r.gain, fmt: (v) => (v > 0.05 ? `+${fmt(v)}` : '—'), shade: 'high' }] : []),
      ...(faabLeft !== null || !league ? [{ key: 'bid', label: 'FAAB bid', num: true, get: (r) => r.pct, fmt: (v, r) => (r.bid !== null ? `$${r.bid} <small>(${v}%)</small>` : `${v}%`) }] : []),
      ...(hasTrend ? [{ key: 'trend', label: 'Adds (24h)', num: true, get: (r) => trendAdd.get(r.p.id) ?? null, fmt: (v) => (v ? esc(v) : '—') }] : []),
    ];
    renderTable(el, cols, { rows, sortKey: null, pageSize: 40, caption: 'Waiver targets' });
  }

  root.querySelector('#waiver-league')?.addEventListener('change', (e) => { ui.leagueKey = e.target.value || null; if (e.target.value) store.setActiveLeague(e.target.value); drawPage(root, db, sleeper); });
  root.querySelector('#waiver-position')?.addEventListener('change', (e) => { ui.position = e.target.value; drawPage(root, db, sleeper); });
}
