# AidenFF

A free, personal fantasy football web app. Live at **https://aidenff.pages.dev**.

- Everything is free for everyone: no paywall, no "Pro" tier, no payments.
- Rankings, Start/Sit, Lineup Optimizer, Trade calculator, Waivers with FAAB bids, advanced stats, Mock Draft and an Advisor.
- Your Yahoo league (even a private one) comes in through **Claude in Chrome**: no extension to install, no Yahoo developer app, no OAuth.
- Works logged out (saved on your device). Log in with Google or an email link to keep everything on every device.
- Costs $0 to run: Cloudflare Pages (hosting), Supabase free tier (login + database), GitHub Actions (data updates).

---

## Contents

1. [What's in this folder](#whats-in-this-folder)
2. [Run it on your computer](#run-it-on-your-computer)
3. [Put it online (Cloudflare Pages)](#put-it-online-cloudflare-pages)
4. [Connect Supabase (login and database)](#connect-supabase-login-and-database)
5. [Automatic data updates (GitHub Actions)](#automatic-data-updates-github-actions)
6. [Environment variables and secrets](#environment-variables-and-secrets)
7. [Syncing your Yahoo league](#syncing-your-yahoo-league)
8. [User guide](#user-guide)
9. [Testing](#testing)
10. [Privacy and Yahoo's terms](#privacy-and-yahoos-terms)

---

## What's in this folder

| Path | What it is |
|---|---|
| `public/` | The whole website. Plain HTML, CSS and JavaScript modules, with no build step. This folder is what gets deployed. |
| `public/data/` | Player data files written by the pipeline (players, projections, schedule, stats). |
| `public/config.js` | Public site settings (Supabase URL and anon key). Filled in automatically when deploying. |
| `pipeline/` | Python data pipeline: downloads nflverse and Sleeper data, computes fantasy points and projections. |
| `schema/` | The Yahoo league data format (`yahoo-league.schema.json`) and a made-up 12-team example league. |
| `supabase/schema.sql` | Database tables, security rules and functions. Run once in Supabase. |
| `CLAUDE_IN_CHROME_SYNC.md` | The messages you paste into Claude in Chrome to sync Yahoo. |
| `.github/workflows/` | Automatic data updates, deploys and the daily Supabase keep-alive ping. |
| `tests/` | Unit tests (`node --test`) and browser tests (Playwright). |

---

## Run it on your computer

You need [Node.js](https://nodejs.org) 18 or newer. Python 3.10+ is only needed if you want to rebuild the data.

```bash
npm run serve
```

Then open http://localhost:8788. That's it: there is nothing to build or install.

To rebuild the player data yourself (optional; the repo already includes a recent copy):

```bash
pip install -r pipeline/requirements.txt
```

```bash
python3 pipeline/run.py
```

---

## Put it online (Cloudflare Pages)

You'll do this once. It takes about 10 minutes. The code is already on GitHub (starting from a copy? push this folder to a GitHub repository first), and the deploy workflow creates the Cloudflare Pages project for you the first time it runs.

1. **Create a Cloudflare account** at https://dash.cloudflare.com/sign-up. It's free, and you don't need a domain or a credit card.
2. **Make an API token** so GitHub can upload the site:
   - Open **Account API tokens**: https://dash.cloudflare.com/?to=/:account/api-tokens and click **Create Token**.
   - Under **Custom Token**, click **Get started**.
   - **Token name:** `aidenff deploy`.
   - **Permissions:** choose **Account**, then **Cloudflare Pages**, then **Edit**.
   - Click **Continue to summary**, then **Create Token**. Copy the token now: Cloudflare shows it only once.
3. **Copy your Account ID:** open **Workers & Pages** (https://dash.cloudflare.com/?to=/:account/workers-and-pages) and click the copy button next to **Account ID** under **Account Details**. You can also press Ctrl+K (Cmd+K on a Mac) anywhere in the dashboard and search for "Copy account ID".
4. **Add both to GitHub:** in your repository, open **Settings → Secrets and variables → Actions**. On the **Secrets** tab, click **New repository secret** and add:
   - Name `CLOUDFLARE_API_TOKEN`, with the token from step 2
   - Name `CLOUDFLARE_ACCOUNT_ID`, with the ID from step 3
5. **Deploy:** open the **Actions** tab, click **Data and deploy** in the list on the left, then **Run workflow** → **Run workflow**. It takes a minute or two. When the run has a green check, open https://aidenff.pages.dev (a brand-new address can take a few minutes to start working).

Every push to `main` redeploys. During the season the data also refreshes and the site redeploys every 6 hours.

**If the deploy fails**, open the failed run and click the red step:
- **Authentication error** in "Create the Cloudflare Pages project" or "Deploy to Cloudflare Pages": the token is wrong or doesn't have **Cloudflare Pages: Edit**. Make a new token (step 2) and paste it over the old `CLOUDFLARE_API_TOKEN` secret.
- **Could not route to /accounts/...** or **account not found**: the Account ID is wrong. Copy it again (step 3) and update `CLOUDFLARE_ACCOUNT_ID`.
- After fixing a secret, run the workflow again (step 5).

---

## Connect Supabase (login and database)

Without Supabase the site still works; everything is saved in your browser. Supabase adds login and keeps your data on every device.

1. Create a free account at https://supabase.com and click **New project**. Pick any name and a strong database password. The free plan is enough.
2. When the project is ready, open **SQL Editor → New query**, paste the whole contents of `supabase/schema.sql`, and click **Run**. You should see "Success".
3. **Set the site address:** **Authentication → URL Configuration**:
   - **Site URL:** `https://aidenff.pages.dev`
   - **Redirect URLs:** add `https://aidenff.pages.dev/` and, for local testing, `http://localhost:8788/`
4. **Email magic links** work out of the box (**Authentication → Sign In / Providers → Email** is on by default). Supabase's built-in email sender is limited to a few emails per hour, which is fine for personal use.
5. **Google login (optional):**
   - In the [Google Cloud Console](https://console.cloud.google.com/apis/credentials) create an **OAuth client ID** of type **Web application**.
   - Under **Authorized redirect URIs** add `https://<your-project-ref>.supabase.co/auth/v1/callback` (Supabase shows this exact address on the Google provider page).
   - Copy the client ID and secret into Supabase → **Authentication → Sign In / Providers → Google**, and turn it on.
6. **Copy your project's URL and anon key:** **Project Settings → API**: copy the **Project URL** and the **anon public** key. (The anon key is meant to be public; the row-level security rules keep each user's data private.)
7. **Give them to the site.** In GitHub: **Settings → Secrets and variables → Actions → Variables tab → New repository variable**:
   - `SUPABASE_URL`: the Project URL
   - `SUPABASE_ANON_KEY`: the anon public key
   Then run the **Data and deploy** workflow again. (For local testing you can also paste them into `public/config.js`.)

Free Supabase projects pause after a week without activity. The GitHub Action pings the database once a day so that never happens.

---

## Automatic data updates (GitHub Actions)

`.github/workflows/deploy.yml` (named **Data and deploy**) does three things:

- **On every push to `main`** and when you click **Run workflow**: runs the data pipeline, then deploys `public/` to Cloudflare Pages.
- **Every 6 hours from September through February**: the same, so projections, injuries and stats stay fresh during the season.
- **Every day**: calls the `ping()` function in Supabase so the free project never pauses.

If a data source is down, the pipeline keeps the last good files, so a deploy never breaks the site.

---

## Environment variables and secrets

All are optional except the two Cloudflare secrets needed to deploy.

| Name | Where | Required? | What it's for |
|---|---|---|---|
| `CLOUDFLARE_API_TOKEN` | GitHub secret | Yes, to deploy | Lets the workflow upload the site to Cloudflare Pages. |
| `CLOUDFLARE_ACCOUNT_ID` | GitHub secret | Yes, to deploy | Your Cloudflare account. |
| `SUPABASE_URL` | GitHub variable | No | Turns on login and account sync. |
| `SUPABASE_ANON_KEY` | GitHub variable | No | Public key that goes with `SUPABASE_URL`. |
| `ODDS_API_KEY` | GitHub secret | No (off by default) | A free-tier key from the-odds-api.com for fresher spreads, totals and player props. Without it the site uses the free lines in the nflverse schedule and hides the props columns. |

In the site itself, **Settings → Optional API keys** lets you paste a Claude API key (for "Ask AI") and an Odds API key. Those are stored only in your browser and are never sent to the database.

---

## Syncing your Yahoo league

Yahoo leagues (including private ones) come in through **Claude in Chrome**, Anthropic's browser extension. You don't install anything custom, create a Yahoo developer app or log in with OAuth. Claude reads your league from the Yahoo pages you're already logged in to and pastes it into AidenFF.

**First sync (Full sync)**

1. Install **Claude in Chrome** from the Chrome Web Store and sign in to it with your Claude account.
2. In the same Chrome window, log in to **Yahoo Fantasy Football**.
3. Open your league, so the address bar shows something like `football.fantasysports.yahoo.com/f1/123456/7` (league ID, then your team ID).
4. Open Claude in Chrome (click its icon in the toolbar).
5. Open [`CLAUDE_IN_CHROME_SYNC.md`](CLAUDE_IN_CHROME_SYNC.md), copy the whole **Full sync** message and paste it into Claude in Chrome.
6. Wait. Claude reads the league, opens `https://aidenff.pages.dev/#import-yahoo`, pastes the data and clicks the buttons. When it's done it reads you the result line, for example: *"Imported: 12 teams, 181 players, 15 weeks, 260 ranked players. 0 players need matching."*
7. Click **Open My Teams**.

**Every week (Quick sync)**

Paste the **Quick sync** message from the same file. It updates standings, rosters, this week's matchup and Yahoo's rest-of-season ranks. Syncing again never creates a duplicate: the league is updated in place. Home and My Teams show "Last synced from Yahoo" with a **Sync** link, and a reminder when the data is more than 7 days old.

**Good to know**

- Claude in Chrome only reads Yahoo. The sync messages tell it never to click add, drop, trade, lineup or settings buttons.
- A big league can be pasted **one section at a time**. Each box on the Import page has its own **Save section** button, and anything missing is listed so you can paste just that part.
- If a player can't be matched to AidenFF's player list (a brand-new rookie, for example), the result line says so. Click **Match them now** and pick the right player.
- Not logged in? The league is saved on your device and moves to your account the next time you log in.
- Want to look around first? Click **Try the example league** on the Import page to load a made-up 12-team PPR league.
- The data format is documented in [`schema/yahoo-league.schema.json`](schema/yahoo-league.schema.json), with a full example in [`schema/example-league.json`](schema/example-league.json).

## User guide

Everything is on the tabs at the top. Press **Ctrl+K** (or the search button) anywhere to find a player and open their card.

| Page | What you can do there |
|---|---|
| **Home** | This week at a glance: your matchup in every league with live and projected scores and win chance, lineup warnings (injured, bye-week or empty starter slots and better options on your bench), the top waiver adds for your roster, injury news (your players first), and when Yahoo was last synced. |
| **My Teams** | One page per league, built from the import: league card and record, your roster in its real slots with projections, matchups and injury/bye flags (plus Yahoo's rest-of-season rank when you're logged in), the lineup check, standings with playoff odds simulated over the real schedule, power rankings (all-play record and rest-of-season strength), every other roster with **Trade with this team**, waivers with FAAB bids, transactions, draft grades and your players across all leagues. |
| **Import Yahoo** | Where Claude in Chrome pastes your Yahoo league. You can also paste JSON yourself, all at once or section by section, or load the made-up example league. |
| **Rankings** | Rank players by my projections, Yahoo's ranks (logged in only), Sleeper ADP or your own saved lists. Filter by position, switch between this week and rest of season, use auto tiers or add tier breaks, drag (or use the arrow keys on the handle) to reorder, save lists, copy or export to CSV. |
| **Start/Sit** | Compare up to four players for this week: projection, floor and ceiling, matchup, Vegas line and weather. The **Lineup Optimizer** below picks your best legal lineup and lists the swaps to make. |
| **Trade** | Pick your league and a trade partner, add players to each side, and get a verdict with the value gap. If it's lopsided it suggests a player to even it out. |
| **Waivers** | Free agents in your league ranked by how much they'd help your lineup, with a suggested FAAB bid (or a percent of budget) and trending adds. |
| **Players** | Sortable stat tables by position with color shading. Click any player for their card: projections, matchup, weekly chart, season stats and game log. |
| **Mock Draft** | Set teams, your pick, scoring, roster and timer, then draft against computer teams that pick from the board you choose. You get suggestions on the clock and a grade at the end. |
| **Advisor** | Plain-English advice for your league: lineup, players to plan around, waiver targets, a trade idea and injury news. With your own Claude API key (Settings) you can also ask questions in **Ask AI**. |
| **Settings** | Log in with Google or an email link, pick default scoring and theme, add optional API keys, export or import your data, and delete your account. |

**Tips**

- Every tool has a **league** picker that defaults to your Yahoo league, so scoring, roster slots and team counts match your league.
- Logged out, everything is saved in this browser. Log in and it's added to your account and kept on every device. Logging out leaves this device's copy in place.
- Data updates every 6 hours during the season. The date of the last update is on Home.

## Testing

```bash
npm test
```

Unit tests (Node's built-in runner): scoring parsing, tiers, the lineup optimizer, Yahoo JSON parsing, merging and player matching, and the playoff simulation.

```bash
npm run e2e
```

Browser tests (Playwright with Chromium): every page on desktop and phone sizes, importing the example league in one piece and section by section, re-syncing without duplicates, the player fix screen, every tool with the example league, and logging in and out (with a fake Supabase account), including that Yahoo's rankings only appear while logged in. Install Playwright once with `npm install --no-save playwright` and `npx playwright install chromium` if you don't have it.

```bash
npm run test:sql
```

Database tests: loads `supabase/schema.sql` (twice, to prove it's safe to re-run) into a local PostgreSQL 14+ and checks saving, re-syncing, row-level security between two users, logged-out access, and deleting a league and an account. Set `PSQL` to point it at your database, for example `PSQL="psql -h localhost -U postgres"`.

The **Tests** GitHub Action runs all three on every push.

## Privacy and Yahoo's terms

- **Your Yahoo data stays private to you.** It's stored in your browser, and in your own Supabase rows when you're logged in. Row-level security means no other account can read it.
- **Yahoo's rankings are never shown on public pages.** They're never written to the public data files (`public/data/`), and the site shows them only to a logged-in user, inside their own account (Rankings, My Teams, player cards). Logged out, those places say "Log in to see Yahoo's rankings."
- **Claude in Chrome only reads.** The sync messages tell it never to add, drop, trade, set lineups or change settings on Yahoo.
- **API keys stay in your browser.** Optional keys (Claude, Odds API) are saved only in this browser's storage, are never synced to the database, and are sent only to their own service.
- **No tracking, ads or payments.** The site uses no analytics or third-party trackers.
- The example league and its "Yahoo" ranks are made up.
- Player stats come from [nflverse](https://github.com/nflverse/nflverse-data) (CC-BY 4.0) and the [Sleeper](https://docs.sleeper.com) public API. AidenFF isn't affiliated with Yahoo, Sleeper or the NFL.
