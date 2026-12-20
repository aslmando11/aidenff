// Rankings: several sources, positions, formats, weekly/ROS/dynasty, tiers
// (auto + manual), drag to reorder, unlimited saved lists, CSV and copy.
import { loadCore } from '../lib/data.js';
import { store } from '../lib/store.js';
import { MSG } from '../lib/messages.js';
import { esc, fmt, toast, download, copyText, toCSV, posBadge, injuryBadge, playerLink, emptyState, skeleton, $, debounce } from '../lib/ui.js';
import { listLeagues, leaguePickerHTML, toolContext, defaultLeague, ownerMap, teamName, myTeamId } from '../lib/league.js';
import { SOURCES, POSITIONS, buildBoard, yahooRankMap, yahooRankLeague, adpMap, sourceLabel as labelFor } from '../lib/boards.js';
import { autoTierBreaks } from '../lib/tiers.js';
import { normName } from '../lib/data.js';

const ui = {
  source: 'proj', position: 'ALL', mode: 'ros', format: null, leagueKey: undefined,
  listId: null, autoTiers: true, manualBreaks: new Set(), removedBreaks: new Set(), working: null, workingFrom: null,
  search: '', limit: 150,
};

const MODES = [{ id: 'week', label: 'This week' }, { id: 'ros', label: 'Rest of season' }, { id: 'dynasty', label: 'Dynasty' }];

export async function render(root) {
  root.innerHTML = skeleton(3);
  const db = await loadCore();
  if (!ui.format) ui.format = store.get().settings.scoring || 'PPR';
  const draw = () => drawPage(root, db);
  draw();
}

function currentLeague() {
  if (ui.leagueKey === undefined) return defaultLeague();
  return ui.leagueKey ? store.getLeague(ui.leagueKey) : null;
}

function drawPage(root, db) {
  const league = currentLeague();
  const ctx = toolContext(league, ui.format);
  const lists = Object.values(store.get().rankLists).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  if (ui.source === 'custom' && !ui.listId) ui.listId = store.get().activeRankList || lists[0]?.id || null;
  const board = buildBoard(db, ctx, { source: ui.source, mode: ui.mode, league, listId: ui.listId });

  // Working order (after drags) replaces the source order until saved or reset.
  let fullRows = board.rows;
  if (ui.working && ui.workingFrom === sourceKey()) {
    const byId = new Map(fullRows.map((r) => [r.p.id, r]));
    const vals = new Map(buildBoard(db, ctx, { source: 'proj', mode: ui.mode }).rows.map((r) => [r.p.id, r.value]));
    fullRows = ui.working.map((id) => byId.get(id) || (db.player(id) ? { p: db.player(id), value: vals.get(id) || 0 } : null)).filter(Boolean);
  }
  if (board.list && ui.workingFrom !== sourceKey()) {
    ui.manualBreaks = new Set(board.list.breaks || []);
    ui.autoTiers = board.list.auto !== false;
  }
  const filtered = fullRows.filter((r) => matchPos(r.p.pos) && matchSearch(r.p));

  // Comparison columns.
  const yLeague = yahooRankLeague(league);
  const yView = ui.mode === 'week' ? 'week_projected' : 'ros_projected';
  const yMap = yahooRankMap(yLeague, yView);
  const aMap = adpMap(db, ctx.scoring.format);
  const owners = league ? ownerMap(league) : null;
  const mine = league ? myTeamId(league) : null;

  // Ranks within this view.
  const posCount = {};
  const rows = filtered.map((r, i) => {
    posCount[r.p.pos] = (posCount[r.p.pos] || 0) + 1;
    return { ...r, rank: i + 1, posRank: posCount[r.p.pos] };
  });
  const overallIndex = new Map(fullRows.map((r, i) => [r.p.id, i + 1]));

  // Tiers on the visible order.
  const shown = rows.slice(0, ui.limit);
  const breaks = new Set();
  if (ui.autoTiers && !ui.search) {
    // After a reorder, tiers follow the slot values (k-th slot = k-th best value).
    const vals = shown.map((r) => r.value).sort((a, b) => b - a);
    for (const i of autoTierBreaks(vals)) breaks.add(shown[i].p.id);
  }
  for (const id of ui.removedBreaks) breaks.delete(id);
  for (const id of ui.manualBreaks) breaks.add(id);
  let tier = 1;
  for (let i = 0; i < shown.length; i++) {
    if (i > 0 && breaks.has(shown[i].p.id)) tier += 1;
    shown[i].tier = tier;
    shown[i].tierStart = i > 0 && breaks.has(shown[i].p.id);
  }

  const leagues = listLeagues();
  const dirty = ui.working && ui.workingFrom === sourceKey();
  const sourceLabel = labelFor(ui.source, league);
  root.innerHTML = `<div class="page stack">
    <div class="page-head"><div><h1>Rankings</h1><p>${esc(sourceLabel)} · ${esc(ctx.formatName)}${league ? '' : ''}</p></div></div>
    ${leagues.length ? '' : `<div class="msg warn"><p>${esc(MSG.noLeagueForTool(ctx.formatName))}</p></div>`}
    <div class="card">
      <div class="table-tools">
        <div class="field"><label for="rank-source">Source</label><select id="rank-source">${SOURCES.map((s) => `<option value="${s.id}" ${s.id === ui.source ? 'selected' : ''}>${esc(labelFor(s.id, league))}</option>`).join('')}</select></div>
        ${ui.source === 'custom' && lists.length ? `<div class="field"><label for="rank-list">Saved list</label><select id="rank-list">${lists.map((l) => `<option value="${esc(l.id)}" ${l.id === ui.listId ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></div>` : ''}
        <div class="field"><label for="rank-position">Position</label><select id="rank-position">${['ALL', ...POSITIONS, 'FLEX'].map((p) => `<option value="${p}" ${p === ui.position ? 'selected' : ''}>${p === 'ALL' ? 'All positions' : p === 'FLEX' ? 'Flex (RB/WR/TE)' : p}</option>`).join('')}</select></div>
        <div class="field"><label for="rank-mode">View</label><select id="rank-mode">${MODES.map((m) => `<option value="${m.id}" ${m.id === ui.mode ? 'selected' : ''}>${m.label}</option>`).join('')}</select></div>
        ${leaguePickerHTML('rank-league', league ? league.key : '', { label: 'League scoring' })}
        <div class="field"><label for="rank-format">Format</label><select id="rank-format" ${league ? 'disabled' : ''}>${[['PPR', 'PPR'], ['HALF', 'Half PPR'], ['STD', 'Standard']].map(([v, l]) => `<option value="${v}" ${(league ? ctx.scoring.format : ui.format) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="field"><label for="rank-search">Find player</label><input id="rank-search" type="search" placeholder="Name or team" value="${esc(ui.search)}"></div>
      </div>
      <div class="row">
        <label class="choice"><input type="checkbox" id="tiers-auto" ${ui.autoTiers ? 'checked' : ''}> Auto tiers</label>
        <span class="spacer"></span>
        <button type="button" class="btn btn-sm" id="rank-copy-btn">Copy list</button>
        <button type="button" class="btn btn-sm" id="rank-csv-btn">Export CSV</button>
      </div>
      <div class="row save-row">
        <div class="field grow"><label for="rank-list-name">List name</label><input id="rank-list-name" type="text" placeholder="My week ${db.week} ranks" value="${esc(board.list && ui.source === 'custom' ? board.list.name : '')}"></div>
        ${ui.source === 'custom' && board.list ? '<button type="button" class="btn btn-primary" id="rank-save-btn">Save</button>' : ''}
        <button type="button" class="btn ${ui.source === 'custom' && board.list ? '' : 'btn-primary'}" id="rank-saveas-btn">Save as new list</button>
        ${dirty ? '<button type="button" class="btn btn-ghost" id="rank-reset-btn">Undo my changes</button>' : ''}
        ${ui.source === 'custom' && board.list ? '<button type="button" class="btn btn-danger" id="rank-delete-btn">Delete list</button>' : ''}
      </div>
      <p class="muted small">Drag the ⠿ handle (or focus it and press the up and down arrow keys) to reorder. Use “Tier” to add or remove a tier break above a player. ${dirty ? '<strong>You have unsaved changes.</strong>' : ''}</p>
      ${board.note ? `<p class="muted small">${esc(board.note)}</p>` : ''}
      <div id="rank-table"></div>
    </div>
  </div>`;

  const tableEl = $('#rank-table', root);
  if (!board.available) {
    tableEl.innerHTML = emptyState(board.message);
  } else if (!rows.length) {
    tableEl.innerHTML = emptyState(ui.search ? MSG.noResults(ui.search) : 'No players to show.');
  } else {
    const showYahoo = yMap.size > 0;
    const showAdp = aMap.size > 0;
    const head = `<tr><th scope="col"><span class="visually-hidden">Move</span></th><th scope="col" class="num">Rank</th><th scope="col">Tier</th><th scope="col">Player</th><th scope="col">Pos</th><th scope="col">Team</th><th scope="col">Opp</th>
      <th scope="col" class="num">${ui.mode === 'week' ? 'Proj' : ui.mode === 'dynasty' ? 'Dynasty value' : 'ROS pts'}</th>
      ${showYahoo ? '<th scope="col" class="num" title="Yahoo position rank, from your own import. Private to you.">Yahoo <span class="badge private">Private</span></th><th scope="col" class="num" title="Positive means you rank him higher than Yahoo">vs Yahoo</th>' : ''}
      ${showAdp ? '<th scope="col" class="num">ADP</th><th scope="col" class="num" title="Positive means you rank him earlier than ADP">vs ADP</th>' : ''}
      ${owners ? '<th scope="col">Owner</th>' : ''}<th scope="col"><span class="visually-hidden">Tier break</span></th></tr>`;
    const body = shown.map((r) => {
      const g = r.p.team ? db.game(r.p.team, db.week) : null;
      const opp = g ? `${g.isHome ? 'vs' : '@'} ${g.opp}` : (r.p.bye === db.week ? 'BYE' : '—');
      const y = yMap.get(r.p.id);
      const yGap = y ? y.rank - r.posRank : null;
      const a = aMap.get(r.p.id);
      const myOverall = overallIndex.get(r.p.id);
      const aGap = a ? a.rank - myOverall : null;
      const owner = owners ? owners.get(r.p.id) : null;
      return `<tr data-id="${esc(r.p.id)}" class="${r.tierStart ? 'tier-break' : ''}">
        <td><button type="button" class="drag-handle" aria-label="Move ${esc(r.p.name)}. Use arrow keys." data-id="${esc(r.p.id)}">⠿</button></td>
        <td class="num">${r.rank}</td>
        <td><span class="tier-chip">T${r.tier}</span></td>
        <td><div class="player-cell">${playerLink(r.p)} ${injuryBadge(r.p.injury)}</div></td>
        <td>${posBadge(r.p.pos)} <small>${r.p.pos}${r.posRank}</small></td>
        <td>${esc(r.p.team || 'FA')}</td>
        <td>${esc(opp)}</td>
        <td class="num">${fmt(r.value, ui.mode === 'week' ? 1 : 0)}</td>
        ${showYahoo ? `<td class="num">${y ? `${esc(y.position || r.p.pos)}${y.rank}` : '—'}</td><td class="num">${gapHTML(yGap)}</td>` : ''}
        ${showAdp ? `<td class="num">${a ? fmt(a.adp, 1) : '—'}</td><td class="num">${gapHTML(aGap)}</td>` : ''}
        ${owners ? `<td>${owner ? (owner === mine ? '<strong>You</strong>' : esc(teamName(league, owner))) : '<span class="badge good">FA</span>'}</td>` : ''}
        <td><button type="button" class="btn btn-sm btn-ghost tier-btn" data-id="${esc(r.p.id)}" aria-pressed="${r.tierStart}" title="Tier break above this player">Tier</button></td>
      </tr>`;
    }).join('');
    tableEl.innerHTML = `<div class="table-wrap"><table id="rankings-table"><caption class="visually-hidden">${esc(sourceLabel)} rankings</caption><thead>${head}</thead><tbody>${body}</tbody></table></div>
      ${rows.length > ui.limit ? `<div class="table-more"><button type="button" class="btn" id="rank-more">Show more (${rows.length - ui.limit} left)</button></div>` : ''}`;
    attachDrag(tableEl, (fromId, beforeId) => {
      const order = fullRows.map((r) => r.p.id);
      const from = order.indexOf(fromId);
      if (from < 0) return;
      order.splice(from, 1);
      let to = beforeId ? order.indexOf(beforeId) : order.length;
      if (to < 0) to = order.length;
      order.splice(to, 0, fromId);
      ui.working = order;
      ui.workingFrom = sourceKey();
      drawPage(root, db);
      root.querySelector(`.drag-handle[data-id="${CSS.escape(fromId)}"]`)?.focus();
    }, rows.map((r) => r.p.id));
  }

  // Events --------------------------------------------------------------
  const on = (id, ev, fn) => root.querySelector(`#${id}`)?.addEventListener(ev, fn);
  on('rank-source', 'change', (e) => { ui.source = e.target.value; resetWorking(); drawPage(root, db); });
  on('rank-list', 'change', (e) => { ui.listId = e.target.value; store.update((s) => { s.activeRankList = ui.listId; }, { kind: 'local' }); resetWorking(); drawPage(root, db); });
  on('rank-position', 'change', (e) => { ui.position = e.target.value; ui.limit = 150; drawPage(root, db); });
  on('rank-mode', 'change', (e) => { ui.mode = e.target.value; if (ui.source !== 'custom') resetWorking(); drawPage(root, db); });
  on('rank-league', 'change', (e) => { ui.leagueKey = e.target.value || null; if (e.target.value) store.setActiveLeague(e.target.value); drawPage(root, db); });
  on('rank-format', 'change', (e) => { ui.format = e.target.value; drawPage(root, db); });
  on('rank-search', 'input', debounce((e) => { ui.search = e.target.value; drawPage(root, db); const el = $('#rank-search', root); el.focus(); el.setSelectionRange(el.value.length, el.value.length); }, 250));
  on('tiers-auto', 'change', (e) => { ui.autoTiers = e.target.checked; ui.removedBreaks.clear(); drawPage(root, db); });
  on('rank-more', 'click', () => { ui.limit += 150; drawPage(root, db); });
  on('rank-reset-btn', 'click', () => { resetWorking(); drawPage(root, db); });
  root.querySelectorAll('.tier-btn').forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.id;
    const isBreak = b.getAttribute('aria-pressed') === 'true';
    if (isBreak) { ui.manualBreaks.delete(id); ui.removedBreaks.add(id); } else { ui.removedBreaks.delete(id); ui.manualBreaks.add(id); }
    if (!ui.working || ui.workingFrom !== sourceKey()) { ui.working = fullRows.map((r) => r.p.id); ui.workingFrom = sourceKey(); }
    drawPage(root, db);
  }));
  const saveList = (asNew) => {
    const nameInput = $('#rank-list-name', root);
    const name = nameInput.value.trim() || `${sourceLabel} – week ${db.week}`;
    const ids = fullRows.map((r) => r.p.id);
    const id = asNew || !board.list ? `list-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` : board.list.id;
    store.saveRankList({
      id, name, ids, breaks: shown.filter((r) => r.tierStart).map((r) => r.p.id), auto: false,
      format: ctx.scoring.format, mode: ui.mode, basedOn: ui.source, updatedAt: Date.now(),
    });
    toast(MSG.rankingsSaved);
    ui.source = 'custom';
    ui.listId = id;
    resetWorking();
    drawPage(root, db);
  };
  on('rank-save-btn', 'click', () => saveList(false));
  on('rank-saveas-btn', 'click', () => saveList(true));
  on('rank-delete-btn', 'click', () => {
    if (!board.list || !confirm(`Delete “${board.list.name}”?`)) return;
    store.removeRankList(board.list.id);
    ui.listId = null;
    resetWorking();
    drawPage(root, db);
  });
  const exportRows = () => rows.map((r) => [r.rank, r.tier ?? '', r.p.name, r.p.pos, r.p.team || 'FA', fmt(r.value, 1), yMap.get(r.p.id)?.rank ?? '', aMap.get(r.p.id)?.adp ? fmt(aMap.get(r.p.id).adp, 1) : '']);
  on('rank-csv-btn', 'click', () => {
    const data = exportRows();
    const header = ['Rank', 'Tier', 'Player', 'Pos', 'Team', ui.mode === 'week' ? 'Proj' : 'Value', yMap.size ? 'Yahoo pos rank' : '', aMap.size ? 'ADP' : ''];
    const keep = header.map((h, i) => (h ? i : -1)).filter((i) => i >= 0);
    const csv = toCSV([keep.map((i) => header[i]), ...data.map((r) => keep.map((i) => r[i]))]);
    download(`aidenff-rankings-${ui.position.toLowerCase()}-${ui.mode}.csv`, csv, 'text/csv');
    toast(MSG.exportDone(data.length));
  });
  on('rank-copy-btn', 'click', async () => {
    const text = rows.slice(0, ui.limit).map((r) => `${r.rank}. ${r.p.name} (${r.p.pos}, ${r.p.team || 'FA'}) – Tier ${r.tier ?? ''}`).join('\n');
    const ok = await copyText(text);
    toast(ok ? `Copied ${Math.min(rows.length, ui.limit)} players.` : MSG.generalError, ok ? 'good' : 'bad');
  });
}

function sourceKey() { return `${ui.source}|${ui.listId || ''}|${ui.mode}`; }
function resetWorking() { ui.working = null; ui.workingFrom = null; ui.manualBreaks = new Set(); ui.removedBreaks = new Set(); }
function matchPos(pos) {
  if (ui.position === 'ALL') return true;
  if (ui.position === 'FLEX') return ['RB', 'WR', 'TE'].includes(pos);
  return pos === ui.position;
}
function matchSearch(p) {
  if (!ui.search) return true;
  const q = normName(ui.search);
  return p.norm.includes(q) || (p.team || '').toLowerCase() === ui.search.trim().toLowerCase();
}
function gapHTML(g) {
  if (g === null || g === undefined) return '—';
  if (g === 0) return '0';
  return g > 0 ? `<span class="gap-up">+${g}</span>` : `<span class="gap-down">${g}</span>`;
}

/** Pointer + keyboard reordering. onMove(fromId, beforeId|null). */
function attachDrag(container, onMove, visibleIds) {
  const tbody = container.querySelector('tbody');
  if (!tbody) return;
  let dragId = null, overRow = null;
  const clear = () => tbody.querySelectorAll('.drop-target,.dragging').forEach((r) => r.classList.remove('drop-target', 'dragging'));
  tbody.addEventListener('pointerdown', (e) => {
    const h = e.target.closest('.drag-handle');
    if (!h) return;
    e.preventDefault();
    dragId = h.dataset.id;
    h.setPointerCapture(e.pointerId);
    h.closest('tr').classList.add('dragging');
  });
  tbody.addEventListener('pointermove', (e) => {
    if (!dragId) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const tr = el?.closest?.('tr[data-id]');
    tbody.querySelectorAll('.drop-target').forEach((r) => r.classList.remove('drop-target'));
    if (tr && tbody.contains(tr)) { tr.classList.add('drop-target'); overRow = tr; }
  });
  const finish = () => {
    if (!dragId) return;
    const from = dragId;
    dragId = null;
    const target = overRow?.dataset.id;
    overRow = null;
    clear();
    if (target && target !== from) {
      const vi = visibleIds.indexOf(from), ti = visibleIds.indexOf(target);
      // Dropping on a row below puts the player after it; above puts it before.
      const before = vi < ti ? visibleIds[ti + 1] ?? null : target;
      onMove(from, before);
    }
  };
  tbody.addEventListener('pointerup', finish);
  tbody.addEventListener('pointercancel', () => { dragId = null; overRow = null; clear(); });
  tbody.addEventListener('keydown', (e) => {
    const h = e.target.closest('.drag-handle');
    if (!h || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    const id = h.dataset.id;
    const i = visibleIds.indexOf(id);
    if (e.key === 'ArrowUp' && i > 0) onMove(id, visibleIds[i - 1]);
    if (e.key === 'ArrowDown' && i < visibleIds.length - 1) onMove(id, visibleIds[i + 2] ?? null);
  });
}
