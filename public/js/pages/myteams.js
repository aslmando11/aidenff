// My Teams: every imported league, built automatically from the synced data.
import { loadCore, loadWeekly } from '../lib/data.js';
import { store } from '../lib/store.js';
import { auth } from '../lib/auth.js';
import { MSG } from '../lib/messages.js';
import { esc, fmt, pct, posBadge, injuryBadge, playerLink, skeleton, emptyState, timeAgo, toast } from '../lib/ui.js';
import { listLeagues, leagueName, sourceName, toolContext, myTeamId, teamName, slotStatus, staleDays, ownerMap, isStarting } from '../lib/league.js';
import { enrichRoster, lineupCheck, waiverList, weekOf } from '../lib/analysis.js';
import { allValues } from '../lib/proj.js';
import { gameInfo, matchupTone } from '../lib/matchup.js';
import { simulateSeason, powerRankings, draftGrades, currentMatchup } from '../lib/sim.js';
import { yahooRankMap, yahooRanksVisible } from '../lib/boards.js';
import { matchLeague } from '../lib/yahoo.js';
import { importSleeperLeague, sleeperLeaguesForUser, importEspnLeague } from '../lib/imports.js';

const ui = { key: null };

export async function render(root, params) {
  root.innerHTML = skeleton(4);
  const [db, weekly] = await Promise.all([loadCore(), loadWeekly()]);
  if (params?.[0]) ui.key = params[0];
  draw(root, db, weekly);
}

function draw(root, db, weekly) {
  const leagues = listLeagues();
  if (!leagues.length) {
    root.innerHTML = `<div class="page stack">
      <div class="page-head"><div><h1>My Teams</h1></div></div>
      ${emptyState(MSG.noLeagues, '<div class="row" style="justify-content:center"><a class="btn btn-primary" href="#import-yahoo">Import Yahoo league</a></div>')}
      ${importCardHTML()}
    </div>`;
    bindImports(root, db, weekly);
    return;
  }
  let lg = leagues.find((l) => l.key === ui.key) || leagues.find((l) => l.key === store.get().activeLeague) || leagues[0];
  ui.key = lg.key;
  // Re-match players against today's data (new rookies, trades) without saving noise.
  const { unmatched } = matchLeague(lg, db);
  const ctx = toolContext(lg);
  const mine = myTeamId(lg);
  const me = (lg.teams || []).find((t) => String(t.team_id) === mine) || null;
  const wk = weekOf(lg, db);
  const days = staleDays(lg);
  const src = sourceName(lg.source);

  root.innerHTML = `<div class="page stack">
    <div class="page-head"><div><h1>My Teams</h1><p>${esc(leagueName(lg))} · ${esc(src)} · ${esc(ctx.formatName)}</p></div>
      <div class="row">${lg.source === 'yahoo' ? '<a class="btn btn-sm" href="#import-yahoo">Sync from Yahoo</a>' : '<button type="button" class="btn btn-sm" id="myteams-refresh-btn">Refresh</button>'}<button type="button" class="btn btn-sm btn-ghost" id="myteams-remove-btn">Remove league</button></div></div>
    ${leagues.length > 1 ? `<nav class="subnav" aria-label="Leagues">${leagues.map((l) => `<a href="#myteams/${encodeURIComponent(l.key)}" aria-current="${l.key === lg.key}">${esc(leagueName(l))}</a>`).join('')}</nav>` : ''}
    ${days !== null && days > 7 && lg.source === 'yahoo' ? `<p class="msg warn">${esc(MSG.staleData)} <a href="#import-yahoo">Sync now</a></p>` : ''}
    ${unmatched.length ? `<p class="msg warn">${esc(MSG.unmatchedPlayers(unmatched.length))} <button type="button" class="link-btn" id="myteams-match-btn">${esc(MSG.unmatchedLink)}</button></p>` : ''}
    ${!mine ? `<div class="card"><div class="field"><label for="myteams-myteam">Which team is yours?</label><select id="myteams-myteam"><option value="">Choose your team…</option>${(lg.teams || []).map((t) => `<option value="${esc(t.team_id)}">${esc(t.name)}${t.manager ? ` (${esc(t.manager)})` : ''}</option>`).join('')}</select></div></div>` : ''}
    <nav class="subnav" aria-label="Sections">${[['league-card', 'League'], ['roster', 'My roster'], ['lineup', 'Lineup check'], ['standings', 'Standings'], ['power', 'Power rankings'], ['others', 'Other teams'], ['waivers', 'Waivers'], ['transactions', 'Transactions'], ['draft', 'Draft recap'], ['portfolio', 'Portfolio']].map(([id, label]) => `<button type="button" data-jump="myteams-${id}">${label}</button>`).join('')}</nav>
    ${leagueCardHTML(lg, db, ctx, me, wk, src)}
    <div class="grid grid-2">
      <section class="card span-2" id="myteams-roster" aria-labelledby="myteams-roster-h">${rosterHTML(lg, db, ctx, mine)}</section>
      <section class="card" id="myteams-lineup" aria-labelledby="myteams-lineup-h">${lineupHTML(lg, db, ctx, mine)}</section>
      <section class="card" id="myteams-waivers" aria-labelledby="myteams-waivers-h">${waiversHTML(lg, db, ctx)}</section>
      <section class="card span-2" id="myteams-standings" aria-labelledby="myteams-standings-h"><h2 id="myteams-standings-h">Standings and playoff odds</h2><div id="myteams-standings-body">${skeletonRows()}</div></section>
      <section class="card span-2" id="myteams-power" aria-labelledby="myteams-power-h"><h2 id="myteams-power-h">Power rankings</h2><div id="myteams-power-body">${skeletonRows()}</div></section>
      <section class="card span-2" id="myteams-others" aria-labelledby="myteams-others-h">${othersHTML(lg, db, ctx, mine)}</section>
      <section class="card span-2" id="myteams-transactions" aria-labelledby="myteams-transactions-h">${transactionsHTML(lg, db)}</section>
      <section class="card span-2" id="myteams-draft" aria-labelledby="myteams-draft-h"><h2 id="myteams-draft-h">Draft recap</h2><div id="myteams-draft-body">${skeletonRows()}</div></section>
      <section class="card span-2" id="myteams-portfolio" aria-labelledby="myteams-portfolio-h">${portfolioHTML(db, ctx)}</section>
    </div>
    ${importCardHTML()}
  </div>`;

  root.querySelectorAll('img.team-logo').forEach((img) => img.addEventListener('error', () => img.remove()));
  // Heavier parts after first paint.
  setTimeout(() => {
    if (!root.isConnected) return;
    const st = root.querySelector('#myteams-standings-body');
    if (st) st.innerHTML = standingsHTML(lg, db, ctx, mine);
    const pw = root.querySelector('#myteams-power-body');
    if (pw) pw.innerHTML = powerHTML(lg, db, ctx, mine);
    const dr = root.querySelector('#myteams-draft-body');
    if (dr) dr.innerHTML = draftHTML(lg, db, ctx, weekly, mine);
  }, 30);

  root.querySelectorAll('[data-jump]').forEach((b) => b.addEventListener('click', () => {
    root.querySelector(`#${b.dataset.jump}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  root.querySelectorAll('[data-trade]').forEach((b) => b.addEventListener('click', () => {
    store.setActiveLeague(lg.key);
    location.hash = `#trade/${encodeURIComponent(b.dataset.trade)}`;
  }));
  root.querySelector('#myteams-myteam')?.addEventListener('change', (e) => {
    if (!e.target.value) return;
    lg = store.getLeague(lg.key);
    lg.league.my_team_id = e.target.value;
    store.saveLeague(lg);
    draw(root, db, weekly);
  });
  root.querySelector('#myteams-match-btn')?.addEventListener('click', async () => {
    const { openMatcher } = await import('./import-yahoo.js');
    openMatcher(db, lg.key, () => { const fresh = store.getLeague(lg.key); matchLeague(fresh, db); store.saveLeague(fresh); draw(root, db, weekly); });
  });
  root.querySelector('#myteams-remove-btn')?.addEventListener('click', () => {
    if (!confirm(`Remove ${leagueName(lg)} from AidenFF? You can import it again any time.`)) return;
    store.removeLeague(lg.key);
    ui.key = null;
    draw(root, db, weekly);
  });
  root.querySelector('#myteams-refresh-btn')?.addEventListener('click', async (e) => {
    e.target.disabled = true;
    try {
      const fresh = lg.source === 'sleeper' ? await importSleeperLeague(lg.league.league_id, db) : await importEspnLeague(lg.league.league_id, lg.league.season, db);
      if (lg.league.my_team_id && !fresh.league.my_team_id) fresh.league.my_team_id = lg.league.my_team_id;
      fresh.matches = lg.matches || {};
      store.saveLeague(fresh);
      toast(MSG.resynced(leagueName(fresh)).replace('from Yahoo', `from ${sourceName(fresh.source)}`));
      draw(root, db, weekly);
    } catch (err) {
      toast(err.friendly ? err.message : MSG.generalError, 'bad');
      e.target.disabled = false;
    }
  });
  bindImports(root, db, weekly);
}

function skeletonRows() { return '<div aria-busy="true"><div class="skeleton skeleton-line"></div><div class="skeleton skeleton-line"></div><div class="skeleton skeleton-line"></div></div>'; }

// League card ------------------------------------------------------------------
export function matchupHTML(mu, src, idPrefix = 'myteams') {
  if (!mu) return '<p class="muted">No matchup found for this week.</p>';
  const proj = (v) => (v === null ? '—' : fmt(v, 1));
  return `<div class="matchup" id="${idPrefix}-matchup">
      <div class="side"><div class="team-name">${esc(mu.me.name)}</div><div class="score">${fmt(mu.myScore, 1)}</div><div class="proj">${esc(src)} proj ${proj(mu.srcMy)} · AidenFF ${fmt(mu.ourMy, 1)}</div></div>
      <div class="vs">vs</div>
      <div class="side right"><div class="team-name">${esc(mu.opp.name)}</div><div class="score">${fmt(mu.oppScore, 1)}</div><div class="proj">${esc(src)} proj ${proj(mu.srcOpp)} · AidenFF ${fmt(mu.ourOpp, 1)}</div></div>
    </div>
    <div class="winbar" role="img" aria-label="Win chance ${pct(mu.winP)}"><span style="width:${(mu.winP * 100).toFixed(0)}%"></span></div>
    <p class="muted small">Win chance about ${pct(mu.winP)} based on projected totals.</p>`;
}

function leagueCardHTML(lg, db, ctx, me, wk, src) {
  const mu = currentMatchup(lg, db, ctx, wk);
  const n = (lg.teams || []).length;
  return `<section class="card" id="myteams-league-card" aria-labelledby="myteams-league-h">
    <div class="card-head">
      <div class="row">${me?.logo_url ? `<img class="team-logo" src="${esc(me.logo_url)}" alt="" width="36" height="36" loading="lazy" referrerpolicy="no-referrer">` : ''}<div><h2 id="myteams-league-h">${esc(me ? me.name : leagueName(lg))}</h2><small>${esc(leagueName(lg))}${me?.manager ? ` · ${esc(me.manager)}` : ''}</small></div></div>
      <small id="myteams-last-synced">${esc(MSG.lastSynced(timeAgo(lg.syncedAt || lg.updatedAt), src))}${lg.source === 'yahoo' ? ' · <a href="#import-yahoo">Sync</a>' : ''}</small>
    </div>
    ${me ? `<div class="stat-row">
      <div class="stat"><div class="label">Record</div><div class="value">${esc(me.wins ?? 0)}-${esc(me.losses ?? 0)}${Number(me.ties) ? `-${esc(me.ties)}` : ''}</div></div>
      <div class="stat"><div class="label">Standing</div><div class="value">${me.rank ? `${esc(me.rank)} of ${n}` : '—'}</div></div>
      <div class="stat"><div class="label">Points for</div><div class="value">${fmt(me.points_for, 1)}</div></div>
      <div class="stat"><div class="label">Streak</div><div class="value">${esc(me.streak || '—')}</div></div>
      ${me.faab_left !== undefined && me.faab_left !== null && me.faab_left !== '' ? `<div class="stat"><div class="label">FAAB left</div><div class="value">$${esc(me.faab_left)}</div></div>` : ''}
    </div>` : ''}
    <h3 style="margin-top:.8rem">Week ${esc(wk)} matchup</h3>
    ${matchupHTML(mu, src)}
  </section>`;
}

// Roster ---------------------------------------------------------------------
function rosPosRanks(db, ctx) {
  const vals = allValues(db, ctx.scoring, ctx.lastWeek);
  const byPos = {};
  for (const p of db.players) (byPos[p.pos] ||= []).push([p.id, vals.get(p.id)?.ros || 0]);
  const m = new Map();
  for (const list of Object.values(byPos)) list.sort((a, b) => b[1] - a[1]).forEach(([id], i) => m.set(id, i + 1));
  return m;
}

const SLOT_ORDER = { QB: 1, WR: 2, RB: 3, TE: 4, 'W/R/T': 5, FLEX: 5, 'W/R': 5, 'W/T': 5, 'Q/W/R/T': 6, SUPERFLEX: 6, K: 7, DEF: 8, BN: 20, IR: 30, TAXI: 31 };

function rosterHTML(lg, db, ctx, mine) {
  if (!mine) return '<h2 id="myteams-roster-h">My roster</h2><p class="muted">Pick your team above to see your roster.</p>';
  const players = enrichRoster(lg, mine, db, ctx).sort((a, b) => (SLOT_ORDER[String(a.slot).toUpperCase()] ?? 10) - (SLOT_ORDER[String(b.slot).toUpperCase()] ?? 10));
  const myRanks = rosPosRanks(db, ctx);
  const showY = yahooRanksVisible() && (lg.rankings || []).length;
  const yr = showY ? yahooRankMap(lg, 'ros_projected') : new Map();
  const rows = players.map((p) => {
    const gi = p.p ? gameInfo(db, p.p, weekOf(lg, db)) : { none: true, text: '' };
    const status = slotStatus(p.slot);
    const y = p.pid ? yr.get(p.pid) : null;
    return `<tr class="${status === 'BN' || status === 'IR' ? 'bench-row' : ''}">
      <td>${esc(p.slot || 'BN')}</td>
      <td><div class="player-cell">${p.p ? playerLink(p.p, p.name) : `${esc(p.name)} <span class="badge bad">Not matched</span>`} ${injuryBadge(p.injury)} ${p.onBye ? '<span class="badge bye">BYE</span>' : ''}</div></td>
      <td>${posBadge(p.pos)}</td>
      <td>${esc(p.nflTeam || '')}</td>
      <td>${esc(gi.none ? gi.text : gi.oppText)}${gi.rank ? ` <span class="badge ${matchupTone(gi.rank)}">${esc(gi.rankText.replace(/ vs \w+$/, ''))}</span>` : ''}</td>
      <td class="num">${fmt(p.proj)}</td>
      <td class="num">${p.pid ? `${esc(p.pos)}${myRanks.get(p.pid) ?? '—'}` : '—'}</td>
      ${showY ? `<td class="num">${y ? `${esc(y.position || p.pos)}${y.rank}` : '—'}</td>` : ''}
      <td class="num">${p.pointsSeason !== undefined && p.pointsSeason !== null && p.pointsSeason !== '' ? fmt(p.pointsSeason, 1) : '—'}</td>
    </tr>`;
  }).join('');
  const total = players.filter(isStarting).reduce((a, p) => a + p.proj, 0);
  return `<div class="card-head"><h2 id="myteams-roster-h">My roster</h2><small>Starters project ${fmt(total, 1)} points</small></div>
    <div class="table-wrap"><table id="myteams-roster-table"><caption class="visually-hidden">My roster</caption>
    <thead><tr><th scope="col">Slot</th><th scope="col">Player</th><th scope="col">Pos</th><th scope="col">Team</th><th scope="col">Week ${esc(weekOf(lg, db))}</th><th scope="col" class="num">Proj</th><th scope="col" class="num" title="AidenFF rest-of-season position rank">My ROS rank</th>${showY ? '<th scope="col" class="num" title="Yahoo rest-of-season position rank, from your import. Private to you.">Yahoo ROS <span class="badge private">Private</span></th>' : ''}<th scope="col" class="num">Season pts</th></tr></thead>
    <tbody>${rows}</tbody></table></div>
    ${!yahooRanksVisible() && (lg.rankings || []).length ? '<p class="muted small">Log in to see Yahoo\'s ranks next to yours. They are shown only inside your account.</p>' : ''}`;
}

function lineupHTML(lg, db, ctx, mine) {
  if (!mine) return '<h2 id="myteams-lineup-h">Lineup check</h2><p class="muted">Pick your team above.</p>';
  const check = lineupCheck(lg, db, ctx, mine);
  const best = check.best.lineup.map((x) => `<li><span class="badge">${esc(x.slot.label)}</span> ${x.player ? (x.player.p ? playerLink(x.player.p, x.player.name) : esc(x.player.name)) : '<span class="muted">Empty</span>'}<span class="spacer"></span><small>${x.player ? fmt(x.player.proj) : ''}</small></li>`).join('');
  return `<h2 id="myteams-lineup-h">Lineup check</h2>
    <div class="stack" id="myteams-lineup-msgs">
      ${check.warnings.map((w) => `<p class="msg bad">${esc(w.text)}</p>`).join('')}
      ${check.swaps.length ? check.swaps.map((s) => `<p class="msg warn">${esc(s.text)}</p>`).join('') : `<p class="msg good">${esc(MSG.lineupGood)}</p>`}
    </div>
    <details><summary>Best lineup: ${fmt(check.best.total, 1)} points</summary><ul class="list">${best}</ul></details>
    <p><a href="#startsit">Compare players in Start/Sit</a></p>`;
}

function waiversHTML(lg, db, ctx) {
  const all = waiverList(lg, db, ctx, { limit: 60 });
  const per = {};
  const rows = all.rows.filter((r) => (per[r.p.pos] = (per[r.p.pos] || 0) + 1) <= 3).slice(0, 10);
  const { faabLeft } = all;
  if (!rows.length) return `<h2 id="myteams-waivers-h">Waivers</h2>${emptyState('No free agents with projections.')}`;
  return `<div class="card-head"><h2 id="myteams-waivers-h">Waivers</h2><a href="#waivers">See all</a></div>
    <div class="table-wrap"><table><caption class="visually-hidden">Top free agents</caption><thead><tr><th scope="col">Player</th><th scope="col">Pos</th><th scope="col" class="num">ROS</th><th scope="col" class="num">Gain</th><th scope="col" class="num">Bid</th></tr></thead>
    <tbody>${rows.map((r) => `<tr><td>${playerLink(r.p)} ${injuryBadge(r.p.injury)}</td><td>${esc(r.p.pos)}</td><td class="num">${fmt(r.v.ros, 0)}</td><td class="num">${r.gain > 0.05 ? `+${fmt(r.gain)}` : '—'}</td><td class="num">${r.bid !== null ? `$${r.bid}` : `${r.pct}%`}</td></tr>`).join('')}</tbody></table></div>
    ${faabLeft !== null ? `<p class="muted small">Bids from your $${esc(faabLeft)} FAAB left.</p>` : ''}`;
}

// Standings, power rankings ------------------------------------------------------
function standingsHTML(lg, db, ctx, mine) {
  if (!(lg.teams || []).length) return emptyState(MSG.missingSection('teams'));
  const sim = simulateSeason(lg, db, ctx, { runs: 4000 });
  // Show the current standings order; the odds columns say where it's heading.
  sim.rows.sort((a, b) => (Number(a.yahooRank) || 99) - (Number(b.yahooRank) || 99) || (b.wins + b.ties / 2) - (a.wins + a.ties / 2) || b.pf - a.pf);
  const note = sim.weeksLeft === 0
    ? 'The regular season is over, so these are the final standings.'
    : `Simulated ${sim.weeksLeft} remaining week${sim.weeksLeft === 1 ? '' : 's'} 4,000 times using each roster's projections. Top ${sim.spots} make the playoffs.${sim.guessed ? ' Future matchups follow the league\'s round-robin pattern.' : ''}`;
  return `<p class="muted small">${esc(note)}</p>
    <div class="table-wrap"><table id="myteams-standings-table"><caption class="visually-hidden">Standings and playoff odds</caption>
    <thead><tr><th scope="col" class="num">Rank</th><th scope="col">Team</th><th scope="col">Record</th><th scope="col" class="num">Points for</th><th scope="col" class="num">Proj wins</th><th scope="col" class="num">Playoffs</th><th scope="col" class="num">1st place</th></tr></thead>
    <tbody>${sim.rows.map((r, i) => `<tr class="${r.team_id === mine ? 'mine-row' : ''}${i === sim.spots ? ' tier-break' : ''}"><td class="num">${esc(r.yahooRank ?? i + 1)}</td><td>${esc(r.name)}</td><td>${r.wins}-${r.losses}${r.ties ? `-${r.ties}` : ''}</td><td class="num">${fmt(r.pf, 1)}</td><td class="num">${fmt(r.projWins, 1)}</td><td class="num">${pct(r.playoffPct)}</td><td class="num">${pct(r.firstPct)}</td></tr>`).join('')}</tbody></table></div>`;
}

function powerHTML(lg, db, ctx, mine) {
  const rows = powerRankings(lg, db, ctx);
  if (!rows.length) return emptyState('No teams yet.');
  return `<p class="muted small">All-play record counts every week as if you played every team. Strength is the expected weekly points of each team's best lineup for the rest of the season.</p>
    <div class="table-wrap"><table id="myteams-power-table"><caption class="visually-hidden">Power rankings</caption>
    <thead><tr><th scope="col" class="num">#</th><th scope="col">Team</th><th scope="col">All-play</th><th scope="col" class="num">Points for</th><th scope="col" class="num">ROS strength</th></tr></thead>
    <tbody>${rows.map((r, i) => `<tr class="${r.team_id === mine ? 'mine-row' : ''}"><td class="num">${i + 1}</td><td>${esc(r.name)}</td><td>${r.allPlay.w}-${r.allPlay.l}${r.allPlay.t ? `-${r.allPlay.t}` : ''} <small>(${pct(r.allPlayPct)})</small></td><td class="num">${fmt(r.pf, 1)}</td><td class="num">${fmt(r.strength, 1)}</td></tr>`).join('')}</tbody></table></div>`;
}

// Other teams --------------------------------------------------------------------
function othersHTML(lg, db, ctx, mine) {
  const teams = (lg.teams || []).filter((t) => String(t.team_id) !== mine);
  return `<h2 id="myteams-others-h">Other teams</h2>
    ${teams.length ? teams.map((t) => {
      const players = enrichRoster(lg, t.team_id, db, ctx).sort((a, b) => (SLOT_ORDER[String(a.slot).toUpperCase()] ?? 10) - (SLOT_ORDER[String(b.slot).toUpperCase()] ?? 10));
      return `<details class="team-details"><summary>${esc(t.name)} <small>${t.manager ? `${esc(t.manager)} · ` : ''}${esc(t.wins ?? 0)}-${esc(t.losses ?? 0)}${Number(t.ties) ? `-${esc(t.ties)}` : ''}</small></summary>
        <div class="row" style="margin-bottom:.5rem"><button type="button" class="btn btn-sm btn-primary" data-trade="${esc(t.team_id)}">Trade with this team</button></div>
        <div class="table-wrap"><table><caption class="visually-hidden">${esc(t.name)} roster</caption><thead><tr><th scope="col">Slot</th><th scope="col">Player</th><th scope="col">Pos</th><th scope="col" class="num">Proj</th><th scope="col" class="num">ROS</th></tr></thead>
        <tbody>${players.map((p) => `<tr><td>${esc(p.slot || 'BN')}</td><td>${p.p ? playerLink(p.p, p.name) : esc(p.name)} ${injuryBadge(p.injury)}</td><td>${esc(p.pos)}</td><td class="num">${fmt(p.proj)}</td><td class="num">${fmt(p.ros, 0)}</td></tr>`).join('')}</tbody></table></div>
      </details>`;
    }).join('') : emptyState('No other teams in this league yet.')}`;
}

// Transactions and draft -----------------------------------------------------------
function transactionsHTML(lg, db) {
  const tx = (lg.transactions || []).slice(0, 40);
  const item = (t) => {
      const p = t.pid ? db.player(t.pid) : null;
      const kind = String(t.type || '').toLowerCase();
      return `<li><span class="badge ${kind.includes('add') ? 'good' : kind.includes('drop') ? 'bad' : ''}">${esc(t.type || '')}</span> ${p ? playerLink(p, t.player || p.name) : esc(t.player || '')} <small>${esc(teamName(lg, t.team_id))}</small><span class="spacer"></span><small>${esc(t.date || '')}</small></li>`;
  };
  return `<h2 id="myteams-transactions-h">Transactions</h2>
    ${tx.length ? `<ul class="list">${tx.slice(0, 8).map(item).join('')}</ul>${tx.length > 8 ? `<details><summary>Show ${tx.length - 8} more</summary><ul class="list">${tx.slice(8).map(item).join('')}</ul></details>` : ''}` : emptyState(lg.source === 'yahoo' ? MSG.missingSection('transactions') : 'No transactions yet.')}`;
}
function draftHTML(lg, db, ctx, weekly, mine) {
  const rows = draftGrades(lg, db, ctx, weekly);
  if (!rows.length) return emptyState(lg.source === 'yahoo' ? MSG.missingSection('draft') : 'No draft results yet.');
  const pickText = (p) => (p ? `${p.pid ? playerLink(db.player(p.pid), p.player) : esc(p.player || '')} <small>(round ${esc(p.round)})</small>` : '—');
  const myPicks = rows.find((r) => r.team_id === mine)?.picks || [];
  return `<p class="muted small">Grades compare each team's picks by points so far plus rest-of-season projections.</p>
    <div class="table-wrap"><table id="myteams-draft-table"><caption class="visually-hidden">Draft grades</caption><thead><tr><th scope="col">Team</th><th scope="col">Grade</th><th scope="col">Best pick</th><th scope="col">Biggest miss</th></tr></thead>
    <tbody>${rows.map((r) => `<tr class="${r.team_id === mine ? 'mine-row' : ''}"><td>${esc(r.name)}</td><td><strong>${esc(r.grade)}</strong></td><td>${pickText(r.best)}</td><td>${pickText(r.worst)}</td></tr>`).join('')}</tbody></table></div>
    ${myPicks.length ? `<details><summary>My picks</summary><ul class="list">${myPicks.map((p) => `<li><small>${esc(p.round)}.${esc(p.pick)}</small> ${p.pid ? playerLink(db.player(p.pid), p.player) : esc(p.player || '')}<span class="spacer"></span><small>${fmt(p.value, 0)} pts</small></li>`).join('')}</ul></details>` : ''}`;
}

// Portfolio -----------------------------------------------------------------------
function portfolioHTML(db, ctx) {
  const leagues = listLeagues().filter((l) => myTeamId(l));
  const own = new Map();
  for (const l of leagues) {
    const mine = myTeamId(l);
    for (const [pid, tid] of ownerMap(l)) {
      if (tid !== mine) continue;
      if (!own.has(pid)) own.set(pid, []);
      own.get(pid).push(leagueName(l));
    }
  }
  const vals = allValues(db, ctx.scoring, ctx.lastWeek);
  const rows = [...own.entries()].map(([pid, names]) => ({ p: db.player(pid), names, ros: vals.get(pid)?.ros || 0 })).filter((r) => r.p)
    .sort((a, b) => b.names.length - a.names.length || b.ros - a.ros);
  return `<h2 id="myteams-portfolio-h">Portfolio</h2>
    <p class="muted small">${leagues.length > 1 ? `Players you own across your ${leagues.length} leagues.` : 'Import more leagues to see which players you own across all of them.'}</p>
    ${rows.length ? `<div class="table-wrap"><table id="myteams-portfolio-table"><caption class="visually-hidden">Players I own across leagues</caption><thead><tr><th scope="col">Player</th><th scope="col">Pos</th><th scope="col" class="num">Leagues</th><th scope="col">Where</th></tr></thead>
    <tbody>${rows.slice(0, 60).map((r) => `<tr><td>${playerLink(r.p)} ${injuryBadge(r.p.injury)}</td><td>${esc(r.p.pos)}</td><td class="num">${r.names.length}</td><td><small>${r.names.map(esc).join(', ')}</small></td></tr>`).join('')}</tbody></table></div>` : ''}`;
}

// Extra imports ------------------------------------------------------------------
function importCardHTML() {
  const season = new Date().getMonth() < 2 ? new Date().getFullYear() - 1 : new Date().getFullYear();
  return `<section class="card stack" id="myteams-import" aria-labelledby="myteams-import-h">
    <h2 id="myteams-import-h">Add a Sleeper or ESPN league</h2>
    <p class="muted small">Yahoo leagues always come in through <a href="#import-yahoo">Import Yahoo</a> with Claude in Chrome.</p>
    <div class="grid grid-2">
      <form class="stack" id="sleeper-user-form"><div class="field"><label for="sleeper-username">Sleeper username</label><input id="sleeper-username" type="text" autocomplete="off" placeholder="your_sleeper_name"></div><div class="row"><button type="submit" class="btn" id="sleeper-find-btn">Find my leagues</button></div><div id="sleeper-league-list"></div></form>
      <form class="stack" id="sleeper-id-form"><div class="field"><label for="sleeper-league-id">Sleeper league ID</label><input id="sleeper-league-id" type="text" inputmode="numeric" autocomplete="off" placeholder="1048123456789012345"></div><div class="row"><button type="submit" class="btn" id="sleeper-import-btn">Import Sleeper league</button></div></form>
      <form class="stack" id="espn-form"><div class="inline-fields"><div class="field"><label for="espn-league-id">ESPN league ID (public leagues)</label><input id="espn-league-id" type="text" inputmode="numeric" autocomplete="off" placeholder="12345678"></div><div class="field"><label for="espn-season">Season</label><input id="espn-season" type="number" value="${season}" min="2018" max="2100"></div></div><div class="row"><button type="submit" class="btn" id="espn-import-btn">Import ESPN league</button></div></form>
    </div>
    <p class="result-line" id="extra-import-result" aria-live="polite"></p>
  </section>`;
}

function bindImports(root, db, weekly) {
  const out = root.querySelector('#extra-import-result');
  const done = (lg, note = '') => {
    const existing = store.getLeague(lg.key);
    if (existing) { lg.matches = existing.matches || {}; if (!lg.league.my_team_id) lg.league.my_team_id = existing.league?.my_team_id || ''; }
    const { unmatched } = matchLeague(lg, db);
    store.saveLeague(lg);
    ui.key = lg.key;
    out.textContent = `${existing ? MSG.resynced(leagueName(lg)).replace('from Yahoo', `from ${sourceName(lg.source)}`) : `Imported ${leagueName(lg)}: ${(lg.teams || []).length} teams.`}${unmatched.length ? ` ${MSG.unmatchedPlayers(unmatched.length)}` : ''}${!auth.user ? ` ${MSG.savedBeforeLogin}` : ''}${note}`;
    setTimeout(() => draw(root, db, weekly), 900);
  };
  const fail = (err) => { if (!err.friendly) console.error(err); out.textContent = err.friendly ? err.message : "Couldn't import that league. Check the ID and try again."; };
  const season = () => Number(root.querySelector('#espn-season')?.value) || db.season;
  root.querySelector('#sleeper-user-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = root.querySelector('#sleeper-username').value.trim();
    if (!name) return;
    out.textContent = 'Looking up Sleeper leagues…';
    try {
      const { user, leagues } = await sleeperLeaguesForUser(name, db.season);
      const list = root.querySelector('#sleeper-league-list');
      out.textContent = leagues.length ? '' : `No ${db.season} Sleeper leagues for ${name}.`;
      list.innerHTML = leagues.map((l) => `<div class="row"><span>${esc(l.name)}</span><span class="spacer"></span><button type="button" class="btn btn-sm" data-sleeper="${esc(l.league_id)}">Import</button></div>`).join('');
      list.querySelectorAll('[data-sleeper]').forEach((b) => b.addEventListener('click', async () => {
        out.textContent = 'Importing from Sleeper…';
        try { done(await importSleeperLeague(b.dataset.sleeper, db, { userId: user.user_id })); } catch (err) { fail(err); }
      }));
    } catch (err) { fail(err.status === 404 ? Object.assign(new Error('No Sleeper user with that name.'), { friendly: true }) : err); }
  });
  root.querySelector('#sleeper-id-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    out.textContent = 'Importing from Sleeper…';
    try { done(await importSleeperLeague(root.querySelector('#sleeper-league-id').value, db), ' Pick your team on My Teams.'); } catch (err) { fail(err); }
  });
  root.querySelector('#espn-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    out.textContent = 'Importing from ESPN…';
    try { done(await importEspnLeague(root.querySelector('#espn-league-id').value, season(), db), ' Pick your team on My Teams.'); } catch (err) { fail(err); }
  });
}
