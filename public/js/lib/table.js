// Sortable table with optional percentile shading and "show more" paging.
import { esc } from './ui.js';

/**
 * columns: [{ key, label, get?(row), fmt?(value,row) -> html, num?, shade?: 'high'|'low',
 *             title?, sortable? (default true), cls? }]
 * opts: { rows, sortKey, sortDir, rowKey(row), onRow(row, event), pageSize, empty, caption,
 *         rowClass(row, index) }
 */
export function renderTable(container, columns, opts) {
  const state = {
    sortKey: opts.sortKey ?? null,
    sortDir: opts.sortDir ?? 'desc',
    limit: opts.pageSize ?? 100,
  };
  const getVal = (col, row) => (col.get ? col.get(row) : row[col.key]);

  // Percentiles for shaded columns are computed on all rows once.
  const shadeMaps = new Map();
  for (const col of columns) {
    if (!col.shade) continue;
    const vals = opts.rows.map((r) => getVal(col, r)).filter((v) => typeof v === 'number' && !Number.isNaN(v)).sort((a, b) => a - b);
    shadeMaps.set(col.key, vals);
  }
  const percentile = (sorted, v) => {
    if (!sorted.length || typeof v !== 'number' || Number.isNaN(v)) return null;
    let lo = 0, hi = sorted.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < v) lo = mid + 1; else hi = mid; }
    return sorted.length === 1 ? 1 : lo / (sorted.length - 1);
  };

  function sortedRows() {
    const rows = opts.rows.slice();
    if (state.sortKey) {
      const col = columns.find((c) => c.key === state.sortKey);
      if (col) {
        const dir = state.sortDir === 'asc' ? 1 : -1;
        rows.sort((a, b) => {
          const va = getVal(col, a), vb = getVal(col, b);
          const na = va === null || va === undefined || va === '' || Number.isNaN(va);
          const nb = vb === null || vb === undefined || vb === '' || Number.isNaN(vb);
          if (na && nb) return 0;
          if (na) return 1;
          if (nb) return -1;
          if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
          return String(va).localeCompare(String(vb)) * dir;
        });
      }
    }
    return rows;
  }

  function draw() {
    const rows = sortedRows();
    const shown = rows.slice(0, state.limit);
    const head = columns.map((c) => {
      const sortable = c.sortable !== false;
      const aria = state.sortKey === c.key ? (state.sortDir === 'asc' ? 'ascending' : 'descending') : 'none';
      const label = sortable ? `<button type="button" data-sort="${esc(c.key)}">${esc(c.label)}</button>` : esc(c.label);
      return `<th scope="col" class="${c.num ? 'num' : ''}" ${sortable ? `aria-sort="${aria}"` : ''} ${c.title ? `title="${esc(c.title)}"` : ''}>${label}</th>`;
    }).join('');
    const body = shown.map((row, i) => {
      const cls = [opts.onRow ? 'clickable' : '', opts.rowClass ? opts.rowClass(row, i) : ''].join(' ').trim();
      const key = opts.rowKey ? opts.rowKey(row) : i;
      const tds = columns.map((c) => {
        const v = getVal(c, row);
        const html = c.fmt ? c.fmt(v, row) : esc(v ?? '—');
        let cl = [c.num ? 'num' : '', c.cls || ''];
        let style = '';
        if (c.shade) {
          const p = percentile(shadeMaps.get(c.key), v);
          if (p !== null) {
            const strength = c.shade === 'low' ? 1 - p : p;
            cl.push('shade');
            style = ` style="--pct:${strength.toFixed(2)}"`;
          }
        }
        return `<td class="${cl.join(' ').trim()}"${style}>${html}</td>`;
      }).join('');
      return `<tr data-key="${esc(key)}" class="${cls}">${tds}</tr>`;
    }).join('');
    const more = rows.length > state.limit
      ? `<div class="table-more"><button type="button" class="btn btn-sm" data-more>Show more (${rows.length - state.limit} left)</button></div>` : '';
    container.innerHTML = rows.length
      ? `<div class="table-wrap"><table>${opts.caption ? `<caption class="visually-hidden">${esc(opts.caption)}</caption>` : ''}<thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>${more}`
      : `<div class="table-empty">${esc(opts.empty || 'Nothing to show.')}</div>`;
    container._rows = shown;
  }

  container.onclick = (e) => {
    const sortBtn = e.target.closest('[data-sort]');
    if (sortBtn) {
      const k = sortBtn.dataset.sort;
      if (state.sortKey === k) state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
      else {
        state.sortKey = k;
        const col = columns.find((c) => c.key === k);
        state.sortDir = col && col.num ? (col.shade === 'low' ? 'asc' : 'desc') : 'asc';
      }
      draw();
      return;
    }
    if (e.target.closest('[data-more]')) { state.limit += opts.pageSize ?? 100; draw(); return; }
    if (opts.onRow && !e.target.closest('a,button,input,select')) {
      const tr = e.target.closest('tbody tr');
      if (tr) {
        const idx = Array.from(tr.parentElement.children).indexOf(tr);
        const row = container._rows[idx];
        if (row) opts.onRow(row, e);
      }
    }
  };
  draw();
  return { redraw: draw, state };
}
