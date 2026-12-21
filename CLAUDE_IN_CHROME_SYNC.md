# Syncing with Claude in Chrome

Paste one of these messages into Claude in Chrome while your Yahoo Fantasy league is open in Chrome and you're logged in. Claude reads your league from the Yahoo pages and pastes it into AidenFF's import page (`#import-yahoo`). The box ids and the JSON shape below match the import page and `schema/yahoo-league.schema.json`.

The same two messages are on AidenFF's **Import Yahoo** page, each with a **Copy message** button. If you change one here, change it in `public/js/lib/syncmessages.js` too (a test checks they match).

Use **Full sync** the first time and whenever you want everything (transactions, draft results, all ranking views). Use **Quick sync** once a week to update standings, rosters, this week's matchup and the rest-of-season rankings.

## Full sync

```
I'm logged in to Yahoo Fantasy Football in this browser. Please read my league's data from the Yahoo site and copy it into my website.

RULES
- Only read. Never click add, drop, trade, lineup, message, or any settings buttons. Don't change anything in my Yahoo league.
- Read the page text, not screenshots, where you can.
- If a page shows the Yahoo sign-in screen or something you can't read, stop and tell me.

STEP 1: FIND MY LEAGUE
Use my open Yahoo Fantasy tab. The URL looks like football.fantasysports.yahoo.com/f1/{league_id}/{team_id}. The first number is the league ID and the second is my team ID.

STEP 2: READ THESE PAGES (in a new tab)
1. Settings: /f1/{league_id}/settings
   League name, season, scoring (PPR / half / standard, and every stat's point value), roster slots, number of teams, FAAB budget, trade deadline, playoff weeks.
2. Standings: /f1/{league_id}
   For every team: team ID, name, manager, record, points for, points against, rank, streak, waiver priority or FAAB left.
3. Every team's roster: /f1/{league_id}/{team_id} for every team ID
   For each player: Yahoo player ID, name, positions, NFL team, slot (starter, bench or IR), injury status, bye week, points this week, season points.
4. Matchups: /f1/{league_id}/matchup?week=N for week 1 through the current week
   The pairings and scores for each week, plus projected scores for the current week.
5. Transactions: /f1/{league_id}/transactions
   Adds, drops and trades: date, team, player, type.
6. Draft results: /f1/{league_id}/draftresults
   Round, pick, team, player.
7. Rankings: /f1/{league_id}/players
   For QB, RB, WR, TE, K and DEF, read the top 100 players in each of these views:
   - Projected, rest of season
   - Projected, this week
   - Season actual
   For each player: rank, name, Yahoo player ID, position, NFL team, and who owns them (or "free agent").

STEP 3: BUILD THE DATA
Put everything into JSON in this shape:
{
  "league": { "league_id": "", "name": "", "season": 0, "current_week": 0, "scoring_format": "PPR", "stat_values": {}, "roster_slots": [], "num_teams": 0, "faab_budget": 0, "trade_deadline": "", "playoff_weeks": [], "my_team_id": "" },
  "teams": [ { "team_id": "", "name": "", "manager": "", "wins": 0, "losses": 0, "ties": 0, "points_for": 0, "points_against": 0, "rank": 0, "streak": "", "waiver_priority": 0, "faab_left": 0 } ],
  "rosters": [ { "team_id": "", "players": [ { "yahoo_id": "", "name": "", "positions": [], "nfl_team": "", "slot": "", "injury": "", "bye": 0, "points_week": 0, "points_season": 0 } ] } ],
  "matchups": [ { "week": 0, "team_a": "", "score_a": 0, "team_b": "", "score_b": 0, "projected_a": 0, "projected_b": 0 } ],
  "transactions": [ { "date": "", "type": "", "team_id": "", "player": "", "yahoo_id": "" } ],
  "draft": [ { "round": 0, "pick": 0, "team_id": "", "player": "", "yahoo_id": "" } ],
  "rankings": [ { "view": "ros_projected | week_projected | season_actual", "position": "", "rank": 0, "yahoo_id": "", "name": "", "nfl_team": "", "owner_team_id": "" } ]
}
Leave out anything you couldn't find rather than guessing.

STEP 4: COPY IT TO MY SITE
1. Open https://aidenff.pages.dev/#import-yahoo
2. Paste each section into its box: league → "yahoo-league", teams → "yahoo-teams", rosters → "yahoo-rosters", matchups → "yahoo-matchups", transactions → "yahoo-transactions", draft → "yahoo-draft", rankings → "yahoo-rankings". Click "Save section" after each one.
3. Tell me the result line shown on the page, and list anything you couldn't read.
```

## Quick sync (weekly)

```
I'm logged in to Yahoo Fantasy Football. Do a quick sync of my league. Only read; never click add, drop, trade, lineup or settings buttons. Get the league ID and my team ID from my open Yahoo tab's URL (/f1/{league_id}/{team_id}). Read the standings, every team's roster, this week's matchup, and the top 100 "Projected, rest of season" players at QB, RB, WR, TE, K and DEF on /f1/{league_id}/players. Use the same JSON shape as my full sync. Then open https://aidenff.pages.dev/#import-yahoo, paste each section into its box (yahoo-league, yahoo-teams, yahoo-rosters, yahoo-matchups, yahoo-rankings), click "Save section" for each, and tell me the result line.
```
