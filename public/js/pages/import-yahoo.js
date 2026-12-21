// Import Yahoo: the paste boxes Claude in Chrome fills in. Works in one piece
// or section by section; re-syncs update the league in place.
import { loadCore, searchPlayers } from '../lib/data.js';
import { store, leagueKey } from '../lib/store.js';
import { auth } from '../lib/auth.js';
import { MSG } from '../lib/messages.js';
import { esc, toast, skeleton, openModal, attachPlayerAutocomplete, posBadge, copyText } from '../lib/ui.js';
import { FULL_SYNC, QUICK_SYNC } from '../lib/syncmessages.js';
import { SECTIONS, extractJSON, toSections, cleanSections, mergeLeague, matchLeague, importCounts, missingSections } from '../lib/yahoo.js';
import { leagueName } from '../lib/league.js';

const SYNC_MESSAGES = [
  { id: 'full', name: 'Full sync', text: FULL_SYNC, when: 'The first time, and whenever you want everything: transactions, the draft and every ranking view.' },
  { id: 'quick', name: 'Quick sync', text: QUICK_SYNC, when: 'Once a week: standings, rosters, this week\'s matchup and Yahoo\'s rest-of-season ranks.' },
];

function syncCardHTML() {
  return `<section class="card stack" id="yahoo-sync-help" aria-labelledby="yahoo-sync-h">
      <h2 id="yahoo-sync-h">Sync with Claude in Chrome</h2>
      <p>Open your league on Yahoo Fantasy in Chrome, open Claude in Chrome, and paste one of these messages. Claude reads your league, fills in the boxes below and tells you the result line.</p>
      <div class="grid grid-2">
        ${SYNC_MESSAGES.map((m) => `<div class="stack sync-msg-box">
          <div class="card-head"><h3 id="${m.id}-sync-h">${esc(m.name)}</h3><button type="button" class="btn btn-sm btn-primary" id="copy-${m.id}-sync" data-copy="${m.id}" aria-label="Copy message: ${esc(m.name)}">Copy message</button></div>
          <p class="muted small">${esc(m.when)}</p>
          <div class="sync-msg" role="region" aria-labelledby="${m.id}-sync-h" tabindex="0"><pre id="${m.id}-sync-text">${esc(m.text)}</pre></div>
        </div>`).join('')}
      </div>
      <p class="muted small">Yahoo's rankings are only shown inside your own account and are never published on a public page.</p>
    </section>`;
}

const SECTION_HELP = {
  league: 'League settings: name, scoring, roster slots, playoff weeks, my team ID',
  teams: 'Standings: every team with record and points',
  rosters: 'Every team\'s roster',
  matchups: 'Weekly matchups and scores',
  transactions: 'Adds, drops and trades',
  draft: 'Draft results',
  rankings: 'Yahoo rankings (private to your account)',
};

let lastResult = null; // { lines: [{text, type}], key, unmatched }

export async function render(root) {
  root.innerHTML = skeleton(3);
  const db = await loadCore();
  draw(root, db);
}

function draw(root, db) {
  const pending = store.get().pendingYahoo || {};
  const pendingNames = SECTIONS.filter((s) => pending[s] !== undefined);
  root.innerHTML = `<div class="page stack">
    <div class="page-head"><div><h1>Import Yahoo league</h1><p>${esc(MSG.importIntro)}</p></div></div>
    ${syncCardHTML()}
    <div class="card stack">
      <div class="field">
        <label for="yahoo-json">Paste Yahoo league JSON</label>
        <textarea id="yahoo-json" class="big" spellcheck="false" placeholder='{"league": {...}, "teams": [...], "rosters": [...], ...}'></textarea>
      </div>
      <div class="row">
        <button type="button" class="btn btn-primary" id="yahoo-import-btn">Import league</button>
        <button type="button" class="btn btn-ghost" id="yahoo-example-btn">Try the example league</button>
      </div>
      <div id="yahoo-result-box" aria-live="polite">${resultHTML()}</div>
    </div>
    <div class="card stack">
      <div class="card-head"><h2>Or paste one section at a time</h2>${pendingNames.length ? `<button type="button" class="btn btn-sm btn-ghost" id="yahoo-clear-pending">Clear saved sections</button>` : ''}</div>
      <p class="muted small">Each box takes one part of the JSON. Click “Save section” after pasting. Sections are kept on this device until the league section arrives, so the order doesn't matter.${pendingNames.length ? ` Waiting to import: ${pendingNames.map(esc).join(', ')}.` : ''}</p>
      <div class="grid grid-2">
        ${SECTIONS.map((s) => `<div class="field section-box">
          <label for="yahoo-${s}">${esc(s)}</label>
          <small id="yahoo-${s}-help">${esc(SECTION_HELP[s])}</small>
          <textarea id="yahoo-${s}" spellcheck="false" aria-describedby="yahoo-${s}-help"></textarea>
          <div class="row"><button type="button" class="btn btn-sm" id="yahoo-${s}-save" data-section="${s}">Save section</button>${pending[s] !== undefined ? '<span class="badge good">Saved</span>' : ''}</div>
        </div>`).join('')}
      </div>
    </div>
  </div>`;

  root.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
    const m = SYNC_MESSAGES.find((x) => x.id === b.dataset.copy);
    const ok = await copyText(m.text);
    toast(ok ? `Copied the ${m.name} message. Paste it into Claude in Chrome.` : MSG.generalError, ok ? 'good' : 'bad');
  }));
  root.querySelector('#yahoo-import-btn').addEventListener('click', () => {
    const text = root.querySelector('#yahoo-json').value;
    handle(root, db, text, null);
  });
  root.querySelector('#yahoo-example-btn').addEventListener('click', async () => {
    try {
      const res = await fetch('/example/example-league.json');
      const text = await res.text();
      root.querySelector('#yahoo-json').value = text;
      handle(root, db, text, null);
    } catch {
      toast(MSG.generalError, 'bad');
    }
  });
  root.querySelectorAll('[data-section]').forEach((b) => b.addEventListener('click', () => {
    const s = b.dataset.section;
    handle(root, db, root.querySelector(`#yahoo-${s}`).value, s);
  }));
  root.querySelector('#yahoo-clear-pending')?.addEventListener('click', () => {
    store.update((st) => { st.pendingYahoo = null; }, { kind: 'local' });
    draw(root, db);
  });
  bindResult(root, db);
}

function resultHTML() {
  if (!lastResult) return '<p class="result-line muted" id="yahoo-import-result"></p>';
  const [first, ...rest] = lastResult.lines;
  return `<p class="result-line msg ${first.type || ''}" id="yahoo-import-result">${esc(first.text)}</p>
    ${rest.map((l) => `<p class="msg ${l.type || ''}">${esc(l.text)}${l.link ? ` <button type="button" class="link-btn" id="yahoo-match-btn">${esc(MSG.unmatchedLink)}</button>` : ''}</p>`).join('')}
    ${lastResult.key ? '<div class="row"><a class="btn btn-primary" id="open-myteams-btn" href="#myteams">Open My Teams</a></div>' : ''}`;
}

function bindResult(root, db) {
  root.querySelector('#yahoo-match-btn')?.addEventListener('click', () => openMatcher(db, lastResult.key, () => {
    const lg = store.getLeague(lastResult.key);
    const { unmatched } = matchLeague(lg, db);
    store.saveLeague(lg);
    lastResult = buildResult(lg, unmatched, { updated: false });
    const box = root.querySelector('#yahoo-result-box');
    if (box) { box.innerHTML = resultHTML(); bindResult(root, db); }
  }));
}

function showResult(root, db, result) {
  lastResult = result;
  draw(root, db);
  root.querySelector('#yahoo-import-result')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function handle(root, db, text, section) {
  const parsed = extractJSON(text);
  if (parsed.error) { showResult(root, db, { lines: [{ text: MSG.invalidData, type: 'bad' }] }); return; }
  const { sections, errors } = toSections(parsed.value, section);
  if (errors.includes('top') || errors.length) { showResult(root, db, { lines: [{ text: MSG.invalidData, type: 'bad' }] }); return; }
  const clean = cleanSections(sections);
  // Merge with anything saved earlier, section by section.
  const pending = { ...(store.get().pendingYahoo || {}) };
  for (const [k, v] of Object.entries(clean)) pending[k] = v;
  const leagueId = pending.league?.league_id ? String(pending.league.league_id) : null;
  if (section) toast(MSG.sectionSaved(section));
  if (!leagueId) {
    store.update((st) => { st.pendingYahoo = pending; }, { kind: 'local' });
    showResult(root, db, { lines: [{ text: MSG.missingSection('league'), type: 'warn' }] });
    return;
  }
  const key = leagueKey('yahoo', leagueId);
  const existing = store.getLeague(key);
  const lg = mergeLeague(existing, pending);
  const { unmatched } = matchLeague(lg, db);
  lg.syncedAt = Date.now();
  store.saveLeague(lg);
  store.setActiveLeague(key);
  // Keep the buffer so later sections of the same sync still merge; it is
  // cleared when a different league arrives.
  store.update((st) => { st.pendingYahoo = { league: pending.league }; }, { kind: 'local' });
  showResult(root, db, buildResult(lg, unmatched, { updated: !!existing }));
}

function buildResult(lg, unmatched, { updated }) {
  const lines = [{ text: MSG.importSuccess(importCounts(lg, unmatched)), type: 'good' }];
  if (updated) lines.push({ text: MSG.resynced(leagueName(lg)), type: 'good' });
  for (const s of missingSections(lg)) lines.push({ text: MSG.missingSection(s), type: 'warn' });
  if (unmatched.length) lines.push({ text: MSG.unmatchedPlayers(unmatched.length), type: 'warn', link: true });
  if (!auth.user) lines.push({ text: MSG.savedBeforeLogin, type: '' });
  return { lines, key: lg.key, unmatched };
}

/** The fix screen for players we couldn't match. Also used by My Teams. */
export async function openMatcher(db, key, onDone) {
  const lg = store.getLeague(key);
  if (!lg) return;
  const { unmatched } = matchLeague(lg, db);
  const dlg = openModal({
    title: 'Match players',
    id: 'match-dialog',
    html: unmatched.length ? `<p>Pick the right player for each name. Your choices are remembered for future syncs.</p>
      <ul class="list">${unmatched.map((u, i) => `<li class="stack" style="align-items:stretch">
        <div><strong>${esc(u.row.name || 'Unknown')}</strong> <small>${esc((u.row.positions || []).join('/'))} · ${esc(u.row.nfl_team || '')} · Yahoo ID ${esc(u.row.yahoo_id || '—')}</small></div>
        <div class="field"><label for="match-${i}">AidenFF player</label><input id="match-${i}" type="text" data-key="${esc(u.key)}" placeholder="Type a name"></div>
      </li>`).join('')}</ul>
      <div class="row"><button type="button" class="btn btn-primary" id="match-done-btn">Done</button></div>`
      : '<p>Every player is matched.</p>',
    onClose: () => onDone?.(),
  });
  dlg.querySelectorAll('input[data-key]').forEach((input) => {
    attachPlayerAutocomplete(input, {
      search: (q) => searchPlayers(db, q).slice(0, 8),
      render: (p) => `${posBadge(p.pos)} ${esc(p.name)} <small>${esc(p.team || 'FA')}</small>`,
      onPick: (p) => {
        input.value = `${p.name} (${p.pos}, ${p.team || 'FA'})`;
        const fresh = store.getLeague(key);
        fresh.matches = { ...(fresh.matches || {}), [input.dataset.key]: p.id };
        store.saveLeague(fresh);
      },
    });
  });
  dlg.querySelector('#match-done-btn')?.addEventListener('click', () => dlg.close());
}
