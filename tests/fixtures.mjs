// Made-up Sleeper and ESPN API responses for the import tests, built from real
// player ids in public/data/players.json so the players match.
import { readFileSync } from 'node:fs';

const players = JSON.parse(readFileSync(new URL('../public/data/players.json', import.meta.url), 'utf8')).players;
const by = (pos, key) => players.filter((p) => p.pos === pos && p[key] && p.team).slice(0, 40);

/** Deal real players into `teams` rosters: 1 QB, 2 RB, 3 WR, 1 TE, 1 K, 1 DEF each. */
function deal(teams, key) {
  const pools = { QB: by('QB', key), RB: by('RB', key), WR: by('WR', key), TE: by('TE', key), K: by('K', key), DEF: by('DEF', key) };
  const need = { QB: 1, RB: 2, WR: 3, TE: 1, K: 1, DEF: 1 };
  return Array.from({ length: teams }, (_, t) => Object.entries(need).flatMap(([pos, n]) => Array.from({ length: n }, (_, i) => pools[pos][t * n + i])));
}

export function sleeperFixture({ season = 2026, week = 15, leagueId = '1048000000000000001' } = {}) {
  const rosters = deal(4, 'sleeper_id');
  const users = rosters.map((_, i) => ({ user_id: `u${i + 1}`, display_name: `sleeper_fan_${i + 1}`, metadata: { team_name: `Sleeper Team ${i + 1}` }, avatar: null }));
  const positions = ['QB', 'RB', 'RB', 'WR', 'WR', 'TE', 'FLEX', 'K', 'DEF', 'BN', 'BN'];
  const league = {
    league_id: leagueId, name: 'Couch Coaches (test)', season: String(season), total_rosters: 4, draft_id: 'd1',
    roster_positions: positions,
    scoring_settings: { rec: 1, pass_yd: 0.04, pass_td: 4, pass_int: -1, rush_yd: 0.1, rush_td: 6, rec_yd: 0.1, rec_td: 6, fum_lost: -2 },
    settings: { playoff_week_start: 15, playoff_teams: 2, waiver_budget: 100, trade_deadline: 11 },
  };
  const rosterRows = rosters.map((list, i) => ({
    roster_id: i + 1, owner_id: `u${i + 1}`, players: list.map((p) => String(p.sleeper_id)),
    starters: list.slice(0, 9).map((p) => String(p.sleeper_id)), reserve: [],
    settings: { wins: 7 - i, losses: 7 + i, ties: 0, fpts: 1500 - i * 40, fpts_decimal: 50, waiver_budget_used: i * 10 },
  }));
  // Pair rosters 1-2, 3-4 on odd weeks and 1-3, 2-4 on even weeks.
  const weekly = (w) => rosterRows.map((r, i) => ({
    roster_id: r.roster_id,
    matchup_id: w % 2 ? (r.roster_id <= 2 ? 1 : 2) : (r.roster_id % 2 ? 1 : 2),
    points: w < week ? 100 + ((w * 7 + i * 13) % 40) : 0,
    players_points: Object.fromEntries(r.players.map((sid, k) => [sid, w < week ? (k % 5) + 3 : 0])),
  }));
  const picks = rosterRows.flatMap((r) => r.players.map((sid, k) => ({ round: k + 1, pick_no: k * 4 + r.roster_id, roster_id: r.roster_id, player_id: sid, metadata: {} })));
  const routes = {
    '/user/sleeper_fan_1': users[0],
    '/user/u1/leagues/nfl/2026': [{ league_id: leagueId, name: league.name }],
    [`/league/${leagueId}`]: league,
    [`/league/${leagueId}/users`]: users,
    [`/league/${leagueId}/rosters`]: rosterRows,
    '/state/nfl': { season: String(season), week },
    '/draft/d1/picks': picks,
  };
  for (let w = 1; w <= week; w++) {
    routes[`/league/${leagueId}/matchups/${w}`] = weekly(w);
    routes[`/league/${leagueId}/transactions/${w}`] = w === 3 ? [{ type: 'free_agent', status_updated: Date.UTC(season, 8, 20), adds: { [rosterRows[0].players[2]]: 1 }, drops: null }] : [];
  }
  return { leagueId, routes };
}

const ESPN_TEAM_IDS = { ATL: 1, BUF: 2, CHI: 3, CIN: 4, CLE: 5, DAL: 6, DEN: 7, DET: 8, GB: 9, TEN: 10, IND: 11, KC: 12, LV: 13, LA: 14, MIA: 15, MIN: 16, NE: 17, NO: 18, NYG: 19, NYJ: 20, PHI: 21, ARI: 22, PIT: 23, LAC: 24, SF: 25, SEA: 26, TB: 27, WAS: 28, CAR: 29, JAX: 30, BAL: 33, HOU: 34 };
const ESPN_POS_IDS = { QB: 1, RB: 2, WR: 3, TE: 4, K: 5, DEF: 16 };

export function espnFixture({ week = 15, leagueId = '7654321' } = {}) {
  const rosters = deal(4, 'espn_id');
  // deal() order is QB, RB, RB, WR, WR, WR, TE, K, DEF: the third WR plays FLEX (23).
  const slotFor = [0, 2, 2, 4, 4, 23, 6, 17, 16];
  const teams = rosters.map((list, i) => ({
    id: i + 1, name: `ESPN Squad ${i + 1}`, owners: [`{m${i + 1}}`], playoffSeed: i + 1,
    record: { overall: { wins: 8 - i, losses: 6 + i, ties: 0, pointsFor: 1400 - i * 30, pointsAgainst: 1350 } },
    roster: {
      entries: list.map((p, k) => ({
        lineupSlotId: slotFor[k] ?? 20,
        playerPoolEntry: { player: { id: Number(p.espn_id), fullName: p.name, defaultPositionId: ESPN_POS_IDS[p.pos], proTeamId: ESPN_TEAM_IDS[p.team], injuryStatus: k === 1 ? 'QUESTIONABLE' : 'ACTIVE' } },
      })),
    },
  }));
  const schedule = [];
  for (let w = 1; w <= week; w++) {
    const pairs = w % 2 ? [[1, 2], [3, 4]] : [[1, 3], [2, 4]];
    for (const [h, a] of pairs) {
      schedule.push({ matchupPeriodId: w, winner: w < week ? 'HOME' : 'UNDECIDED', home: { teamId: h, totalPoints: w < week ? 110 : 20 }, away: { teamId: a, totalPoints: w < week ? 95 : 25 } });
    }
  }
  return {
    leagueId,
    body: {
      scoringPeriodId: week,
      settings: {
        name: 'Office League (test)',
        scoringSettings: { scoringItems: [{ statId: 53, points: 0.5 }, { statId: 4, points: 4 }, { statId: 3, points: 0.04 }] },
        rosterSettings: { lineupSlotCounts: { 0: 1, 2: 2, 4: 2, 6: 1, 16: 1, 17: 1, 20: 6, 21: 1, 23: 1 } },
        scheduleSettings: { matchupPeriodCount: 14, playoffTeamCount: 2 },
        acquisitionSettings: { acquisitionBudget: 100 },
      },
      members: rosters.map((_, i) => ({ id: `{m${i + 1}}`, firstName: 'Pat', lastName: `Owner${i + 1}` })),
      teams,
      schedule,
    },
  };
}
