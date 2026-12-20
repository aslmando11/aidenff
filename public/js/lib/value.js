// Value over replacement (VOR) using a league's real roster slots and size.
import { starterSlots } from './league.js';

const POSITIONS = ['QB', 'RB', 'WR', 'TE', 'K', 'DEF'];
const FLEX_ELIG = { FLEX: ['RB', 'WR', 'TE'], 'WR/RB': ['WR', 'RB'], 'WR/TE': ['WR', 'TE'], SUPERFLEX: ['QB', 'RB', 'WR', 'TE'] };

/**
 * pool: [{ id, pos, value }] (value = rest-of-season points, or season points)
 * Returns { level: {pos: replacement value}, starters: {pos: count} }.
 */
export function replacementLevels(pool, slots, numTeams) {
  const starters = starterSlots(slots);
  const byPos = {};
  for (const pos of POSITIONS) byPos[pos] = pool.filter((p) => p.pos === pos).sort((a, b) => b.value - a.value);
  const taken = Object.fromEntries(POSITIONS.map((p) => [p, 0]));
  for (const s of starters) if (taken[s.code] !== undefined) taken[s.code] += numTeams;
  // Fill flex slots league-wide with the best remaining eligible players.
  const flex = starters.filter((s) => FLEX_ELIG[s.code]);
  for (const s of flex) {
    for (let t = 0; t < numTeams; t++) {
      let bestPos = null, bestVal = -Infinity;
      for (const pos of FLEX_ELIG[s.code]) {
        const cand = byPos[pos][taken[pos]];
        if (cand && cand.value > bestVal) { bestVal = cand.value; bestPos = pos; }
      }
      if (bestPos) taken[bestPos] += 1;
    }
  }
  const level = {};
  for (const pos of POSITIONS) {
    const list = byPos[pos];
    const i = taken[pos];
    // Average of the next three players smooths out a single outlier.
    const next = list.slice(i, i + 3).map((p) => p.value);
    level[pos] = next.length ? next.reduce((a, b) => a + b, 0) / next.length : 0;
  }
  return { level, starters: taken };
}

export function vor(value, pos, levels) {
  return Math.max(0, value - (levels.level[pos] ?? 0));
}
