// Simple extra imports on My Teams: Sleeper (username or league ID) and ESPN
// public leagues (league ID). Both are converted to the same league shape as a
// Yahoo import, so every tool works the same way.
import { leagueKey } from './store.js';

const SLEEPER = 'https://api.sleeper.app/v1';

async function getJSON(url) {
  const res = await fetch(url);
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`);
    err.status = res.status;
    try { err.body = await res.json(); } catch { /* not JSON */ }
    throw err;
  }
  return res.json();
}

// Sleeper -------------------------------------------------------------------
export async function sleeperLeaguesForUser(username, season) {
  const user = await getJSON(`${SLEEPER}/user/${encodeURIComponent(username.trim())}`);
  if (!user || !user.user_id) throw Object.assign(new Error('No Sleeper user with that name.'), { friendly: true });
  const leagues = await getJSON(`${SLEEPER}/user/${user.user_id}/leagues/nfl/${season}`);
  return { user, leagues: leagues || [] };
}

const SLEEPER_SLOT = { QB: 'QB', RB: 'RB', WR: 'WR', TE: 'TE', K: 'K', DEF: 'DEF', FLEX: 'W/R/T', WRRB_FLEX: 'W/R', REC_FLEX: 'W/T', SUPER_FLEX: 'Q/W/R/T', BN: 'BN', IR: 'IR', TAXI: 'TAXI' };

export async function importSleeperLeague(leagueId, db, { userId = null } = {}) {
  const id = String(leagueId).trim();
  if (!/^\d{6,25}$/.test(id)) throw Object.assign(new Error('A Sleeper league ID is a long number.'), { friendly: true });
  const [league, users, rosters, state] = await Promise.all([
    getJSON(`${SLEEPER}/league/${id}`),
    getJSON(`${SLEEPER}/league/${id}/users`),
    getJSON(`${SLEEPER}/league/${id}/rosters`),
    getJSON(`${SLEEPER}/state/nfl`).catch(() => null),
  ]);
  if (!league) throw Object.assign(new Error('No Sleeper league with that ID.'), { friendly: true });
  const season = Number(league.season);
  const currentWeek = state && String(state.season) === String(league.season) ? Math.max(1, Number(state.week) || 1) : 18;
  const weeks = Array.from({ length: Math.min(currentWeek, 18) }, (_, i) => i + 1);
  const weekly = await Promise.all(weeks.map((w) => getJSON(`${SLEEPER}/league/${id}/matchups/${w}`).catch(() => [])));
  const txWeeks = await Promise.all(weeks.map((w) => getJSON(`${SLEEPER}/league/${id}/transactions/${w}`).catch(() => [])));
  let picks = [];
  if (league.draft_id) picks = await getJSON(`${SLEEPER}/draft/${league.draft_id}/picks`).catch(() => []);

  const userById = new Map((users || []).map((u) => [u.user_id, u]));
  const teamName = (r) => {
    const u = userById.get(r.owner_id);
    return u?.metadata?.team_name || (u ? `${u.display_name}` : `Team ${r.roster_id}`);
  };
  const sc = league.scoring_settings || {};
  const fmt = sc.rec === 1 ? 'PPR' : sc.rec === 0.5 ? 'Half PPR' : 'Standard';
  const slots = (league.roster_positions || []).map((s) => SLEEPER_SLOT[s] || s);
  const playoffStart = Number(league.settings?.playoff_week_start) || 15;
  const playoffRounds = Number(league.settings?.playoff_round_type) === 2 ? 3 : Math.max(1, Math.ceil(Math.log2(Number(league.settings?.playoff_teams) || 6)));
  const pl = (sid) => db.bySleeper.get(String(sid)) || null;
  const pointsByWeek = new Map(); // `${w}:${roster}:${player}` -> pts

  const lg = {
    source: 'sleeper',
    league: {
      league_id: id, name: league.name, season, current_week: currentWeek, scoring_format: fmt,
      stat_values: sc, roster_slots: slots, num_teams: Number(league.total_rosters) || rosters.length,
      faab_budget: Number(league.settings?.waiver_budget) || 0, trade_deadline: league.settings?.trade_deadline ? `Week ${league.settings.trade_deadline}` : '',
      playoff_weeks: Array.from({ length: playoffRounds }, (_, i) => playoffStart + i),
      my_team_id: userId ? String(rosters.find((r) => r.owner_id === userId)?.roster_id ?? '') : '',
    },
    teams: [], rosters: [], matchups: [], transactions: [], draft: [], rankings: [], matches: {},
  };
  weekly.forEach((list, i) => {
    const w = i + 1;
    const byMatch = new Map();
    for (const m of list || []) {
      for (const [pid, pts] of Object.entries(m.players_points || {})) pointsByWeek.set(`${w}:${m.roster_id}:${pid}`, pts);
      if (m.matchup_id === null || m.matchup_id === undefined) continue;
      if (!byMatch.has(m.matchup_id)) byMatch.set(m.matchup_id, []);
      byMatch.get(m.matchup_id).push(m);
    }
    for (const pair of byMatch.values()) {
      if (pair.length !== 2) continue;
      const [a, b] = pair;
      const played = w < currentWeek || (a.points || 0) + (b.points || 0) > 0;
      lg.matchups.push({ week: w, team_a: String(a.roster_id), score_a: played ? a.points : null, team_b: String(b.roster_id), score_b: played ? b.points : null });
    }
  });
  for (const r of rosters) {
    const st = r.settings || {};
    lg.teams.push({
      team_id: String(r.roster_id), name: teamName(r), manager: userById.get(r.owner_id)?.display_name || '',
      logo_url: userById.get(r.owner_id)?.avatar ? `https://sleepercdn.com/avatars/thumbs/${userById.get(r.owner_id).avatar}` : '',
      wins: st.wins || 0, losses: st.losses || 0, ties: st.ties || 0,
      points_for: (st.fpts || 0) + (st.fpts_decimal || 0) / 100, points_against: (st.fpts_against || 0) + (st.fpts_against_decimal || 0) / 100,
      waiver_priority: st.waiver_position, faab_left: lg.league.faab_budget ? lg.league.faab_budget - (st.waiver_budget_used || 0) : null,
    });
    const reserve = new Set(r.reserve || []);
    const taxi = new Set(r.taxi || []);
    const starterList = r.starters || [];
    const players = (r.players || []).map((sid) => {
      const p = pl(sid);
      const si = starterList.indexOf(sid);
      const slot = si >= 0 ? slots[si] || 'BN' : reserve.has(sid) ? 'IR' : taxi.has(sid) ? 'TAXI' : 'BN';
      let season = 0;
      for (const w of weeks) season += pointsByWeek.get(`${w}:${r.roster_id}:${sid}`) || 0;
      return {
        sleeper_id: String(sid), yahoo_id: '', name: p?.name || String(sid), positions: p ? [p.pos] : [], nfl_team: p?.team || '',
        slot, injury: p?.injury || '', bye: p?.bye || 0,
        points_week: pointsByWeek.get(`${currentWeek}:${r.roster_id}:${sid}`) || 0, points_season: Math.round(season * 100) / 100,
        pid: p?.id || null,
      };
    });
    lg.rosters.push({ team_id: String(r.roster_id), players });
  }
  // Ranks from records.
  [...lg.teams].sort((a, b) => (b.wins - a.wins) || (b.points_for - a.points_for)).forEach((t, i) => { t.rank = i + 1; });
  txWeeks.flat().filter(Boolean).forEach((tx) => {
    const date = tx.status_updated ? new Date(tx.status_updated).toISOString().slice(0, 10) : '';
    for (const [sid, rid] of Object.entries(tx.adds || {})) lg.transactions.push({ date, type: tx.type === 'trade' ? 'trade' : 'add', team_id: String(rid), player: pl(sid)?.name || sid, sleeper_id: sid, pid: pl(sid)?.id || null });
    for (const [sid, rid] of Object.entries(tx.drops || {})) if (tx.type !== 'trade') lg.transactions.push({ date, type: 'drop', team_id: String(rid), player: pl(sid)?.name || sid, sleeper_id: sid, pid: pl(sid)?.id || null });
  });
  lg.transactions.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  lg.draft = (picks || []).map((p) => ({ round: p.round, pick: p.pick_no, team_id: String(p.roster_id), player: pl(p.player_id)?.name || `${p.metadata?.first_name || ''} ${p.metadata?.last_name || ''}`.trim(), sleeper_id: p.player_id, pid: pl(p.player_id)?.id || null }));
  lg.syncedAt = Date.now();
  lg.key = leagueKey('sleeper', id);
  return lg;
}

// ESPN ------------------------------------------------------------------------
const ESPN_TEAMS = { 1: 'ATL', 2: 'BUF', 3: 'CHI', 4: 'CIN', 5: 'CLE', 6: 'DAL', 7: 'DEN', 8: 'DET', 9: 'GB', 10: 'TEN', 11: 'IND', 12: 'KC', 13: 'LV', 14: 'LA', 15: 'MIA', 16: 'MIN', 17: 'NE', 18: 'NO', 19: 'NYG', 20: 'NYJ', 21: 'PHI', 22: 'ARI', 23: 'PIT', 24: 'LAC', 25: 'SF', 26: 'SEA', 27: 'TB', 28: 'WAS', 29: 'CAR', 30: 'JAX', 33: 'BAL', 34: 'HOU' };
const ESPN_POS = { 1: 'QB', 2: 'RB', 3: 'WR', 4: 'TE', 5: 'K', 16: 'DEF' };
const ESPN_SLOT = { 0: 'QB', 2: 'RB', 3: 'W/R', 4: 'WR', 5: 'W/T', 6: 'TE', 7: 'Q/W/R/T', 16: 'DEF', 17: 'K', 20: 'BN', 21: 'IR', 23: 'W/R/T' };
// Stat ids we're sure of; anything else keeps the standard value.
const ESPN_STATS = { 3: 'pass_yds', 4: 'pass_td', 20: 'pass_int', 24: 'rush_yds', 25: 'rush_td', 42: 'rec_yds', 43: 'rec_td', 53: 'rec', 72: 'fum_lost' };

export async function importEspnLeague(leagueId, season, db) {
  const id = String(leagueId).trim();
  if (!/^\d{1,12}$/.test(id)) throw Object.assign(new Error('An ESPN league ID is a number from the league URL (leagueId=…).'), { friendly: true });
  let data;
  try {
    data = await getJSON(`/api/espn?league=${id}&season=${season}`);
  } catch (err) {
    const msg = err.body?.message || (err.status === 404 && !err.body ? 'ESPN import needs the site to be deployed on Cloudflare Pages (it uses a small server function).' : "Couldn't load that ESPN league.");
    throw Object.assign(new Error(msg), { friendly: true });
  }
  const settings = data.settings || {};
  const items = settings.scoringSettings?.scoringItems || [];
  const values = {};
  for (const it of items) if (ESPN_STATS[it.statId]) values[ESPN_STATS[it.statId]] = it.points;
  const recPts = values.rec ?? 0;
  const fmt = recPts >= 1 ? 'PPR' : recPts >= 0.5 ? 'Half PPR' : 'Standard';
  const slotCounts = settings.rosterSettings?.lineupSlotCounts || {};
  const slots = Object.entries(slotCounts).filter(([sid, n]) => n > 0 && ESPN_SLOT[sid]).map(([sid, n]) => ({ slot: ESPN_SLOT[sid], count: n }));
  const currentWeek = Number(data.scoringPeriodId) || Number(data.status?.currentMatchupPeriod) || 1;
  const regWeeks = Number(settings.scheduleSettings?.matchupPeriodCount) || 14;
  const playoffTeams = Number(settings.scheduleSettings?.playoffTeamCount) || 4;
  const rounds = Math.max(1, Math.ceil(Math.log2(playoffTeams)));
  const members = new Map((data.members || []).map((m) => [m.id, m]));
  const lg = {
    source: 'espn',
    league: {
      league_id: id, name: settings.name || `ESPN league ${id}`, season: Number(season), current_week: currentWeek, scoring_format: fmt,
      stat_values: values, roster_slots: slots, num_teams: (data.teams || []).length,
      faab_budget: Number(settings.acquisitionSettings?.acquisitionBudget) || 0, trade_deadline: '',
      playoff_weeks: Array.from({ length: rounds }, (_, i) => regWeeks + 1 + i), my_team_id: '', playoff_teams: playoffTeams,
    },
    teams: [], rosters: [], matchups: [], transactions: [], draft: [], rankings: [], matches: {},
  };
  for (const t of data.teams || []) {
    const rec = t.record?.overall || {};
    const owner = members.get((t.owners || [])[0]);
    lg.teams.push({
      team_id: String(t.id), name: t.name || `${t.location || ''} ${t.nickname || ''}`.trim() || `Team ${t.id}`,
      manager: owner ? `${owner.firstName || ''} ${owner.lastName || ''}`.trim() || owner.displayName : '',
      logo_url: t.logo || '', wins: rec.wins || 0, losses: rec.losses || 0, ties: rec.ties || 0,
      points_for: rec.pointsFor || 0, points_against: rec.pointsAgainst || 0, rank: t.playoffSeed || t.rankCalculatedFinal || null,
      waiver_priority: t.waiverRank || null, faab_left: lg.league.faab_budget ? lg.league.faab_budget - (t.transactionCounter?.acquisitionBudgetSpent || 0) : null,
    });
    const players = (t.roster?.entries || []).map((e) => {
      const p = e.playerPoolEntry?.player || {};
      const pos = ESPN_POS[p.defaultPositionId] || '';
      const team = ESPN_TEAMS[p.proTeamId] || '';
      const ours = db.byEspn.get(String(p.id)) || (pos === 'DEF' && team ? db.player(`DEF-${team}`) : null);
      return {
        espn_id: String(p.id), yahoo_id: '', name: p.fullName || ours?.name || '', positions: pos ? [pos] : [], nfl_team: team,
        slot: ESPN_SLOT[e.lineupSlotId] || 'BN', injury: p.injuryStatus && p.injuryStatus !== 'ACTIVE' ? p.injuryStatus.replace('_', ' ').toLowerCase() : '',
        bye: ours?.bye || 0, points_week: 0, points_season: 0, pid: ours?.id || null,
      };
    });
    lg.rosters.push({ team_id: String(t.id), players });
  }
  for (const m of data.schedule || []) {
    if (!m.home || !m.away) continue;
    const w = Number(m.matchupPeriodId);
    if (w > currentWeek) continue;
    const done = m.winner && m.winner !== 'UNDECIDED';
    lg.matchups.push({
      week: w, team_a: String(m.home.teamId), team_b: String(m.away.teamId),
      score_a: done || w === currentWeek ? m.home.totalPoints ?? m.home.totalPointsLive ?? null : null,
      score_b: done || w === currentWeek ? m.away.totalPoints ?? m.away.totalPointsLive ?? null : null,
    });
  }
  lg.syncedAt = Date.now();
  lg.key = leagueKey('espn', id);
  return lg;
}

