// Projections under any scoring system. The pipeline writes projected stat
// lines; points are computed here so custom league scoring is respected.
import { points, defaultValues } from './scoring.js';

const PPR = defaultValues('PPR');

export function weekProj(db, id, sc) {
  const pr = db.proj[id];
  if (!pr) return { proj: 0, floor: 0, ceil: 0, base: 0 };
  const proj = points(pr.g, sc.values);
  const base = points(pr.b, sc.values);
  const basePPR = points(pr.b, PPR);
  const scale = basePPR > 0 ? base / basePPR : 1;
  const mult = base > 0 ? proj / base : 0;
  const sd = (pr.sd ?? base * 0.45) * scale * mult;
  return { proj, floor: Math.max(0, proj - 0.85 * sd), ceil: proj + 1.15 * sd, base };
}

export function rosProj(db, id, sc, lastWeek = 17) {
  const pr = db.proj[id];
  if (!pr) return { total: 0, games: 0, perGame: 0, sos: null };
  const base = points(pr.b, sc.values);
  let mult = 0, games = 0, oppSum = 0, oppN = 0;
  db.projWeeks.forEach((w, i) => {
    if (w > lastWeek) return;
    const r = pr.r?.[i] ?? 0;
    mult += r;
    if (r > 0) games += 1;
    const o = pr.o?.[i];
    if (o) { oppSum += o; oppN += 1; }
  });
  return { total: base * mult, games, perGame: base, sos: oppN ? oppSum / oppN : null };
}

// Age curve used for the dynasty view (simple, transparent multipliers).
export function ageFactor(pos, age) {
  if (!age) return 0.9;
  const a = Number(age);
  const curve = {
    RB: [[23, 1.3], [24, 1.25], [25, 1.12], [26, 1.0], [27, 0.85], [28, 0.7], [99, 0.55]],
    WR: [[23, 1.35], [24, 1.3], [25, 1.22], [26, 1.15], [27, 1.05], [28, 0.95], [29, 0.82], [30, 0.7], [99, 0.55]],
    TE: [[24, 1.3], [25, 1.25], [26, 1.18], [27, 1.1], [28, 1.0], [29, 0.9], [30, 0.78], [99, 0.6]],
    QB: [[25, 1.3], [27, 1.22], [30, 1.15], [33, 1.0], [35, 0.8], [99, 0.6]],
  }[pos];
  if (!curve) return 0.6;
  for (const [max, f] of curve) if (a <= max) return f;
  return 0.55;
}

const cache = new Map();

/** Values for every player under one scoring setup (cached). */
export function allValues(db, sc, lastWeek = 17) {
  const key = `${db.meta.version}|${lastWeek}|${JSON.stringify(sc.values)}`;
  if (cache.has(key)) return cache.get(key);
  const m = new Map();
  for (const p of db.players) {
    const w = weekProj(db, p.id, sc);
    const r = rosProj(db, p.id, sc, lastWeek);
    m.set(p.id, {
      week: w.proj, floor: w.floor, ceil: w.ceil,
      ros: r.total, games: r.games, perGame: r.perGame, sos: r.sos,
      dynasty: r.perGame * ageFactor(p.pos, p.age) * 17,
    });
  }
  if (cache.size > 12) cache.clear();
  cache.set(key, m);
  return m;
}

export function sosText(sos) {
  if (!sos) return '—';
  if (sos >= 1.05) return 'Easy';
  if (sos <= 0.95) return 'Hard';
  return 'Average';
}
