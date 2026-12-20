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
| `functions/api/espn.js` | A tiny Cloudflare Pages Function used only to read public ESPN leagues. |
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

You'll do this once. It takes about 10 minutes.

1. **Put the code on GitHub.** Create a GitHub repository (private is fine) and push this folder to it.
2. **Create a Cloudflare account** at https://dash.cloudflare.com/sign-up (free).
3. **Create the Pages project** named exactly `aidenff`, so the site lives at `https://aidenff.pages.dev`:
   - In Cloudflare, go to **Workers & Pages → Create → Pages → Upload assets** (also called "Direct Upload").
   - Project name: `aidenff`. Upload the `public` folder once (drag and drop) to create it. The GitHub Action will take over from here.
   - If the name `aidenff` is already taken on Cloudflare, pick another name and replace `aidenff` in `.github/workflows/*.yml`, `public/config.js`, Supabase's redirect URLs and `CLAUDE_IN_CHROME_SYNC.md`.
4. **Make a Cloudflare API token:** **My Profile → API Tokens → Create Token → "Edit Cloudflare Workers"** template, or a custom token with the permission **Account → Cloudflare Pages → Edit**. Copy the token.
5. **Find your Cloudflare Account ID:** it's shown on the right side of **Workers & Pages** (or in the URL after `dash.cloudflare.com/`).
6. **Add them to GitHub:** in your repository go to **Settings → Secrets and variables → Actions → New repository secret** and add:
   - `CLOUDFLARE_API_TOKEN`: the token from step 4
   - `CLOUDFLARE_ACCOUNT_ID`: the ID from step 5
7. **Deploy:** push to the `main` branch, or open the **Actions** tab, pick **Data and deploy** and click **Run workflow**. When it finishes, open https://aidenff.pages.dev.

Every push to `main` redeploys. During the season the site also refreshes its data and redeploys every 6 hours.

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

Coming in Phase 4.

## User guide

Coming in Phase 5.

## Testing

Coming in Phase 5.

## Privacy and Yahoo's terms

Coming in Phase 5.
