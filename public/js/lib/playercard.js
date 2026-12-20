// Player card: bio, this week's outlook, ownership in your league, Yahoo
// ranks (private, from your own import), a weekly points chart and game log.
import { loadCore, loadWeekly, loadAdvanced } from './data.js';
import { allValues, sosText } from './proj.js';
import { points } from './scoring.js';
import { defaultLeague, toolContext, ownerMap, teamName, leagueName } from './league.js';
import { esc, fmt, openModal, posBadge, injuryBadge, skeletonLines, pct } from './ui.js';
import { weeklyChart } from './chart.js';
import { rankText } from './matchup.js';
import { yahooRanksVisible } from './boards.js';
import { STAT_LABELS } from './scoring.js';

const LOG_COLS = {
  QB: ['pass_cmp', 'pass_att', 'pass_yds', 'pass_td', 'pass_int', 'rush_att', 'rush_yds', 'rush_td'],
  RB: ['rush_att', 'rush_yds', 'rush_td', 'tgt', 'rec', 'rec_yds', 'rec_td', 'fum_lost'],
  WR: ['tgt', 'rec', 'rec_yds', 'rec_td', 'rush_att', 'rush_yds', 'fum_lost'],
  TE: ['tgt', 'rec', 'rec_yds', 'rec_td', 'fum_lost'],
  K: ['fg_0_19', 'fg_20_29', 'fg_30_39', 'fg_40_49', 'fg_50p', 'fg_miss', 'pat_made', 'pat_miss'],
  DEF: ['def_sack', 'def_int', 'def_fr', 'def_td', 'def_safety'],
};
const SHORT = {
  pass_cmp: 'Cmp', pass_att: 'Att', pass_yds: 'Pass yds', pass_td: 'Pass TD', pass_int: 'INT',
  rush_att: 'Car', rush_yds: 'Rush yds', rush_td: 'Rush TD', tgt: 'Tgt', rec: 'Rec', rec_yds: 'Rec yds', rec_td: 'Rec TD',
  fum_lost: 'Fum', fg_0_19: 'FG 0-19', fg_20_29: 'FG 20s', fg_30_39: 'FG 30s', fg_40_49: 'FG 40s', fg_50p: 'FG 50+',
  fg_miss: 'FG miss', pat_made: 'XP', pat_miss: 'XP miss', def_sack: 'Sack', def_int: 'INT', def_fr: 'FR', def_td: 'TD', def_safety: 'Safety',
};

export function yahooRanksFor(league, pid) {
  if (!yahooRanksVisible()) return []; // only inside a logged-in account
  if (!league || !Array.isArray(league.rankings)) return [];
  return league.rankings.filter((r) => r.pid === pid);
}

const VIEW_LABEL = { week_projected: 'This week', ros_projected: 'Rest of season', season_actual: 'Season so far' };

export async function openPlayerCard(id) {
  const dlg = openModal({ title: 'Player', html: skeletonLines(6), id: 'player-card' });
  dlg.classList.add('modal-wide');
  const db = await loadCore();
  const p = db.player(id);
  const body = dlg.querySelector('.modal-body');
  const title = dlg.querySelector('h2');
  if (!p) {
    title.textContent = 'Player not found';
    body.innerHTML = '<p>This player isn\'t in the current data.</p>';
    return;
  }
  title.textContent = p.name;
  const league = defaultLeague();
  const ctx = toolContext(league);
  const v = allValues(db, ctx.scoring, ctx.lastWeek).get(p.id) || {};
  const pr = db.proj[p.id];
  const game = p.team ? db.game(p.team, db.week) : null;
  const opp = game ? game.opp : null;
  const oppRank = opp && db.defense.ranks?.[opp] ? db.defense.ranks[opp][p.pos] : null;
  const owner = league ? ownerMap(league).get(p.id) : null;
  const ranks = yahooRanksFor(league, p.id);

  const facts = [
    p.team ? `${esc(p.team)}` : 'Free agent (NFL)',
    p.number ? `#${esc(p.number)}` : '',
    p.age ? `Age ${esc(p.age)}` : '',
    p.exp !== null && p.exp !== undefined ? (p.exp === 0 ? 'Rookie' : `${esc(p.exp)} yrs exp`) : '',
    p.bye ? `Bye week ${esc(p.bye)}` : '',
  ].filter(Boolean).join(' · ');

  let matchup = 'No game this week';
  if (game) {
    const implied = game.isHome ? game.home_implied : game.away_implied;
    matchup = `${game.isHome ? 'vs' : '@'} ${esc(opp)}${oppRank ? ` · ${esc(rankText(oppRank, p.pos))}` : ''}${implied ? ` · team total ${fmt(implied, 1)}` : ''}`;
  } else if (p.bye === db.week) matchup = 'Bye week';

  const ownership = league
    ? `<p class="muted">${esc(leagueName(league))}: ${owner ? `on <strong>${esc(teamName(league, owner))}</strong>` : '<strong>free agent</strong>'}</p>`
    : '';
  const yahooHTML = ranks.length ? `<div class="card-sub"><h3>Yahoo ranks <span class="badge private" title="From your own Yahoo import. Only you can see this.">Private</span></h3>
      <dl class="kv">${ranks.map((r) => `<dt>${esc(VIEW_LABEL[r.view] || r.view)}</dt><dd>${esc(r.position || p.pos)}${esc(r.rank)}</dd>`).join('')}</dl></div>` : '';

  body.innerHTML = `
    <div class="pc-head">
      ${p.headshot ? `<img class="headshot" src="${esc(p.headshot)}" alt="" width="72" height="72" loading="lazy" referrerpolicy="no-referrer">` : ''}
      <div>
        <p>${posBadge(p.pos)} ${facts}</p>
        ${p.injury ? `<p>${injuryBadge(p.injury)} ${esc(p.injury)}${p.injury_detail ? ` (${esc(p.injury_detail)})` : ''}${p.practice ? ` · ${esc(p.practice)}` : ''}</p>` : ''}
        ${ownership}
      </div>
    </div>
    <div class="stat-row">
      <div class="stat"><div class="label">Week ${esc(db.week)} projection</div><div class="value">${fmt(v.week)}</div><div class="sub">Floor ${fmt(v.floor)} · Ceiling ${fmt(v.ceil)}</div></div>
      <div class="stat"><div class="label">Matchup</div><div class="value stat-text">${matchup}</div></div>
      <div class="stat"><div class="label">Rest of season</div><div class="value">${fmt(v.ros, 0)}</div><div class="sub">${fmt(v.perGame)} per game · schedule ${esc(sosText(v.sos))}</div></div>
    </div>
    <p class="muted small">Scoring: ${esc(ctx.formatName)}${league ? ` (${esc(leagueName(league))})` : ''}.</p>
    ${yahooHTML}
    <div class="card-sub"><h3>Fantasy points by week, ${esc(db.season)}</h3><div id="pc-chart">${skeletonLines(3)}</div></div>
    <div class="card-sub"><h3>Season stats</h3><div id="pc-adv">${skeletonLines(2)}</div></div>
    <div class="card-sub"><h3>Game log</h3><div id="pc-log" class="table-wrap">${skeletonLines(3)}</div></div>`;

  body.querySelector('.headshot')?.addEventListener('error', (e) => e.target.remove());
  const [weekly, adv] = await Promise.all([loadWeekly(), loadAdvanced()]);
  if (!dlg.open) return;
  const rows = (weekly.players?.[p.id] || []).slice().sort((a, b) => a.w - b.w);
  const fmtIdx = { PPR: 0, HALF: 1, STD: 2 }[ctx.scoring.format] ?? 0;
  const pts = (r) => (ctx.scoring.custom ? points(r.s, ctx.scoring.values) : r.p?.[fmtIdx] ?? points(r.s, ctx.scoring.values));
  const maxWeek = Math.max(db.week - 1, ...rows.map((r) => r.w), 1);
  const byWeek = new Map(rows.map((r) => [r.w, r]));
  const weeks = [];
  for (let w = 1; w <= maxWeek; w++) {
    const r = byWeek.get(w);
    const value = r ? pts(r) : null;
    const label = r
      ? `<b>Week ${w} vs ${esc(r.o)}</b>${fmt(value)} pts`
      : `<b>Week ${w}</b>${p.bye === w ? 'Bye' : 'Did not play'}`;
    weeks.push({ week: w, value, label });
  }
  const played = weeks.filter((w) => w.value !== null);
  const avg = played.length ? played.reduce((a, w) => a + w.value, 0) / played.length : null;
  const chartEl = body.querySelector('#pc-chart');
  if (played.length) weeklyChart(chartEl, { weeks, avg, title: `${p.name} fantasy points by week. Average ${fmt(avg)}.` });
  else chartEl.innerHTML = '<p class="muted">No games played this season yet.</p>';

  // Season stats from advanced.json
  let a = adv.players?.[p.id];
  if (!a && rows.length && (p.pos === 'K' || p.pos === 'DEF')) a = kdefSeason(rows, p.pos, pts);
  const advEl = body.querySelector('#pc-adv');
  if (a) {
    const items = advItems(p.pos, a);
    advEl.innerHTML = `<dl class="kv kv-grid">${items.map(([k, val]) => `<div><dt>${esc(k)}</dt><dd>${val}</dd></div>`).join('')}</dl>`;
  } else advEl.innerHTML = '<p class="muted">No season stats yet.</p>';

  const cols = LOG_COLS[p.pos] || LOG_COLS.WR;
  const logEl = body.querySelector('#pc-log');
  if (rows.length) {
    logEl.innerHTML = `<table class="tbl compact"><caption class="visually-hidden">Game log for ${esc(p.name)}</caption><thead><tr><th scope="col">Wk</th><th scope="col">Opp</th><th scope="col" class="num">Pts</th>${cols.map((c) => `<th scope="col" class="num" title="${esc(STAT_LABELS[c] || c)}">${esc(SHORT[c] || c)}</th>`).join('')}${p.pos === 'DEF' ? '<th scope="col" class="num">Pts allowed</th>' : '<th scope="col" class="num">Snap %</th>'}</tr></thead>
      <tbody>${rows.slice().reverse().map((r) => `<tr><td>${r.w}</td><td>${esc(r.o)}</td><td class="num"><strong>${fmt(pts(r))}</strong></td>${cols.map((c) => `<td class="num">${r.s?.[c] ?? 0}</td>`).join('')}<td class="num">${p.pos === 'DEF' ? esc(r.pa ?? '') : (r.snap ? pct(r.snap) : '—')}</td></tr>`).join('')}</tbody></table>`;
  } else logEl.innerHTML = '<p class="muted">No games yet.</p>';
  void pr;
}

function kdefSeason(rows, pos, pts) {
  const sum = (k) => rows.reduce((t, r) => t + (r.s?.[k] || 0), 0);
  const fpts = rows.reduce((t, r) => t + pts(r), 0);
  const out = { g: rows.length, fpts, ppg: fpts / rows.length };
  if (pos === 'K') {
    out.fg_made = ['fg_0_19', 'fg_20_29', 'fg_30_39', 'fg_40_49', 'fg_50p'].reduce((t, k) => t + sum(k), 0);
    out.fg_att = out.fg_made + sum('fg_miss');
    out.fg_50 = sum('fg_50p');
    out.xp = sum('pat_made');
  } else {
    out.sack = sum('def_sack'); out.int = sum('def_int'); out.fr = sum('def_fr'); out.td = sum('def_td') + sum('def_ret_td');
    const pa = rows.map((r) => r.pa).filter((v) => v !== undefined && v !== null);
    out.pa = pa.length ? pa.reduce((t, v) => t + v, 0) / pa.length : null;
  }
  return out;
}

function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

export function advItems(pos, a) {
  const out = [['Games', a.g ?? '—'], ['Points per game', fmt(a.ppg)]];
  if (a.snap !== undefined) out.push(['Snap share', pct(a.snap)]);
  if (pos === 'QB') {
    out.push(['Pass yards', a.pass_yds ?? 0], ['Pass TD', a.pass_td ?? 0], ['INT', a.int ?? 0], ['Completion %', pct(a.cmp_pct)], ['Yards per attempt', fmt(a.ypa)], ['CPOE', fmt(a.cpoe)], ['EPA per dropback', fmt(a.epa_db, 2)], ['Rush yards', a.rush_yds ?? 0]);
  } else if (pos === 'RB') {
    out.push(['Carries', a.car ?? 0], ['Rush share', pct(a.rush_sh)], ['Yards per carry', fmt(a.ypc)], ['Rush TD', a.rush_td ?? 0], ['Targets', a.tgt ?? 0], ['Target share', pct(a.tgt_sh)], ['Red zone touches', (a.rz_car ?? 0) + (a.rz_tgt ?? 0)]);
  } else if (pos === 'WR' || pos === 'TE') {
    out.push(['Targets', a.tgt ?? 0], ['Target share', pct(a.tgt_sh)], ['Air yards share', pct(a.air_sh)], ['WOPR', fmt(a.wopr, 2)], ['Receptions', a.rec ?? 0], ['Rec yards', a.rec_yds ?? 0], ['Rec TD', a.rec_td ?? 0], ['Red zone targets', a.rz_tgt ?? 0]);
  } else if (pos === 'K') {
    out.push(['Total points', fmt(a.fpts)], ['Field goals', `${a.fg_made ?? 0} of ${a.fg_att ?? 0}`], ['50+ yard FGs', a.fg_50 ?? 0], ['Extra points', a.xp ?? 0]);
  } else if (pos === 'DEF') {
    out.push(['Total points', fmt(a.fpts)], ['Sacks', a.sack ?? 0], ['Interceptions', a.int ?? 0], ['Fumble recoveries', a.fr ?? 0], ['Touchdowns', a.td ?? 0], ['Points allowed per game', fmt(a.pa)]);
  }
  return out;
}
