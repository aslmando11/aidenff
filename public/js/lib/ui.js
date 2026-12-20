// Small UI helpers shared by every page.

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
}

export function $(sel, root = document) { return root.querySelector(sel); }
export function $$(sel, root = document) { return Array.from(root.querySelectorAll(sel)); }

export function fmt(n, digits = 1) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return Number(n).toFixed(digits);
}
export function fmtInt(n) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return Math.round(n).toLocaleString();
}
export function pct(n, digits = 0) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return `${(n * 100).toFixed(digits)}%`;
}
export function signed(n, digits = 1) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return `${n > 0 ? '+' : ''}${Number(n).toFixed(digits)}`;
}

export function timeAgo(ts) {
  if (!ts) return 'never';
  const s = Math.max(0, (Date.now() - new Date(ts).getTime()) / 1000);
  if (s < 60) return "less than a minute";
  const m = s / 60;
  if (m < 60) return `${Math.round(m)} minute${Math.round(m) === 1 ? '' : 's'}`;
  const h = m / 60;
  if (h < 48) return `${Math.round(h)} hour${Math.round(h) === 1 ? '' : 's'}`;
  const d = h / 24;
  return `${Math.round(d)} days`;
}

// Toasts ----------------------------------------------------------------
export function toast(message, type = 'good', ms = 4500) {
  const box = document.getElementById('toasts');
  if (!box) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.setAttribute('role', type === 'bad' ? 'alert' : 'status');
  el.textContent = message;
  box.appendChild(el);
  setTimeout(() => el.remove(), ms);
}

// Banners (logged-out notice, offline, stale data) -----------------------
const banners = new Map();
export function setBanner(id, html, type = '') {
  const host = document.getElementById('banners');
  if (!host) return;
  let el = banners.get(id);
  if (!el) {
    // Adopt a banner already in the page (index.html renders the logged-out one early).
    el = document.getElementById(`banner-${id}`);
    if (el) banners.set(id, el);
  }
  if (!html) {
    if (el) { el.remove(); banners.delete(id); }
    return;
  }
  if (!el) {
    el = document.createElement('div');
    el.id = `banner-${id}`;
    el.setAttribute('role', 'status');
    host.appendChild(el);
    banners.set(id, el);
  }
  el.className = `banner ${type}`;
  el.innerHTML = html;
}

// Files -----------------------------------------------------------------
export function download(filename, text, mime = 'text/plain') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

export function toCSV(rows) {
  return rows.map((r) => r.map((v) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(',')).join('\n');
}

// Pieces ------------------------------------------------------------------
export function skeleton(lines = 3) {
  return `<div class="page" aria-busy="true"><div class="skeleton skeleton-title"></div>${'<div class="skeleton skeleton-block"></div>'.repeat(lines)}</div>`;
}
export function skeletonLines(n = 4) {
  return `<div aria-busy="true">${'<div class="skeleton skeleton-line"></div>'.repeat(n)}</div>`;
}

export function emptyState(message, actionsHtml = '') {
  return `<div class="empty"><p>${esc(message)}</p>${actionsHtml}</div>`;
}

export function posBadge(pos) {
  return `<span class="badge pos-${esc(pos)}">${esc(pos)}</span>`;
}

export function injuryBadge(status) {
  if (!status) return '';
  const s = String(status);
  const cls = /^(q|questionable)$/i.test(s) ? 'q' : 'inj';
  const short = shortInjury(s);
  return `<span class="badge ${cls}" title="${esc(s)}">${esc(short)}</span>`;
}

export function shortInjury(s) {
  const t = String(s || '').toLowerCase();
  if (!t) return '';
  if (t.startsWith('q')) return 'Q';
  if (t.startsWith('d') && !t.startsWith('dnr')) return 'D';
  if (t.startsWith('o')) return 'OUT';
  if (t.includes('ir') || t.includes('reserve')) return 'IR';
  if (t.startsWith('pup')) return 'PUP';
  if (t.startsWith('sus')) return 'SUSP';
  if (t.includes('covid')) return 'COV';
  return s.length > 5 ? s.slice(0, 4).toUpperCase() : s.toUpperCase();
}

export function playerLink(p, label) {
  if (!p) return esc(label || '');
  return `<a class="player-name" href="#players/${encodeURIComponent(p.id)}">${esc(label || p.name)}</a>`;
}

export function debounce(fn, ms = 200) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

// Modal dialogs -----------------------------------------------------------
export function openModal({ title, html, onClose, id = 'modal' }) {
  let dlg = document.getElementById(id);
  if (dlg) dlg.remove();
  dlg = document.createElement('dialog');
  dlg.id = id;
  dlg.className = 'modal';
  dlg.setAttribute('aria-labelledby', `${id}-title`);
  dlg.innerHTML = `<div class="modal-head"><h2 id="${id}-title">${esc(title)}</h2><button type="button" class="btn btn-ghost" data-close aria-label="Close">✕</button></div><div class="modal-body">${html}</div>`;
  document.body.appendChild(dlg);
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg || e.target.closest('[data-close]')) dlg.close();
  });
  dlg.addEventListener('close', () => { dlg.remove(); onClose?.(); });
  dlg.showModal();
  return dlg;
}

/**
 * Player autocomplete attached to a text input.
 * search(query) -> players; onPick(player) is called on selection.
 */
export function attachPlayerAutocomplete(input, { search, onPick, render }) {
  const wrap = input.parentElement;
  wrap.classList.add('ac');
  const list = document.createElement('ul');
  list.className = 'ac-list';
  list.hidden = true;
  list.setAttribute('role', 'listbox');
  list.id = `${input.id || 'ac'}-list`;
  input.setAttribute('aria-controls', list.id);
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('autocomplete', 'off');
  wrap.appendChild(list);
  let items = [];
  let sel = -1;
  const draw = () => {
    list.innerHTML = items.map((p, i) => `<li role="option" data-i="${i}" aria-selected="${i === sel}">${render ? render(p) : `${posBadge(p.pos)} ${esc(p.name)} <small>${esc(p.team || '')}</small>`}</li>`).join('');
    list.hidden = items.length === 0;
  };
  const pick = (i) => {
    const p = items[i];
    if (!p) return;
    items = [];
    draw();
    onPick(p);
  };
  input.addEventListener('input', () => {
    const q = input.value.trim();
    items = q.length >= 2 ? search(q).slice(0, 8) : [];
    sel = items.length ? 0 : -1;
    draw();
  });
  input.addEventListener('keydown', (e) => {
    if (list.hidden) return;
    if (e.key === 'ArrowDown') { sel = Math.min(items.length - 1, sel + 1); draw(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
    else if (e.key === 'Enter') { pick(sel); e.preventDefault(); }
    else if (e.key === 'Escape') { items = []; draw(); }
  });
  list.addEventListener('mousedown', (e) => {
    const li = e.target.closest('li');
    if (li) { e.preventDefault(); pick(Number(li.dataset.i)); }
  });
  input.addEventListener('blur', () => setTimeout(() => { items = []; draw(); }, 150));
}
