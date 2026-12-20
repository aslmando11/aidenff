// Automatic tiers: optimal 1-D k-means (dynamic programming), so players with
// similar values land together and tier breaks fall at the natural gaps.

/** values sorted high to low. Returns the indexes where a new tier starts (excluding 0). */
export function ckmeansBreaks(values, k) {
  const n = values.length;
  if (n < 2 || k < 2) return [];
  k = Math.min(k, n);
  const x = values.slice().reverse(); // ascending
  const s1 = [0], s2 = [0];
  for (let i = 0; i < n; i++) { s1.push(s1[i] + x[i]); s2.push(s2[i] + x[i] * x[i]); }
  const cost = (i, j) => { // inclusive i..j
    const cnt = j - i + 1;
    const sum = s1[j + 1] - s1[i];
    return (s2[j + 1] - s2[i]) - (sum * sum) / cnt;
  };
  const D = Array.from({ length: k }, () => new Float64Array(n));
  const B = Array.from({ length: k }, () => new Int32Array(n));
  for (let j = 0; j < n; j++) D[0][j] = cost(0, j);
  for (let m = 1; m < k; m++) {
    for (let j = m; j < n; j++) {
      let best = Infinity, arg = m;
      for (let i = m; i <= j; i++) {
        const c = D[m - 1][i - 1] + cost(i, j);
        if (c < best) { best = c; arg = i; }
      }
      D[m][j] = best; B[m][j] = arg;
    }
  }
  const startsAsc = [];
  let j = n - 1;
  for (let m = k - 1; m >= 1; m--) { const i = B[m][j]; startsAsc.push(i); j = i - 1; }
  // Convert ascending cluster starts to descending-list tier starts.
  return startsAsc.map((i) => n - i).filter((i) => i > 0 && i < n).sort((a, b) => a - b);
}

/** Picks a sensible tier count for n players (about one tier per 7 players, 2-14). */
export function autoTierBreaks(values) {
  const n = values.length;
  if (n < 4) return [];
  const k = Math.max(2, Math.min(14, Math.round(n / 7)));
  return ckmeansBreaks(values, k);
}
