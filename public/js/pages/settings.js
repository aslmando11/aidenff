// #settings — account, scoring format, theme, optional API keys, data export, delete account.
import { store, keys } from '../lib/store.js';
import { auth } from '../lib/auth.js';
import { MSG } from '../lib/messages.js';
import { esc, toast, download, $ } from '../lib/ui.js';
import { deleteAccount } from '../lib/sync.js';

export const AI_MODELS = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 (most capable, default)' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (faster, cheaper)' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (fastest, cheapest)' },
];

function accountHTML() {
  if (!auth.isConfigured()) {
    return `<div class="msg warn"><p>Accounts aren't switched on for this copy of AidenFF yet. Everything still works and is saved on this device. To turn on login, follow “Connect Supabase” in the README.</p></div>`;
  }
  const u = auth.user;
  if (u) {
    return `<p id="account-status" class="result-line">${esc(MSG.loggedIn(u.email || ''))}</p>
      <div class="row"><button type="button" class="btn" id="logout-btn">Log out</button></div>`;
  }
  return `<p class="muted">Log in to keep your leagues, rankings and settings on every device. No password needed.</p>
    <div class="stack">
      <form id="login-email-form" class="inline-fields" novalidate>
        <div class="field"><label for="login-email">Email</label><input id="login-email" type="email" autocomplete="email" placeholder="you@example.com" required></div>
        <button type="submit" class="btn btn-primary" id="login-email-btn">Email me a login link</button>
      </form>
      <p id="login-status" class="result-line" role="status"></p>
      <small>Open the login link in this same browser.</small>
      <button type="button" class="btn" id="login-google" hidden>
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
        Log in with Google
      </button>
    </div>`;
}

export async function render(root) {
  const st = store.get();
  const s = st.settings;
  const k = keys.all();
  root.innerHTML = `<div class="page">
    <div class="page-head"><div><h1>Settings</h1><p>Everything here is free. Your API keys never leave this browser.</p></div></div>
    <div class="grid grid-2">
      <section class="card" aria-labelledby="acct-h"><h2 id="acct-h">Account</h2>${accountHTML()}</section>

      <section class="card" aria-labelledby="fmt-h">
        <h2 id="fmt-h">Scoring format</h2>
        <p class="muted">Used by every tool when you haven't picked an imported league.</p>
        <fieldset><legend>Format</legend>
          <div class="row">
            <label class="choice"><input type="radio" name="scoring" id="scoring-ppr" value="PPR" ${s.scoring === 'PPR' ? 'checked' : ''}> PPR</label>
            <label class="choice"><input type="radio" name="scoring" id="scoring-half" value="HALF" ${s.scoring === 'HALF' ? 'checked' : ''}> Half PPR</label>
            <label class="choice"><input type="radio" name="scoring" id="scoring-std" value="STD" ${s.scoring === 'STD' ? 'checked' : ''}> Standard</label>
          </div>
        </fieldset>
        <div class="field" style="margin-top:.8rem"><label for="theme-select">Theme</label>
          <select id="theme-select">
            <option value="dark" ${s.theme === 'dark' ? 'selected' : ''}>Dark</option>
            <option value="light" ${s.theme === 'light' ? 'selected' : ''}>Light</option>
            <option value="system" ${s.theme === 'system' ? 'selected' : ''}>Match my device</option>
          </select>
        </div>
      </section>

      <section class="card" aria-labelledby="keys-h">
        <h2 id="keys-h">Optional API keys</h2>
        <p class="muted">Not needed for anything on the site. Keys are stored only in this browser and are never saved to your account.</p>
        <form id="keys-form" class="stack" autocomplete="off">
          <div class="field"><label for="anthropic-key">Claude API key (for Ask AI)</label>
            <input id="anthropic-key" type="password" placeholder="sk-ant-…" value="${esc(k.anthropic || '')}">
            <small>Get one at console.anthropic.com. You pay Anthropic directly for what you use.</small></div>
          <div class="field"><label for="ai-model">Ask AI model</label>
            <select id="ai-model">${AI_MODELS.map((m) => `<option value="${m.id}" ${s.aiModel === m.id ? 'selected' : ''}>${esc(m.label)}</option>`).join('')}</select></div>
          <div class="field"><label for="odds-key">Odds API key (optional betting lines and props)</label>
            <input id="odds-key" type="password" placeholder="the-odds-api.com key" value="${esc(k.odds || '')}">
            <small>Free tier from the-odds-api.com. Without it, AidenFF uses the free lines in its own data.</small></div>
          <div class="row"><button type="submit" class="btn btn-primary" id="save-keys-btn">Save keys</button>
            <button type="button" class="btn btn-ghost" id="clear-keys-btn">Remove keys</button></div>
        </form>
      </section>

      <section class="card" aria-labelledby="data-h">
        <h2 id="data-h">Your data</h2>
        <p class="muted">Download everything you've saved (leagues, custom rankings and settings) as one JSON file.</p>
        <div class="row">
          <button type="button" class="btn" id="export-data-btn">Export all my data</button>
          <label class="btn" for="import-data-file">Import a data file</label>
          <input type="file" id="import-data-file" accept="application/json,.json" class="visually-hidden">
        </div>
        <hr>
        <p class="muted">Remove leagues, rankings and settings from this device only.</p>
        <button type="button" class="btn btn-danger" id="clear-local-btn">Clear data on this device</button>
        ${auth.user ? `<hr><h3>Delete account</h3><p class="muted">Deletes your account and everything saved in it.</p>
          <button type="button" class="btn btn-danger" id="delete-account-btn">Delete my account</button>` : ''}
      </section>
    </div>
  </div>`;

  root.querySelectorAll('input[name="scoring"]').forEach((r) => r.addEventListener('change', () => {
    store.setSettings({ scoring: r.value });
    toast(`Scoring format set to ${r.parentElement.textContent.trim()}.`);
  }));
  $('#theme-select', root).addEventListener('change', (e) => store.setSettings({ theme: e.target.value }));
  $('#ai-model', root).addEventListener('change', (e) => store.setSettings({ aiModel: e.target.value }));

  $('#keys-form', root).addEventListener('submit', (e) => {
    e.preventDefault();
    keys.set('anthropic', $('#anthropic-key', root).value.trim());
    keys.set('odds', $('#odds-key', root).value.trim());
    toast('Keys saved in this browser.');
  });
  $('#clear-keys-btn', root).addEventListener('click', () => {
    keys.clear();
    $('#anthropic-key', root).value = '';
    $('#odds-key', root).value = '';
    toast('Keys removed from this browser.');
  });

  $('#export-data-btn', root).addEventListener('click', () => {
    const data = store.exportAll();
    download(`aidenff-data-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2), 'application/json');
  });
  $('#import-data-file', root).addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (data.app !== 'AidenFF') throw new Error('Not an AidenFF export');
      store.importAll(data);
      toast('Data imported.');
    } catch (err) {
      console.error(err);
      toast(MSG.generalError, 'bad');
    }
  });
  $('#clear-local-btn', root).addEventListener('click', () => {
    if (!confirm('Remove all leagues, rankings and settings from this device?')) return;
    store.clearAll();
    toast('Data on this device was cleared.');
  });

  const delBtn = $('#delete-account-btn', root);
  if (delBtn) {
    delBtn.addEventListener('click', async () => {
      if (!confirm(MSG.deleteConfirm)) return;
      try {
        delBtn.disabled = true;
        await deleteAccount();
        toast(MSG.accountDeleted);
      } catch (err) {
        console.error(err);
        toast(MSG.generalError, 'bad');
        delBtn.disabled = false;
      }
    });
  }

  const google = $('#login-google', root);
  if (google) {
    google.addEventListener('click', async () => {
      try { await auth.loginWithGoogle(); } catch (err) { console.error(err); toast(MSG.generalError, 'bad'); }
    });
    auth.googleEnabled().then((on) => { if (on) google.hidden = false; });
  }
  const form = $('#login-email-form', root);
  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = $('#login-email', root).value.trim();
      const status = $('#login-status', root);
      if (!/^\S+@\S+\.\S+$/.test(email)) { status.textContent = 'Enter a valid email address.'; return; }
      const btn = $('#login-email-btn', root);
      btn.disabled = true;
      try {
        await auth.loginWithEmail(email);
        status.textContent = MSG.loginEmailSent;
        toast(MSG.loginEmailSent);
      } catch (err) {
        console.error(err);
        status.textContent = MSG.generalError;
      } finally {
        btn.disabled = false;
      }
    });
  }
  const logout = $('#logout-btn', root);
  if (logout) {
    logout.addEventListener('click', async () => {
      await auth.logout();
      toast(MSG.loggedOut);
    });
  }
}
