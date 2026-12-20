// Lineup Optimizer: fills the best legal lineup for a roster using the
// Hungarian algorithm (an exact assignment, not a greedy guess).
import { slotEligible, slotStatus, isStarting } from './league.js';

const NEG = -1e9;

/** Max-weight assignment of rows (slots) to columns (players). Returns col index per row or -1. */
export function assign(weights) {
  const n = weights.length;
  if (!n) return [];
  const m = Math.max(n, weights[0].length);
  // Convert to a square cost matrix for the classic O(n^3) algorithm (minimise cost).
  const size = Math.max(n, m);
  const cost = Array.from({ length: size }, (_, i) => Array.from({ length: size }, (_, j) => {
    const w = i < n && j < weights[0].length ? weights[i][j] : 0;
    return -w;
  }));
  const u = new Array(size + 1).fill(0), v = new Array(size + 1).fill(0);
  const p = new Array(size + 1).fill(0), way = new Array(size + 1).fill(0);
  for (let i = 1; i <= size; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array(size + 1).fill(Infinity);
    const used = new Array(size + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity, j1 = 0;
      for (let j = 1; j <= size; j++) {
        if (used[j]) continue;
        const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
        if (minv[j] < delta) { delta = minv[j]; j1 = j; }
      }
      for (let j = 0; j <= size; j++) {
        if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }
  const result = new Array(n).fill(-1);
  for (let j = 1; j <= size; j++) {
    const i = p[j] - 1;
    if (i >= 0 && i < n && j - 1 < weights[0].length && weights[i][j - 1] > NEG / 2) result[i] = j - 1;
  }
  return result;
}

/**
 * players: [{ key, name, positions, proj, ... }]
 * starters: [{ code, label }]
 * Returns { lineup: [{slot, player|null}], total, bench: [players] }.
 */
export function optimizeLineup(players, starters) {
  const pool = players.filter((p) => !p.locked);
  const weights = starters.map((s) => pool.map((p) => (slotEligible(s.code, p.positions) ? Math.max(0, p.proj) + 0.001 : NEG)));
  const picks = pool.length ? assign(weights) : starters.map(() => -1);
  const used = new Set();
  const lineup = starters.map((s, i) => {
    const pl = picks[i] >= 0 ? pool[picks[i]] : null;
    if (pl) used.add(pl.key);
    return { slot: s, player: pl };
  });
  const total = lineup.reduce((a, x) => a + (x.player ? x.player.proj : 0), 0);
  const bench = players.filter((p) => !used.has(p.key));
  return { lineup, total, bench };
}

/**
 * Compare the roster's current starters with the optimal lineup and list the
 * swaps to make. Each swap: { inPlayer, outPlayer, gain }.
 */
export function lineupSwaps(players, starters) {
  const best = optimizeLineup(players.filter((p) => slotStatus(p.slot) !== 'IR'), starters);
  const bestKeys = new Set(best.lineup.filter((x) => x.player).map((x) => x.player.key));
  const current = players.filter((p) => isStarting(p));
  const currentKeys = new Set(current.map((p) => p.key));
  const incoming = best.lineup.map((x) => x.player).filter((p) => p && !currentKeys.has(p.key)).sort((a, b) => b.proj - a.proj);
  const outgoing = current.filter((p) => !bestKeys.has(p.key)).sort((a, b) => a.proj - b.proj);
  const swaps = [];
  const remaining = outgoing.slice();
  for (const inP of incoming) {
    if (!remaining.length) {
      // More good players than filled starting slots: an empty slot to fill.
      swaps.push({ inPlayer: inP, outPlayer: null, gain: inP.proj });
      continue;
    }
    // Prefer replacing someone whose slot the incoming player can legally fill.
    let idx = remaining.findIndex((o) => slotEligible(slotStatus(o.slot) === 'START' ? (o.positions || [])[0] : slotStatus(o.slot), inP.positions));
    if (idx < 0) idx = 0;
    const outP = remaining.splice(idx, 1)[0];
    swaps.push({ inPlayer: inP, outPlayer: outP, gain: inP.proj - outP.proj });
  }
  const currentTotal = current.reduce((a, p) => a + p.proj, 0);
  return { best, swaps, currentTotal, gain: best.total - currentTotal };
}
