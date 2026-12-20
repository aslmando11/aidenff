// AidenFF bootstrap: hash router, header, Ctrl+K search, auth and sync wiring.
import { store } from './lib/store.js';
import { auth } from './lib/auth.js';
import { MSG } from './lib/messages.js';
import { esc, toast, setBanner, skeleton, posBadge, $ } from './lib/ui.js';
import { loadCore, searchPlayers } from './lib/data.js';
import { onLogin, startAutoSync, pullAll } from './lib/sync.js';

export const ROUTES = {
  home: { title: 'Home', load: () => import('./pages/home.js') },
  myteams: { title: 'My Teams', load: () => import('./pages/myteams.js') },
  'import-yahoo': { title: 'Import Yahoo', load: () => import('./pages/import-yahoo.js') },
  rankings: { title: 'Rankings', load: () => import('./pages/rankings.js') },
  startsit: { title: 'Start/Sit', load: () => import('./pages/startsit.js') },
  trade: { title: 'Trade', load: () => import('./pages/trade.js') },
  waivers: { title: 'Waivers', load: () => import('./pages/waivers.js') },
  players: { title: 'Players', load: () => import('./pages/players.js') },
  draft: { title: 'Mock Draft', load: () => import('./pages/draft.js') },
  advisor: { title: 'Advisor', load: () => import('./pages/advisor.js') },
  settings: { title: 'Settings', load: () => import('./pages/settings.js') },
};

const main = document.getElementById('main');
let current = { name: null, cleanup: null, token: 0 };

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  // Ignore auth tokens or other key=value fragments.
  if (raw.includes('=')) return { name: 'home', params: [] };
  const [name, ...params] = raw.split('/');
  return { name: ROUTES[name] ? name : 'home', params: params.map((p) => decodeURIComponent(p)), known: !!ROUTES[name] };
}

export function navigate(hash) {
  if (location.hash === hash) route();
  else location.hash = hash;
}

async function route({ keepScroll = false } = {}) {
  const { name, params } = parseHash();
  const token = ++current.token;
  if (typeof current.cleanup === 'function') {
    try { current.cleanup(); } catch (err) { console.error(err); }
  }
  current.cleanup = null;
  // A player card or other dialog left open shouldn't cover the next page.
  if (!keepScroll) document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  const sameRoute = current.name === name;
  current.name = name;
  for (const a of document.querySelectorAll('#tabs a')) {
    if (a.dataset.route === name) {
      a.setAttribute('aria-current', 'page');
      if (!sameRoute) a.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    } else a.removeAttribute('aria-current');
  }
  document.title = `${ROUTES[name].title} · AidenFF`;
  if (!sameRoute) main.innerHTML = skeleton(2);
  try {
    const mod = await ROUTES[name].load();
    if (token !== current.token) return;
    const result = await mod.render(main, params, { navigate, rerender: () => route({ keepScroll: true }) });
    if (token !== current.token) { if (typeof result === 'function') result(); return; }
    current.cleanup = result;
    if (!sameRoute && !keepScroll) {
      window.scrollTo(0, 0);
      main.focus({ preventScroll: true });
    }
  } catch (err) {
    console.error(err);
    if (token === current.token) {
      main.innerHTML = `<div class="page"><div class="msg bad" role="alert"><p>${esc(MSG.generalError)}</p></div></div>`;
    }
  }
}

// Header account state + logged-out banner ------------------------------------
function updateAccountUI() {
  const link = document.getElementById('account-link');
  const u = auth.user;
  if (u) {
    link.textContent = u.email || 'Account';
    link.classList.add('logged-in');
    link.title = MSG.loggedIn(u.email || '');
    setBanner('login', '');
  } else {
    link.textContent = 'Log in';
    link.classList.remove('logged-in');
    link.removeAttribute('title');
    if (!auth.ready && auth.likelyLoggedIn()) return;
    setBanner('login', `<span>${esc(MSG.loggedOutBanner)}</span> <a href="#settings" id="banner-login-link">Log in</a>`);
  }
}

// Ctrl+K search ------------------------------------------------------------
function setupSearch() {
  const dlg = document.getElementById('search-dialog');
  const input = document.getElementById('player-search');
  const list = document.getElementById('search-results');
  let results = [];
  let sel = 0;
  let db = null;

  const draw = () => {
    const q = input.value.trim();
    if (!q) { list.innerHTML = ''; return; }
    if (!results.length) {
      list.innerHTML = `<li class="empty-li" role="option" aria-disabled="true">${esc(MSG.noResults(q))}</li>`;
      return;
    }
    list.innerHTML = results.map((p, i) => `<li role="option" id="sr-${i}" data-i="${i}" aria-selected="${i === sel}">
      ${posBadge(p.pos)} <strong>${esc(p.name)}</strong> <small>${esc(p.team || 'FA')}${p.injury ? ` · ${esc(p.injury)}` : ''}</small></li>`).join('');
    input.setAttribute('aria-activedescendant', `sr-${sel}`);
  };
  const open = async () => {
    if (!dlg.open) dlg.showModal();
    input.value = '';
    results = [];
    draw();
    input.focus();
    db = db || await loadCore();
  };
  const pick = async (i) => {
    const p = results[i];
    if (!p) return;
    dlg.close();
    const { openPlayerCard } = await import('./lib/playercard.js');
    openPlayerCard(p.id);
  };
  input.addEventListener('input', async () => {
    db = db || await loadCore();
    results = searchPlayers(db, input.value).slice(0, 12);
    sel = 0;
    draw();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { sel = Math.min(results.length - 1, sel + 1); draw(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(sel); }
  });
  list.addEventListener('click', (e) => {
    const li = e.target.closest('li[data-i]');
    if (li) pick(Number(li.dataset.i));
  });
  document.getElementById('search-form').addEventListener('submit', (e) => { e.preventDefault(); pick(sel); });
  document.getElementById('search-open').addEventListener('click', open);
  document.getElementById('search-close').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); open(); }
    else if (e.key === '/' && !typing && !dlg.open) { e.preventDefault(); open(); }
  });
}

// Player links open the card in place instead of leaving the page.
function setupPlayerLinks() {
  document.addEventListener('click', async (e) => {
    const a = e.target.closest('a[href^="#players/"]');
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (current.name === 'players') return; // the Players page handles its own links
    e.preventDefault();
    const id = decodeURIComponent(a.getAttribute('href').split('/')[1] || '');
    const { openPlayerCard } = await import('./lib/playercard.js');
    openPlayerCard(id);
  });
}

function setupOffline() {
  const update = () => setBanner('offline', navigator.onLine ? '' : esc(MSG.offline), 'warn');
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  update();
}

function applyTheme() {
  let t = store.get().settings.theme || 'dark';
  if (t === 'system') t = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  document.documentElement.dataset.theme = t;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = t === 'light' ? '#f4f6f9' : '#0b0f14';
}

async function start() {
  applyTheme();
  setupSearch();
  setupPlayerLinks();
  setupOffline();
  document.getElementById('skip-link').addEventListener('click', (e) => { e.preventDefault(); main.focus(); });
  window.addEventListener('hashchange', () => route());
  store.subscribe((_s, info) => {
    if (info.kind === 'settings' || info.kind === 'reset') applyTheme();
    if (info.kind === 'pull' || info.kind === 'reset') {
      // Data came from the account (or was cleared): refresh the open page.
      if (!['import-yahoo', 'draft'].includes(current.name)) route({ keepScroll: true });
    }
  });

  auth.onChange(async (u, event) => {
    updateAccountUI();
    if (event === 'SIGNED_IN' && u) {
      toast(MSG.loggedIn(u.email || ''));
      await onLogin(u);
      route({ keepScroll: true });
    } else if (event === 'INITIAL' && u) {
      // Returning visit: push anything pending, then refresh from the account.
      onLogin(u).catch((err) => console.error(err));
    } else if (event === 'SIGNED_OUT') {
      route({ keepScroll: true });
    }
    if (event === 'INITIAL' && current.name === 'settings') route({ keepScroll: true });
  });

  updateAccountUI();
  route();
  loadCore().catch((err) => console.error(err)); // warm the data cache
  startAutoSync();
  auth.init();

  if ('serviceWorker' in navigator && !navigator.webdriver && location.hostname !== '127.0.0.1') {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  }
}

window.__aidenff = { store, auth, pullAll, navigate };
start();
