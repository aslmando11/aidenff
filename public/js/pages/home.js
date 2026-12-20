// Home: this week at a glance across every league.
import { loadCore, loadNews, loadSleeper, loadMeta } from '../lib/data.js';
import { MSG } from '../lib/messages.js';
import { esc, fmt, injuryBadge, playerLink, skeleton, emptyState, timeAgo } from '../lib/ui.js';
import { listLeagues, leagueName, sourceName, toolContext, myTeamId, staleDays, ownerMap } from '../lib/league.js';
import { lineupCheck, waiverList, weekOf, injuryKind } from '../lib/analysis.js';
import { allValues } from '../lib/proj.js';
import { gameInfo, matchupTone } from '../lib/matchup.js';
import { currentMatchup } from '../lib/sim.js';
import { matchupHTML } from './myteams.js';

export async function render(root) {
  root.innerHTML = `<div class="page stack"><div class="page-head"><div><h1>This week at a glance</h1></div></div>${skeleton(5)}</div>`;
  const [db, news, sleeper, meta] = await Promise.all([loadCore(), loadNews(), loadSleeper(), loadMeta()]);
  if (!root.isConnected) return;
  const leagues = listLeagues();
  const yahoo = leagues.filter((l) => l.source === 'yahoo');
  const week = leagues.length ? weekOf(leagues[0], db) : db.week;

  root.innerHTML = `<div class="page stack">
    <div class="page-head"><div><h1>This week at a glance</h1><p>Week ${esc(week)} · ${esc(db.season)} season · Projections updated ${esc(timeAgo(meta.generated_at))} ago</p></div></div>
    ${yahooSyncLine(yahoo)}
    ${leagues.length ? '' : emptyState(MSG.noLeagues, '<div class="row" style="justify-content:center"><a class="btn btn-primary" href="#import-yahoo">Import Yahoo league</a><a class="btn" href="#myteams">Add Sleeper or ESPN</a></div>')}
    <div class="grid grid-2">
      ${leagues.length ? `<section class="card span-2" id="home-matchups" aria-labelledby="home-matchups-h"><h2 id="home-matchups-h">My matchups</h2>${matchupsHTML(leagues, db)}</section>` : ''}
      ${leagues.length ? `<section class="card" id="home-warnings" aria-labelledby="home-warnings-h"><h2 id="home-warnings-h">Lineup warnings</h2>${warningsHTML(leagues, db)}</section>` : ''}
      <section class="card" id="home-waivers" aria-labelledby="home-waivers-h">${waiversHTML(leagues, db, sleeper)}</section>
      <section class="card" id="home-news" aria-labelledby="home-news-h"><h2 id="home-news-h">Injury news</h2>${newsHTML(leagues, db, news)}</section>
      ${leagues.length ? '' : `<section class="card" id="home-best" aria-labelledby="home-best-h"><h2 id="home-best-h">Best matchups this week</h2>${bestMatchupsHTML(db, week)}</section>`}
    </div>
  </div>`;
}

function yahooSyncLine(yahoo) {
  if (!yahoo.length) return '';
  const latest = yahoo.reduce((a, l) => (new Date(l.syncedAt || 0) > new Date(a.syncedAt || 0) ? l : a), yahoo[0]);
  const stale = yahoo.some((l) => (staleDays(l) ?? 0) > 7);
  return `<p class="msg ${stale ? 'warn' : ''}" id="home-last-synced">${esc(MSG.lastSynced(timeAgo(latest.syncedAt || latest.updatedAt)))} · <a href="#import-yahoo">Sync</a>${stale ? `<br>${esc(MSG.staleData)}` : ''}</p>`;
}

function matchupsHTML(leagues, db) {
  return leagues.map((lg) => {
    const ctx = toolContext(lg);
    const wk = weekOf(lg, db);
    const head = `<div class="card-head"><h3><a href="#myteams/${encodeURIComponent(lg.key)}">${esc(leagueName(lg))}</a></h3><small>${esc(sourceName(lg.source))} · week ${esc(wk)}</small></div>`;
    if (!myTeamId(lg)) return `<div class="home-league">${head}<p class="muted">Pick your team on <a href="#myteams/${encodeURIComponent(lg.key)}">My Teams</a> to see your matchup.</p></div>`;
    return `<div class="home-league">${head}${matchupHTML(currentMatchup(lg, db, ctx, wk), sourceName(lg.source), `home-${lg.key.replace(/[^a-z0-9]/gi, '-')}`)}</div>`;
  }).join('');
}

function warningsHTML(leagues, db) {
  const items = [];
  for (const lg of leagues) {
    if (!myTeamId(lg)) continue;
    const check = lineupCheck(lg, db, toolContext(lg));
    const tag = leagues.length > 1 ? ` <small>${esc(leagueName(lg))}</small>` : '';
    for (const w of check.warnings) items.push(`<li class="tone-bad">${esc(w.text)}${tag}</li>`);
    for (const s of check.swaps.slice(0, 3)) items.push(`<li class="tone-warn">${esc(s.text)}${tag}</li>`);
  }
  if (!items.length) return `<p class="msg good">${esc(MSG.lineupGood)}</p>`;
  return `<ul class="list" id="home-warning-list">${items.join('')}</ul><p><a href="#myteams">Fix it on My Teams</a></p>`;
}

function waiversHTML(leagues, db, sleeper) {
  const lg = leagues.find((l) => l.source === 'yahoo') || leagues[0];
  if (lg) {
    // At most two per position so the list isn't all kickers.
    const per = {};
    const rows = waiverList(lg, db, toolContext(lg), { limit: 40 }).rows
      .filter((r) => !['out', 'ir', 'pup', 'suspended'].includes(injuryKind(r.p.injury)))
      .filter((r) => (per[r.p.pos] = (per[r.p.pos] || 0) + 1) <= 2).slice(0, 6);
    return `<div class="card-head"><h2 id="home-waivers-h">Top waiver adds</h2><a href="#waivers">See all</a></div>
      ${leagues.length > 1 ? `<p class="muted small">For ${esc(leagueName(lg))}</p>` : ''}
      ${rows.length ? `<ul class="list">${rows.map((r) => `<li>${playerLink(r.p)} <small>${esc(r.p.pos)} · ${esc(r.p.team || '')}</small> ${injuryBadge(r.p.injury)}<span class="spacer"></span><small>${r.bid !== null ? `bid $${r.bid}` : `${fmt(r.v.week)} pts`}</small></li>`).join('')}</ul>` : emptyState('No free agents with projections.')}`;
  }
  const trending = (sleeper.trending_add || []).map((t) => ({ p: db.player(t.id), count: t.count })).filter((t) => t.p).slice(0, 6);
  if (trending.length) {
    return `<div class="card-head"><h2 id="home-waivers-h">Trending adds</h2><a href="#waivers">See all</a></div>
      <ul class="list">${trending.map((t) => `<li>${playerLink(t.p)} <small>${esc(t.p.pos)} · ${esc(t.p.team || '')}</small><span class="spacer"></span><small>${t.count.toLocaleString()} adds</small></li>`).join('')}</ul>`;
  }
  return `<h2 id="home-waivers-h">Top waiver adds</h2><p class="muted">Import a league to see the best free agents for your roster.</p><p><a href="#waivers">Open Waivers</a></p>`;
}

function newsHTML(leagues, db, news) {
  const mine = new Set();
  for (const lg of leagues) {
    const tid = myTeamId(lg);
    if (!tid) continue;
    for (const [pid, owner] of ownerMap(lg)) if (owner === tid) mine.add(pid);
  }
  const items = (news.items || []).filter((n) => n.id);
  const ranked = items.map((n) => ({ n, mine: mine.has(n.id), sev: { Out: 3, IR: 3, Doubtful: 2, Questionable: 1 }[n.status] || 0 }))
    .filter((x) => x.mine || x.sev >= 2)
    .sort((a, b) => (b.mine - a.mine) || (b.sev - a.sev));
  if (!ranked.length) return emptyState('No new injury news.');
  return `<ul class="list" id="home-news-list">${ranked.slice(0, 10).map(({ n, mine: m }) => {
    const p = db.player(n.id);
    return `<li>${p ? playerLink(p, n.name) : esc(n.name)} <small>${esc(n.pos || '')} · ${esc(n.team || '')}</small> ${injuryBadge(n.status)}${m ? ' <span class="badge good">Your team</span>' : ''}<span class="spacer"></span><small>${esc(n.detail || '')}</small></li>`;
  }).join('')}</ul>`;
}

function bestMatchupsHTML(db, week) {
  const vals = allValues(db, toolContext(null).scoring, (db.meta.last_week || 18));
  const rows = db.players.filter((p) => ['QB', 'RB', 'WR', 'TE'].includes(p.pos) && (vals.get(p.id)?.week || 0) > 8)
    .map((p) => ({ p, gi: gameInfo(db, p, week), v: vals.get(p.id) }))
    .filter((r) => !r.gi.none && r.gi.rank && r.gi.rank <= 5)
    .sort((a, b) => b.v.week - a.v.week).slice(0, 8);
  if (!rows.length) return emptyState('No games this week.');
  return `<ul class="list">${rows.map((r) => `<li>${playerLink(r.p)} <small>${esc(r.p.pos)} · ${esc(r.gi.oppText)}</small><span class="spacer"></span><span class="badge ${matchupTone(r.gi.rank)}">${esc(r.gi.rankText)}</span></li>`).join('')}</ul>`;
}

