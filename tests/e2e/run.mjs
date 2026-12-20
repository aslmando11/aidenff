// Browser tests for AidenFF. Run with: npm run e2e
// Starts the local static server, then drives Chromium with Playwright.
// Login is tested with a fake Supabase client (window.__AIDENFF_TEST_SUPABASE__),
// so no real account or network is needed.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { sleeperFixture, espnFixture } from '../fixtures.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const PORT = Number(process.env.E2E_PORT || 8799);
const BASE = `http://127.0.0.1:${PORT}`;
const ROUTES = ['home', 'myteams', 'import-yahoo', 'rankings', 'startsit', 'trade', 'waivers', 'players', 'draft', 'advisor', 'settings'];
const example = JSON.parse(readFileSync(new URL('../../schema/example-league.json', import.meta.url), 'utf8'));
const SUCCESS = /^Imported: 12 teams, 181 players, 15 weeks, \d+ ranked players\. \d+ players need matching\.$/;

// A fake Supabase client with the same surface the app uses. Its "server"
// lives in localStorage under mock:* so it survives page reloads.
function fakeSupabase() {
  const read = (k, d) => JSON.parse(localStorage.getItem(k) || JSON.stringify(d));
  const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const listeners = [];
  window.__mockCalls = [];
  window.__AIDENFF_TEST_SUPABASE__ = {
    auth: {
      getSession: async () => ({ data: { session: read('mock:session', null) } }),
      onAuthStateChange: (cb) => { listeners.push(cb); return { data: { subscription: { unsubscribe() {} } } }; },
      signInWithOtp: async ({ email }) => {
        // Pretend the magic link was clicked right away.
        const id = email.startsWith('other') ? 'user-2' : 'user-1';
        const session = { user: { id, email } };
        write('mock:session', session);
        setTimeout(() => listeners.forEach((l) => l('SIGNED_IN', session)), 50);
        return { error: null };
      },
      signInWithOAuth: async () => ({ error: null }),
      signOut: async () => { localStorage.removeItem('mock:session'); listeners.forEach((l) => l('SIGNED_OUT', null)); return { error: null }; },
    },
    rpc: async (name, args) => {
      window.__mockCalls.push(name);
      const u = read('mock:session', null)?.user;
      if (!u) return { data: null, error: { message: 'Not logged in' } };
      const s = read('mock:server', {});
      const me = (s[u.id] ||= { leagues: {}, rank_lists: {}, settings: null });
      if (name === 'save_league') me.leagues[`${args.p.source}:${args.p.external_id}`] = args.p;
      else if (name === 'delete_league') delete me.leagues[`${args.p_source}:${args.p_external_id}`];
      else if (name === 'save_rank_list') me.rank_lists[args.p_list_id] = { list_id: args.p_list_id, name: args.p_name, data: args.p_data };
      else if (name === 'delete_rank_list') delete me.rank_lists[args.p_list_id];
      else if (name === 'save_settings') me.settings = args.p_data;
      else if (name === 'get_my_data') return { data: { leagues: Object.values(me.leagues), rank_lists: Object.values(me.rank_lists), settings: me.settings }, error: null };
      write('mock:server', s);
      return { data: null, error: null };
    },
  };
}

// --- tiny harness ---------------------------------------------------------
const results = [];
async function run(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`ok   ${name} (${Date.now() - t0} ms)`);
  } catch (err) {
    results.push({ name, ok: false, err });
    console.log(`FAIL ${name}\n     ${String(err.stack || err).split('\n').slice(0, 14).join('\n     ')}`);
  }
}

async function newPage(browser, { width = 1280, height = 900, mobile = false, mock = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile });
  if (mock) await ctx.addInitScript(fakeSupabase);
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) page.errors.push(m.text()); });
  page.on('dialog', (d) => d.accept());
  return page;
}

const go = async (page, route, wait = '#app main, main') => {
  await page.goto(`${BASE}/#${route}`);
  await page.waitForSelector(wait);
  await page.waitForFunction(() => !document.querySelector('main [aria-busy="true"]'), null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(300);
};
const text = async (page, sel) => (await page.textContent(sel)).replace(/\s+/g, ' ').trim();

async function importExample(page) {
  await go(page, 'import-yahoo', '#yahoo-json');
  await page.fill('#yahoo-json', JSON.stringify(example));
  await page.click('#yahoo-import-btn');
  await page.waitForFunction(() => /Imported:/.test(document.querySelector('#yahoo-import-result')?.textContent || ''));
}

// --- tests ------------------------------------------------------------------
async function main() {
  const server = spawn(process.execPath, ['scripts/serve.mjs', String(PORT)], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 600));
  const browser = await chromium.launch();
  try {
    for (const [label, opts] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844, mobile: true }]]) {
      await run(`every page loads without errors (${label}, empty)`, async () => {
        const page = await newPage(browser, opts);
        for (const r of ROUTES) {
          await go(page, r);
          assert.ok(await page.$('main h1'), `${r} has a heading`);
        }
        assert.deepEqual(page.errors, []);
        await page.context().close();
      });
      await run(`every page fits the screen with the example league (${label})`, async () => {
        const page = await newPage(browser, opts);
        await importExample(page);
        for (const r of ROUTES) {
          await go(page, r);
          const over = await page.evaluate(() => [...document.querySelectorAll('main *')]
            .filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1 && !e.closest('.table-wrap, .subnav, dialog'))
            .slice(0, 3).map((e) => `${e.tagName}.${e.className}#${e.id}`));
          assert.deepEqual(over, [], `${r} overflows`);
        }
        assert.deepEqual(page.errors, []);
        await page.context().close();
      });
    }

    await run('import the whole league in one piece (logged out)', async () => {
      const page = await newPage(browser);
      await go(page, 'home');
      assert.ok(await page.isVisible('#banner-login-link'), 'logged-out banner');
      await importExample(page);
      assert.match(await text(page, '#yahoo-import-result'), SUCCESS);
      assert.match(await text(page, '#yahoo-result-box'), /Imported on this device\. Log in to save it to your account\./);
      await page.click('#open-myteams-btn');
      await page.waitForSelector('#myteams-league-card');
      assert.match(await text(page, '#myteams-last-synced'), /^Last synced from Yahoo: .+ ago/);
      await page.context().close();
    });

    await run('import section by section, then a quick sync re-syncs in place', async () => {
      const page = await newPage(browser);
      await go(page, 'import-yahoo', '#yahoo-json');
      for (const sec of ['league', 'teams', 'rosters', 'matchups', 'transactions', 'draft', 'rankings']) {
        const value = sec === 'rosters' ? `\`\`\`json\n${JSON.stringify(example[sec])}\n\`\`\`` : JSON.stringify(example[sec]);
        await page.fill(`#yahoo-${sec}`, value);
        await page.click(`#yahoo-${sec}-save`);
        await page.waitForTimeout(250);
      }
      assert.match(await text(page, '#yahoo-import-result'), SUCCESS);
      assert.doesNotMatch(await text(page, '#yahoo-result-box'), /Missing/);
      const quick = { league: { league_id: example.league.league_id, current_week: 15 }, matchups: example.matchups.filter((m) => m.week === 15).map((m) => ({ ...m, score_a: 77.7 })) };
      await page.fill('#yahoo-json', JSON.stringify(quick));
      await page.click('#yahoo-import-btn');
      await page.waitForFunction(() => /Updated .* from Yahoo\./.test(document.querySelector('#yahoo-result-box')?.textContent || ''));
      const st = await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('aidenff:v1')); return Object.values(s.leagues).map((l) => ({ key: l.key, m: l.matchups.length, tx: l.transactions.length, wk15: l.matchups.filter((m) => m.week === 15).every((m) => m.score_a === 77.7) })); });
      assert.equal(st.length, 1, 'one league, no duplicate');
      assert.deepEqual(st[0], { key: 'yahoo:424242', m: example.matchups.length, tx: example.transactions.length, wk15: true });
      assert.deepEqual(page.errors, []);
      await page.context().close();
    });

    await run('bad data shows the invalid-data message', async () => {
      const page = await newPage(browser);
      await go(page, 'import-yahoo', '#yahoo-json');
      await page.fill('#yahoo-json', 'Sorry, I could not read the page.');
      await page.click('#yahoo-import-btn');
      await page.waitForTimeout(300);
      assert.equal(await text(page, '#yahoo-import-result'), "This doesn't look like Yahoo league data. Check that the whole JSON was pasted.");
      await page.context().close();
    });

    await run('My Teams builds every section; fix screen matches a player', async () => {
      const page = await newPage(browser);
      await importExample(page);
      await go(page, 'myteams', '#myteams-league-card');
      for (const id of ['league-card', 'roster', 'lineup', 'standings', 'power', 'others', 'waivers', 'transactions', 'draft', 'portfolio', 'import']) {
        assert.ok(await page.$(`#myteams-${id}`), `#myteams-${id}`);
      }
      await page.waitForSelector('#myteams-standings-table');
      await page.waitForSelector('#myteams-draft-table');
      assert.equal(await page.locator('#myteams-standings-table tbody tr').count(), 12);
      assert.doesNotMatch(await text(page, '#myteams-roster'), /Yahoo ROS/, 'Yahoo ranks hidden when logged out');
      await page.click('#myteams-match-btn');
      await page.fill('#match-0', 'Garrett Wil');
      await page.waitForTimeout(300);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await page.click('#match-done-btn');
      await page.waitForTimeout(800);
      assert.ok(!(await page.$('#myteams-match-btn')), 'no unmatched players left');
      await page.click('details.team-details >> nth=0');
      await page.click('[data-trade] >> nth=0');
      await page.waitForSelector('#trade-get-roster');
      assert.match(page.url(), /#trade\/\d+/);
      assert.ok(await page.locator('#trade-get-roster option').count() > 5, 'their roster is pre-filled');
      assert.deepEqual(page.errors, []);
      await page.context().close();
    });

    await run('every tool works with the example league', async () => {
      const page = await newPage(browser);
      await importExample(page);
      // Home
      await go(page, 'home', '#home-matchups');
      assert.match(await text(page, '#home-last-synced'), /Last synced from Yahoo/);
      assert.ok(await page.$('#home-matchups .matchup'));
      // Rankings
      await go(page, 'rankings', '#rankings-table');
      assert.ok(await page.locator('#rankings-table tbody tr').count() > 20);
      await page.selectOption('#rank-source', { index: 1 });
      await page.waitForTimeout(400);
      assert.match(await text(page, 'main'), /Log in to see Yahoo's rankings/);
      // Start/Sit: two players from my roster
      const ids = await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('aidenff:v1')); return s.leagues['yahoo:424242'].rosters[0].players.filter((p) => p.pid).slice(3, 5).map((p) => p.pid); });
      await go(page, `startsit/${ids.join(',')}`, '#ss-verdict');
      assert.match(await text(page, '#ss-verdict'), /^Start .+\. (He's|They're) projected for/);
      // Trade
      await go(page, 'trade/2', '#trade-give-roster');
      await page.selectOption('#trade-give-roster', { index: 1 });
      await page.waitForSelector('#trade-get-roster');
      await page.selectOption('#trade-get-roster', { index: 1 });
      await page.waitForSelector('#trade-verdict');
      assert.match(await text(page, '#trade-verdict'), /trade|fair/i);
      // Waivers
      await go(page, 'waivers', '#waiver-table');
      assert.ok(await page.locator('#waiver-table tbody tr').count() > 5);
      // Players + card
      await go(page, 'players', '#players-table');
      await page.click('#players-table tbody tr:first-child a');
      await page.waitForSelector('#player-card[open]');
      assert.ok(await page.$('#player-card svg'), 'weekly chart');
      // Mock draft
      await go(page, 'draft', '#draft-start-btn');
      await page.selectOption('#draft-timer', { index: 0 }).catch(() => {});
      await page.click('#draft-start-btn');
      for (let i = 0; i < 40 && !(await page.$('#draft-grade')); i++) {
        if (await page.$('[data-draft]:not([disabled])')) await page.click('[data-draft]:not([disabled]) >> nth=0');
        else if (await page.$('#draft-fast-btn[aria-pressed="false"]')) await page.click('#draft-fast-btn');
        await page.waitForTimeout(150);
      }
      await page.waitForSelector('#draft-grade', { timeout: 20000 });
      assert.match(await text(page, '#draft-grade'), /^[A-D][+-]?$/);
      // Advisor
      await go(page, 'advisor', '#advisor-question');
      assert.match(await text(page, 'main'), /Waiver wire|Your lineup|Lineup/);
      assert.deepEqual(page.errors, []);
      await page.context().close();
    });

    await run('log in moves device data to the account; Yahoo ranks appear only when logged in', async () => {
      const page = await newPage(browser, { mock: true });
      await importExample(page);
      await go(page, 'settings', '#login-email');
      await page.fill('#login-email', 'fan@example.com');
      await page.click('#login-email-btn');
      await page.waitForFunction(() => /Your saved data was added to your account\./.test(document.querySelector('#toasts')?.textContent || ''), null, { timeout: 8000 });
      const calls = await page.evaluate(() => window.__mockCalls);
      assert.ok(calls.includes('save_league'), 'league pushed');
      assert.ok(calls.includes('get_my_data'), 'account pulled');
      const server = await page.evaluate(() => JSON.parse(localStorage.getItem('mock:server')));
      assert.deepEqual(Object.keys(server['user-1'].leagues), ['yahoo:424242']);
      assert.equal(server['user-1'].leagues['yahoo:424242'].rankings.length, example.rankings.length);
      await go(page, 'myteams', '#myteams-roster-table');
      assert.match(await text(page, '#myteams-roster'), /Yahoo ROS/);
      await go(page, 'rankings', '#rankings-table');
      await page.selectOption('#rank-source', { index: 1 });
      await page.waitForTimeout(400);
      assert.doesNotMatch(await text(page, 'main'), /Log in to see Yahoo's rankings/);
      // A rank list saved while logged in goes to the account.
      await go(page, 'rankings', '#rankings-table');
      await page.selectOption('#rank-source', { index: 0 });
      await page.waitForTimeout(300);
      await page.fill('#rank-list-name', 'Playoff ranks');
      await page.click('#rank-saveas-btn');
      await page.waitForTimeout(1500);
      const lists = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('mock:server'))['user-1'].rank_lists).map((l) => l.name));
      assert.ok(lists.includes('Playoff ranks'), `rank list synced (${lists})`);

      // Log out: data stays on the device, Yahoo ranks hide again.
      await go(page, 'settings', '#logout-btn');
      await page.click('#logout-btn');
      await page.waitForFunction(() => /You're logged out\. Data on this device is still here\./.test(document.querySelector('#toasts')?.textContent || ''));
      await go(page, 'myteams', '#myteams-roster-table');
      assert.doesNotMatch(await text(page, '#myteams-roster'), /Yahoo ROS/);
      assert.ok(await page.isVisible('#banner-login-link'));

      // A different account on the same device doesn't see the first one's leagues.
      await go(page, 'settings', '#login-email');
      await page.fill('#login-email', 'other@example.com');
      await page.click('#login-email-btn');
      await page.waitForFunction(() => /Logged in as other@example\.com/.test(document.querySelector('#toasts')?.textContent || ''));
      await page.waitForTimeout(1200);
      const keys = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('aidenff:v1')).leagues));
      assert.deepEqual(keys, [], 'first account data removed from the device');
      await go(page, 'settings', '#logout-btn');
      await page.click('#logout-btn');
      await page.waitForTimeout(400);

      // Logging back in as the first account brings the league back from the server.
      await page.fill('#login-email', 'fan@example.com');
      await page.click('#login-email-btn');
      await page.waitForTimeout(1500);
      const back = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('aidenff:v1')).leagues));
      assert.deepEqual(back, ['yahoo:424242']);
      assert.deepEqual(page.errors, []);
      await page.context().close();
    });

    await run('Sleeper import by username (faked Sleeper API)', async () => {
      const page = await newPage(browser);
      const fx = sleeperFixture();
      await page.route('https://api.sleeper.app/v1/**', (route) => {
        const path = new URL(route.request().url()).pathname.replace('/v1', '');
        const body = fx.routes[path];
        return body === undefined ? route.fulfill({ status: 404, body: 'null' }) : route.fulfill({ json: body });
      });
      await go(page, 'myteams', '#sleeper-username');
      await page.fill('#sleeper-username', 'sleeper_fan_1');
      await page.click('#sleeper-find-btn');
      await page.waitForSelector('[data-sleeper]');
      await page.click('[data-sleeper]');
      await page.waitForSelector('#myteams-league-card', { timeout: 10000 });
      await page.waitForSelector('#myteams-standings-table');
      assert.match(await text(page, 'main'), /Couch Coaches \(test\)/);
      assert.match(await text(page, '#myteams-league-card'), /Sleeper Team 1/, 'my team found from the username');
      assert.match(await text(page, '#myteams-last-synced'), /Last synced from Sleeper/);
      assert.equal(await page.locator('#myteams-roster-table tbody tr').count(), 9);
      assert.doesNotMatch(await text(page, '#myteams-roster'), /Not matched/, 'every player matched by Sleeper id');
      assert.ok(await page.$('#myteams-refresh-btn'), 'Sleeper leagues refresh in place');
      const lg = await page.evaluate(() => JSON.parse(localStorage.getItem('aidenff:v1')).leagues['sleeper:1048000000000000001']);
      assert.equal(lg.teams.length, 4);
      assert.equal(lg.matchups.length, 30, '2 matchups a week for 15 weeks');
      assert.equal(lg.draft.length, 36);
      assert.equal(lg.league.scoring_format, 'PPR');
      // Refresh replaces the league in place.
      await page.click('#myteams-refresh-btn');
      await page.waitForTimeout(1500);
      const keys = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('aidenff:v1')).leagues));
      assert.deepEqual(keys, ['sleeper:1048000000000000001']);
      assert.deepEqual(page.errors, []);
      await page.context().close();
    });

    await run('ESPN public league import (faked /api/espn)', async () => {
      const page = await newPage(browser);
      const fx = espnFixture();
      await page.route('**/api/espn?**', (route) => {
        const u = new URL(route.request().url());
        return u.searchParams.get('league') === fx.leagueId ? route.fulfill({ json: fx.body })
          : route.fulfill({ status: 403, json: { error: 'private', message: 'This ESPN league is private. Only public leagues can be imported.' } });
      });
      await go(page, 'myteams', '#espn-league-id');
      await page.fill('#espn-league-id', '1111');
      await page.click('#espn-import-btn');
      await page.waitForFunction(() => /private/.test(document.querySelector('#extra-import-result')?.textContent || ''));
      await page.fill('#espn-league-id', fx.leagueId);
      await page.click('#espn-import-btn');
      await page.waitForSelector('#myteams-myteam', { timeout: 10000 });
      await page.selectOption('#myteams-myteam', '2');
      await page.waitForSelector('#myteams-roster-table');
      assert.match(await text(page, '#myteams-league-card'), /ESPN Squad 2/);
      assert.equal(await page.locator('#myteams-roster-table tbody tr').count(), 9);
      assert.doesNotMatch(await text(page, '#myteams-roster'), /Not matched/, 'every player matched by ESPN id');
      const lg = await page.evaluate(() => JSON.parse(localStorage.getItem('aidenff:v1')).leagues['espn:7654321']);
      assert.equal(lg.league.scoring_format, 'Half PPR');
      assert.equal(lg.matchups.length, 30);
      assert.deepEqual(lg.league.playoff_weeks, [15]);
      assert.deepEqual(page.errors, []);
      await page.context().close();
    });

    await run('Yahoo rankings never ship in public files', async () => {
      const page = await newPage(browser);
      await go(page, 'home');
      const files = await page.evaluate(async () => (await (await fetch('/data/meta.json')).json()).files);
      for (const f of files) {
        const body = await page.evaluate(async (name) => (await fetch(`/data/${name}`)).text(), f);
        assert.doesNotMatch(body, /ros_projected|week_projected|season_actual/, `${f} has no Yahoo ranking views`);
      }
      await page.context().close();
    });
  } finally {
    await browser.close();
    server.kill();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
