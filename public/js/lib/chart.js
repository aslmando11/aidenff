// Weekly fantasy points column chart (SVG). One series, an average reference
// line, a hover tooltip per week, and the game log table as its table view.
import { esc, fmt } from './ui.js';

/**
 * weeks: [{ week, value|null, label (tooltip text) }]
 * avg: number|null
 */
export function weeklyChart(container, { weeks, avg, title }) {
  const W = 640, H = 210, padL = 34, padR = 64, padT = 14, padB = 26;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const maxVal = Math.max(10, ...weeks.map((w) => w.value || 0));
  const minVal = Math.min(0, ...weeks.map((w) => w.value || 0));
  const step = maxVal - minVal > 40 ? 20 : maxVal - minVal > 20 ? 10 : 5;
  const top = Math.ceil(maxVal / step) * step;
  const bottom = Math.floor(minVal / step) * step;
  const y = (v) => padT + plotH - ((v - bottom) / (top - bottom)) * plotH;
  const band = plotW / Math.max(1, weeks.length);
  const barW = Math.min(24, band - 2);
  const ticks = [];
  for (let t = bottom; t <= top; t += step) ticks.push(t);

  const grid = ticks.map((t) => `<line x1="${padL}" x2="${W - padR}" y1="${y(t)}" y2="${y(t)}"${t === 0 && bottom < 0 ? ' class="zero"' : ''}></line>`).join('');
  const yLabels = ticks.map((t) => `<text x="${padL - 6}" y="${y(t) + 4}" text-anchor="end">${t}</text>`).join('');
  const xLabels = weeks.map((w, i) => (weeks.length > 12 && i % 2 === 1 ? '' : `<text x="${padL + band * i + band / 2}" y="${H - 8}" text-anchor="middle">${w.week}</text>`)).join('');
  const bars = weeks.map((w, i) => {
    if (w.value === null || w.value === undefined) return '';
    const x = padL + band * i + (band - barW) / 2;
    const base = y(0);
    if (w.value < 0) {
      // Negative week: the bar hangs below the zero line, rounded at its data end.
      const yy = y(w.value);
      const h = yy - base;
      const r = Math.min(4, h, barW / 2);
      if (h <= 0.5) return `<rect class="bar" x="${x}" y="${base}" width="${barW}" height="1"></rect>`;
      return `<path class="bar" d="M${x},${base} V${yy - r} Q${x},${yy} ${x + r},${yy} H${x + barW - r} Q${x + barW},${yy} ${x + barW},${yy - r} V${base} Z"></path>`;
    }
    const yy = y(w.value);
    const h = base - yy;
    const r = Math.min(4, h, barW / 2);
    if (h <= 0.5) return `<rect class="bar" x="${x}" y="${base - 1}" width="${barW}" height="1"></rect>`;
    return `<path class="bar" d="M${x},${base} V${yy + r} Q${x},${yy} ${x + r},${yy} H${x + barW - r} Q${x + barW},${yy} ${x + barW},${yy + r} V${base} Z"></path>`;
  }).join('');
  const hits = weeks.map((w, i) => `<rect class="hit" data-i="${i}" x="${padL + band * i}" y="${padT}" width="${band}" height="${plotH}" fill="transparent"></rect>`).join('');
  const avgLine = avg ? `<line class="ref-line" x1="${padL}" x2="${W - padR}" y1="${y(avg)}" y2="${y(avg)}"></line>
    <text class="ref-label" x="${W - padR + 4}" y="${y(avg) + 4}">Avg ${fmt(avg, 1)}</text>` : '';

  container.innerHTML = `<div class="chart-wrap" style="position:relative">
    <svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}">
      <g class="grid">${grid}</g>
      <g class="axis">${yLabels}${xLabels}</g>
      ${bars}${avgLine}${hits}
    </svg>
    <div class="chart-tip" role="status" hidden></div>
  </div>`;
  const tip = container.querySelector('.chart-tip');
  const svg = container.querySelector('svg');
  const show = (i, evt) => {
    const w = weeks[i];
    if (!w) return;
    tip.hidden = false;
    tip.innerHTML = w.label;
    const rect = svg.getBoundingClientRect();
    const scale = rect.width / W;
    const x = (padL + band * i + band / 2) * scale;
    tip.style.left = `${Math.min(Math.max(0, x - 90), rect.width - 180)}px`;
    tip.style.top = `${Math.max(0, (Math.min(y(w.value || 0), y(0)) * scale) - 58)}px`;
  };
  svg.addEventListener('pointermove', (e) => {
    const hit = e.target.closest('.hit');
    if (hit) show(Number(hit.dataset.i), e); else tip.hidden = true;
  });
  svg.addEventListener('pointerleave', () => { tip.hidden = true; });
}
