// Supabase auth (Google and email magic link). Loaded only when config.js
// has a Supabase URL and anon key, so the site works fine without it.
import config from '/config.js';

let client = null;
let user = null;
let ready = false;
let googleCheck = null;
const listeners = new Set();

function emit(event) {
  for (const fn of listeners) {
    try { fn(user, event); } catch (err) { console.error(err); }
  }
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = resolve;
    s.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(s);
  });
}

export const auth = {
  get user() { return user; },
  get client() { return client; },
  get ready() { return ready; },
  isConfigured: () => !!client,
  /**
   * Best guess before auth has loaded, so the page doesn't jump when the
   * logged-out banner appears or disappears: no accounts set up means logged
   * out; otherwise a saved Supabase session means probably logged in.
   */
  likelyLoggedIn() {
    if (!window.__AIDENFF_TEST_SUPABASE__ && !(config.SUPABASE_URL && config.SUPABASE_ANON_KEY)) return false;
    try {
      for (let i = 0; i < localStorage.length; i++) if (/^sb-.*-auth-token$/.test(localStorage.key(i))) return true;
    } catch { /* storage blocked */ }
    return false;
  },
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },

  async init() {
    try {
      // Tests can inject a fake client with the same surface as supabase-js.
      if (window.__AIDENFF_TEST_SUPABASE__) {
        client = window.__AIDENFF_TEST_SUPABASE__;
      } else if (config.SUPABASE_URL && config.SUPABASE_ANON_KEY) {
        await loadScript('/vendor/supabase.js');
        client = window.supabase.createClient(config.SUPABASE_URL, config.SUPABASE_ANON_KEY, {
          auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
        });
      }
    } catch (err) {
      console.error('Auth failed to load', err);
      client = null;
    }
    if (!client) {
      ready = true;
      emit('INITIAL');
      return;
    }
    const cameFromLink = /[?&](code|token_hash|error_description)=/.test(location.search);
    try {
      const { data } = await client.auth.getSession();
      user = data?.session?.user || null;
    } catch (err) {
      console.error(err);
    }
    if (cameFromLink) {
      // Remove the one-time login code from the address bar.
      history.replaceState(null, '', location.pathname + (location.hash || '#home'));
    }
    ready = true;
    emit(cameFromLink && user ? 'SIGNED_IN' : 'INITIAL');
    client.auth.onAuthStateChange((event, session) => {
      const next = session?.user || null;
      const changed = (next?.id || null) !== (user?.id || null);
      user = next;
      if (event === 'SIGNED_IN' && changed) emit('SIGNED_IN');
      else if (event === 'SIGNED_OUT') emit('SIGNED_OUT');
      else if (changed) emit(event);
    });
  },

  redirectUrl() {
    return `${location.origin}/`;
  },

  async loginWithEmail(email) {
    if (!client) throw new Error('Accounts are not set up');
    const { error } = await client.auth.signInWithOtp({ email, options: { emailRedirectTo: this.redirectUrl() } });
    if (error) throw error;
  },

  /** Whether Google login is switched on in Supabase. The button stays hidden until it is. */
  googleEnabled() {
    if (!client) return Promise.resolve(false);
    if (client === window.__AIDENFF_TEST_SUPABASE__) return Promise.resolve(client.googleEnabled !== false);
    if (!googleCheck) {
      googleCheck = fetch(`${config.SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: config.SUPABASE_ANON_KEY } })
        .then((res) => (res.ok ? res.json() : null))
        .then((s) => !!s?.external?.google)
        .catch(() => false);
    }
    return googleCheck;
  },

  async loginWithGoogle() {
    if (!client) throw new Error('Accounts are not set up');
    const { error } = await client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: this.redirectUrl() } });
    if (error) throw error;
  },

  async logout() {
    if (!client) return;
    await client.auth.signOut();
    user = null;
    emit('SIGNED_OUT');
  },

  async rpc(name, args = {}) {
    if (!client) throw new Error('Accounts are not set up');
    const { data, error } = await client.rpc(name, args);
    if (error) throw error;
    return data;
  },
};
