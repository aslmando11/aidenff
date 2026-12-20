# Build prompt for Claude Code: AidenFF

**How to use:** make an empty folder, save this file in it, open Claude Code there, and say:

> Read BUILD_PROMPT.md and build the whole thing. Don't stop between phases; test everything at the end.

---

## What we're building

A free, personal fantasy football web app called **AidenFF**, hosted at **https://aidenff.pages.dev**.

- **Everything is free for every user.** There is no paywall, no payment code, no "Pro" tier and no games or trivia. Features that other sites charge for are just normal parts of the site.
- **No custom Chrome extension.** While I'm logged in to Yahoo, I use **Claude in Chrome** to read my whole Yahoo Fantasy Football league (including private leagues) and Yahoo's PPR rankings for this week and rest of season straight from the Yahoo site. Claude pastes it into the website, and the site builds **My Teams** from it automatically.
- Use my own original design, name and code. Do not copy any other site's code, text, rankings or branding.

## Rules for the whole project

- Hosting and services must stay **$0**:
  - Static site on **Cloudflare Pages** with the project name **`aidenff`**, so the site lives at **`https://aidenff.pages.dev`**. Use this address everywhere it's needed (Supabase auth redirect URLs, the README, and `CLAUDE_IN_CHROME_SYNC.md`).
  - **Supabase free tier** for login (Google and email magic link) and the database.
  - **GitHub Actions** for scheduled data jobs. Add a step that pings Supabase every day so the free project never pauses for inactivity.
  - No paid APIs are required. Any optional paid API must be off by default, and the site must work fine without it.
- Stack: plain HTML, CSS and JavaScript (ES modules, no build step) or Vite + vanilla JS. Pick whichever keeps it simplest.
- Single-page app with tab routing based on the `#` part of the URL (see the Site map below).
- Works logged out by saving to localStorage. Logging in syncs everything to Supabase.
- Dark, mobile-first, fast. Tables are sortable and filterable, and a Ctrl+K search finds any player.
- Forms use plain HTML inputs and buttons with clear labels and stable ids, so Claude in Chrome can use the site reliably.
- Use the exact wording from **Messages the site shows** for every message, so it stays consistent.
- Write a README that explains setup, environment variables and deployment, step by step for a beginner.
- Build all five phases in one go, without stopping to ask me to test between phases. Only stop if you truly need something from me (for example Supabase or Cloudflare account details). Commit to git after each phase, then test everything at the end (Phase 5).

---

## Site map

Every page in the site, with its `#` address and what it shows:

| Page | Address | What it shows |
|---|---|---|
| Home | `#home` | This week at a glance: my matchups across leagues, lineup warnings (injured or bye-week starters), top waiver adds, recent injury news, "Last synced from Yahoo" with a Sync link |
| My Teams | `#myteams` | Every imported league, built automatically from the Yahoo data (details in Phase 4b) |
| Import Yahoo | `#import-yahoo` | The paste boxes Claude in Chrome fills in, plus the import result line |
| Rankings | `#rankings` | My projections, Yahoo PPR ranks (this week and rest of season), Sleeper ADP and my custom ranks, with tiers, drag-to-reorder and export |
| Start/Sit | `#startsit` | Compare 2–4 players and get a call. The Lineup Optimizer for my imported team. |
| Trade | `#trade` | Trade calculator using my league's real scoring and rosters |
| Waivers | `#waivers` | Best available players in my league with suggested FAAB bids |
| Players | `#players` | Advanced stats tables and a player card for every player |
| Mock Draft | `#draft` | Draft against computer teams, with a grade at the end |
| Advisor | `#advisor` | Start/sit, waiver and trade suggestions for my roster, plus the optional "Ask AI" box |
| Settings | `#settings` | Account, scoring format, theme, optional API keys, data export, delete account |

## Messages the site shows

Use this exact wording. `{…}` is filled in with real values.

**Accounts**
- Logged-out banner: "You're not logged in. Your data is saved on this device only. Log in to keep it on every device."
- Login email sent: "Check your email for a login link."
- Logged in: "Logged in as {email}."
- Logged out: "You're logged out. Data on this device is still here."
- Saved data moved to account: "Your saved data was added to your account."
- Delete account confirm: "Delete your account and all your data? This can't be undone."
- Account deleted: "Your account and data were deleted."

**Yahoo import**
- Import page intro: "Paste the Yahoo league data from Claude in Chrome. You can paste it all at once or one section at a time."
- Section saved: "Saved {section}."
- Import success (the line Claude in Chrome reads back): "Imported: {teams} teams, {players} players, {weeks} weeks, {ranked} ranked players. {unmatched} players need matching."
- Invalid data: "This doesn't look like Yahoo league data. Check that the whole JSON was pasted."
- Missing section: "Missing {section}. The rest was imported. Paste {section} to finish."
- Re-sync: "Updated {league name} from Yahoo."
- Unmatched players: "{n} players couldn't be matched. Match them now"
- Saved before login: "Imported on this device. Log in to save it to your account."

**My Teams and Home**
- No leagues yet: "No leagues yet. Open your Yahoo league with Claude in Chrome and paste the sync message from the README."
- Last synced: "Last synced from Yahoo: {time} ago"
- Stale data: "Your Yahoo data is over 7 days old. Sync again to update rosters and scores."
- Lineup warning: "{player} is {injury status / on bye} and in your starting lineup."
- Lineup all good: "Your lineup looks good."
- Optimizer swaps: "Swap {bench player} in for {starter}: +{points} projected points."

**Tools**
- Start/Sit result: "Start {player}. {one-line reason}"
- Trade verdict: "Fair trade." / "You win this trade by {value}." / "You lose this trade by {value}."
- Trade balance: "To make this fair, add {player} or similar."
- No league for this tool: "Import a league to use your real scoring and roster settings. Using {format} defaults for now."
- Rankings saved: "Rankings saved."
- Export done: "Exported {n} players to CSV."
- Odds missing: "Betting lines aren't available right now."
- Ask AI with no key: "Add your own Claude API key in Settings to use Ask AI. It's optional."

**Errors and empty states**
- Data loading failed: "Couldn't load the latest player data. Showing the last saved version."
- Offline: "You're offline. Showing saved data."
- No search results: "No players found for \"{query}\"."
- General error: "Something went wrong. Try again."

---

## Phase 1: App shell and accounts

1. Set up the project, routing for every page in the Site map, layout, dark theme, header with tabs, and the Ctrl+K player search.
2. Connect Supabase auth. Tables are `profiles`, `leagues`, `teams`, `rosters`, `matchups`, `transactions`, `yahoo_rankings`, `user_rankings` and `settings`, with row-level security so users can only read and write their own rows.
3. Build the Settings page: scoring format (PPR / half / standard, PPR by default), theme, optional API keys (stored only in the browser), export all my data as JSON, and delete account.
4. Deploy a first version to Cloudflare Pages and write the steps in the README.

## Phase 2: Free data pipeline

1. Write `pipeline/` in Python:
   - Download **nflverse** data (players, rosters, schedules, weekly stats, play-by-play summaries) from the public nflverse GitHub releases.
   - Download the **Sleeper public API** player list, injuries, trending adds and drops, and ADP.
   - Compute PPR, half-PPR and standard fantasy points per player per week.
   - Build simple **projections** of my own: a weighted recent average, adjusted for opponent points allowed by position and for vegas implied team totals when available, plus a floor and ceiling from each player's week-to-week spread.
   - Write compact JSON files to `public/data/` with a version stamp.
2. Make a GitHub Action that runs the pipeline every 6 hours during the season, redeploys the site, and pings Supabase daily.
3. Optional and off by default: a free-tier odds API key (for example The Odds API) for spreads, totals and player props. If the key is missing, the site hides those columns and shows the "Odds missing" message.

## Phase 3: Core tools (all free)

1. **Rankings** (`#rankings`)
   - Sources in a dropdown: "My projections", "Yahoo PPR – this week", "Yahoo PPR – rest of season", "Sleeper ADP" and "My custom ranks".
   - Positions, scoring formats, and weekly / rest of season / dynasty views.
   - Tiers (automatic clustering plus manual tier breaks).
   - Drag to reorder my own ranks, unlimited saves, export to CSV and copy to clipboard.
   - A column comparing my rank, Yahoo's rank and ADP, with the gap highlighted.
2. **Start/Sit** (`#startsit`)
   - Pick 2–4 players and see projections, floor and ceiling, matchup, weather, injury status, and vegas lines if available.
   - Give a clear recommendation with a one-line reason.
   - A **Lineup Optimizer** fills the best legal lineup for an imported team, following the league's roster slots.
3. **Trade** (`#trade`)
   - Value-over-replacement using the league's real scoring and roster settings.
   - Rest-of-season projections and schedule strength.
   - A verdict and a "what would balance this" suggestion.
4. **Waivers** (`#waivers`)
   - For an imported league, rank available players by rest-of-season value plus my need at each position.
   - Suggest FAAB bids as a percentage of my remaining budget.
5. **Players** (`#players`)
   - Advanced stats tables from nflverse (target share, air yards, snap share, red-zone usage, yards per route run where available).
   - Sortable columns, percentile shading, and a player card with a weekly game log chart.
6. **Mock Draft** (`#draft`)
   - Draft against computer teams that pick using a board I choose (ADP, Yahoo, my projections or custom).
   - Any league size, scoring and roster settings, a pick timer, and a grade at the end.
7. **Advisor** (`#advisor`), which replaces the paid "ask an expert" feature on other sites
   - A rules-based helper that looks at my imported roster and gives start/sit, waiver and trade suggestions using the projections.
   - Optional: if I paste my own Anthropic API key in Settings, an "Ask AI" box sends my roster and question to the Claude API and shows the answer. Off by default and never required.

## Phase 4: Yahoo → My Teams, using Claude in Chrome

There is **no custom extension** to build or install. I use **Claude in Chrome** (Anthropic's browser extension) while I have Yahoo Fantasy open and I'm logged in. Claude reads my league straight from the Yahoo pages, pastes it into my website, and the site builds My Teams from it automatically. No API keys, no OAuth, no developer app.

Your job in this phase is to make the site easy for Claude in Chrome to fill in, and to write the message I'll give Claude in Chrome each time I sync.

### 4a. Data format, import page and sync message

1. **Data format.** Define one JSON format for a Yahoo league in `schema/yahoo-league.schema.json`, with a made-up 12-team PPR example in `schema/example-league.json`. It covers:
   - **League:** league ID, name, season, current week, scoring format (PPR / half / standard) and every stat value, roster slots, number of teams, FAAB budget, trade deadline, playoff weeks
   - **Teams:** team ID, name, manager, logo URL, record, points for and against, rank, streak, waiver priority or FAAB left, and which team is mine
   - **Rosters:** for every team, each player's Yahoo ID, name, positions, NFL team, slot (starter, bench or IR), injury status, bye week, and points this week and season
   - **Matchups:** every week's pairings and scores so far, plus this week's projected scores
   - **Transactions:** adds, drops and trades
   - **Draft results**
   - **Yahoo rankings:** rest of season projected rank, this week's projected rank and season actual rank by position, labeled with the league's real scoring format
   Keep it simple and forgiving: most fields optional, plain names, no nesting deeper than needed.
2. **Import page** (`#import-yahoo`):
   - one large text box labeled **"Paste Yahoo league JSON"** (id `yahoo-json`) and an **"Import league"** button (id `yahoo-import-btn`)
   - a box for each section as well (ids `yahoo-league`, `yahoo-teams`, `yahoo-rosters`, `yahoo-matchups`, `yahoo-transactions`, `yahoo-draft`, `yahoo-rankings`), each with its own "Save section" button, so a big league never has to fit in one paste
   - a result line (id `yahoo-import-result`) showing the "Import success" message, then a button to open My Teams
   - if I'm not logged in, keep the data in localStorage and save it to my account after I log in
3. **Sync message file** `CLAUDE_IN_CHROME_SYNC.md`: create this file with the two messages below **exactly as written**. They are what I paste into Claude in Chrome to sync. The import page, box ids and data format you build must match them. If you change a box id or field name while building, update this file to match.

   ### Full sync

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

   ### Quick sync (weekly)

   ```
   I'm logged in to Yahoo Fantasy Football. Do a quick sync of my league. Only read; never click add, drop, trade, lineup or settings buttons. Get the league ID and my team ID from my open Yahoo tab's URL (/f1/{league_id}/{team_id}). Read the standings, every team's roster, this week's matchup, and the top 100 "Projected, rest of season" players at QB, RB, WR, TE, K and DEF on /f1/{league_id}/players. Use the same JSON shape as my full sync. Then open https://aidenff.pages.dev/#import-yahoo, paste each section into its box (yahoo-league, yahoo-teams, yahoo-rosters, yahoo-matchups, yahoo-rankings), click "Save section" for each, and tell me the result line.
   ```

   The JSON shape in the full sync is the data format. Make `schema/yahoo-league.schema.json` match it field for field, with every field optional.
4. README section **"Syncing your Yahoo league"**: install Claude in Chrome, log in to Yahoo Fantasy, open your league, open Claude in Chrome, paste the message from `CLAUDE_IN_CHROME_SYNC.md`, and wait for the result line.

### 4b. The site builds My Teams from the imported data

1. On import, check the JSON against the schema, match every Yahoo player to the site's player database (nflverse and Sleeper IDs, by name + team + position, with a small screen to fix anything it can't match), and save it to Supabase under my account. Re-syncing updates the league in place without creating duplicates.
2. **My Teams** (`#myteams`) is built automatically from that data, with no extra steps:
   - **League card:** league name, my team name and logo, record, standing, this week's matchup with live and projected scores, and "Last synced from Yahoo"
   - **My roster:** starters and bench in the league's real slots, with my projections, matchup, injury and bye flags, and Yahoo's rest-of-season rank next to mine
   - **Lineup check:** the Lineup Optimizer's best lineup and the exact swaps to make
   - **Standings and playoff odds:** a simulation of the rest of the season using the real schedule
   - **Power rankings:** all-play record, points for, and rest-of-season roster strength
   - **Other teams:** every other team's roster. "Trade with this team" opens the Trade page pre-filled with both rosters.
   - **Waivers:** players on no roster in the league, ranked by rest-of-season value plus my team's needs, with suggested FAAB bids
   - **Transactions and draft recap,** including a grade for each team's draft
   - **Portfolio:** if I have several leagues, which players I own across all of them
3. Every other tool (Start/Sit, Trade, Waivers, Rankings, Advisor) gets a league picker that defaults to my Yahoo league and uses its real scoring and roster settings.
4. Also keep the simple extra imports on the My Teams page: Sleeper by username or league ID, and ESPN public leagues by league ID. Yahoo always goes through the Claude in Chrome import.

## Phase 5: Polish and test everything

This is the only testing stop. Test the whole site here, fix whatever breaks, and test again until it all works.

1. Empty states, loading skeletons and every message from **Messages the site shows** in place.
2. Run the data pipeline once and check that the data files load on the site.
3. Test logging in, logging out, saving while logged out, and moving that data into an account.
4. Test every tool (Rankings, Start/Sit, Lineup Optimizer, Trade, Waivers, Players, Mock Draft, Advisor) with the example league.
5. Test the whole import with `schema/example-league.json`: paste it into `#import-yahoo` in one piece and section by section, and check that My Teams builds correctly and the result line matches.
6. Check every page in the Site map on a phone-sized screen and a desktop screen.
7. Run Lighthouse and fix anything that scores below 90.
8. Finish the README with a one-page user guide.
9. Respect Yahoo's terms: Yahoo data is for my own leagues. Never show Yahoo's rankings on public pages. Show them only inside the logged-in user's account.
10. When everything passes, give me a short summary: what was built, what you tested, anything that didn't work, and the exact steps for me to deploy and run my first Yahoo sync.
