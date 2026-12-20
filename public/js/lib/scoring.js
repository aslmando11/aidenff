// Fantasy scoring: default PPR / half / standard tables, a forgiving parser for
// league stat values (Yahoo's wording, short stat keys or plain English), and point calculation.

export const FORMATS = {
  PPR: { code: 'PPR', label: 'PPR', rec: 1 },
  HALF: { code: 'HALF', label: 'Half PPR', rec: 0.5 },
  STD: { code: 'STD', label: 'Standard', rec: 0 },
};

// Internal stat keys used by the pipeline's weekly lines and projections.
export const STAT_LABELS = {
  pass_yds: 'Passing yards', pass_td: 'Passing TD', pass_int: 'Interceptions thrown', pass_2pt: 'Passing 2-pt',
  pass_fd: 'Passing first downs', rush_att: 'Carries', rush_yds: 'Rushing yards', rush_td: 'Rushing TD', rush_2pt: 'Rushing 2-pt',
  rush_fd: 'Rushing first downs', rec: 'Receptions', tgt: 'Targets', rec_yds: 'Receiving yards', rec_td: 'Receiving TD',
  rec_2pt: 'Receiving 2-pt', rec_fd: 'Receiving first downs', fum_lost: 'Fumbles lost', st_td: 'Return TD',
  fg_0_19: 'FG 0-19', fg_20_29: 'FG 20-29', fg_30_39: 'FG 30-39', fg_40_49: 'FG 40-49', fg_50p: 'FG 50+', fg_miss: 'FG missed',
  pat_made: 'PAT made', pat_miss: 'PAT missed', def_sack: 'Sacks', def_int: 'Interceptions', def_fr: 'Fumble recoveries',
  def_td: 'Defensive TD', def_safety: 'Safeties', def_block: 'Blocked kicks', def_ret_td: 'Return TD (DEF)',
  pa_0: 'Points allowed 0', pa_1_6: 'Points allowed 1-6', pa_7_13: 'Points allowed 7-13', pa_14_20: 'Points allowed 14-20',
  pa_21_27: 'Points allowed 21-27', pa_28_34: 'Points allowed 28-34', pa_35p: 'Points allowed 35+',
};

const BASE = {
  pass_yds: 0.04, pass_td: 4, pass_int: -1, pass_2pt: 2,
  rush_yds: 0.1, rush_td: 6, rush_2pt: 2,
  rec: 0, rec_yds: 0.1, rec_td: 6, rec_2pt: 2,
  fum_lost: -2, st_td: 6,
  fg_0_19: 3, fg_20_29: 3, fg_30_39: 3, fg_40_49: 4, fg_50p: 5, fg_miss: 0, pat_made: 1, pat_miss: 0,
  def_sack: 1, def_int: 2, def_fr: 2, def_td: 6, def_safety: 2, def_block: 2, def_ret_td: 6,
  pa_0: 10, pa_1_6: 7, pa_7_13: 4, pa_14_20: 1, pa_21_27: 0, pa_28_34: -1, pa_35p: -4,
};

export function normalizeFormat(value) {
  const s = String(value ?? '').toLowerCase().replace(/[^a-z0-9.]/g, '');
  if (!s) return null;
  if (s.includes('half') || s.includes('0.5') || s === '.5ppr' || s === 'hppr') return 'HALF';
  if (s.includes('non') || s.includes('std') || s.includes('standard') || s === 'noppr' || s === '0ppr') return 'STD';
  if (s.includes('ppr') || s.includes('full')) return 'PPR';
  return null;
}

export function defaultValues(format = 'PPR') {
  return { ...BASE, rec: (FORMATS[format] || FORMATS.PPR).rec };
}

export function formatLabel(format) {
  return (FORMATS[format] || FORMATS.PPR).label;
}

// Parse "0.04", 4, "-2", "25 yards per point", "1 point per 10 yards" …
function parseValue(raw, isYards) {
  if (typeof raw === 'number') {
    if (isYards && Math.abs(raw) >= 2) return 1 / raw; // "25" meaning 25 yards per point
    return raw;
  }
  if (raw && typeof raw === 'object') {
    const v = raw.value ?? raw.points ?? raw.pts ?? raw.val;
    return v === undefined ? null : parseValue(v, isYards);
  }
  const s = String(raw ?? '').toLowerCase().replace(/,/g, '').trim();
  if (!s) return null;
  const nums = (s.match(/-?\d+(\.\d+)?/g) || []).map(Number);
  if (!nums.length) return null;
  if (/yards?\s*(per|\/|=)\s*(1\s*)?(point|pt)/.test(s) || /^\d+(\.\d+)?\s*yds?\s*\/\s*pt/.test(s)) return 1 / nums[0];
  if (/points?\s*(per|\/|every)\s*\d*\s*yards?/.test(s) || /pts?\s*\/\s*\d+\s*yds?/.test(s)) {
    return nums.length >= 2 ? nums[0] / nums[1] : nums[0];
  }
  return parseValue(nums[0], isYards);
}

function mapKey(rawKey, value, context) {
  const k = String(rawKey).toLowerCase().replace(/[^a-z0-9+]+/g, '_').replace(/^_|_$/g, '');
  const ctx = String(context || '').toLowerCase();
  const isDef = /^(def|defense|defence|dst|d_st|team_def)/.test(k) || /def|dst/.test(ctx);
  const isKick = /^(k|kick|kicking|kicker)(_|$)/.test(k) || /kick/.test(ctx);
  const neg = typeof value === 'number' ? value < 0 : /^\s*-/.test(String(value));

  // Not tracked: individual defensive players (IDP), return yards, tackles, QB hits.
  if (/^idp_|_ret_yds?$|^(kr|pr)_yds?$|sack_yds?$|^(st_|def_st_)?tkl|qb_hit/.test(k)) return [];
  if (/^(kr|pr)_td$|^(kick|punt)_return_t(d|ouchdowns?)$/.test(k)) return ['st_td'];
  // Points for any made field goal, added to every distance.
  if (/^(fgm|fg_made|field_goals?_made)$/.test(k)) return ['fg_any'];

  // Points allowed tiers
  let m = k.match(/(?:points?|pts)_?allow(?:ed)?_?(\d+)(?:_(?:to_)?(\d+))?(\+|p|_plus|_or_more)?/);
  if (m) {
    const lo = Number(m[1]);
    const tier = lo === 0 ? 'pa_0' : lo <= 6 ? 'pa_1_6' : lo <= 13 ? 'pa_7_13' : lo <= 20 ? 'pa_14_20' : lo <= 27 ? 'pa_21_27' : lo <= 34 ? 'pa_28_34' : 'pa_35p';
    return [tier];
  }
  // Kicking
  if (/(field_goals?|fg)/.test(k) || (isKick && /(\d+)/.test(k))) {
    if (/miss/.test(k)) return ['fg_miss'];
    m = k.match(/(\d+)/);
    if (m) {
      const lo = Number(m[1]);
      return [lo < 20 ? 'fg_0_19' : lo < 30 ? 'fg_20_29' : lo < 40 ? 'fg_30_39' : lo < 50 ? 'fg_40_49' : 'fg_50p'];
    }
    if (/made|fgm/.test(k)) return ['fg_30_39'];
    return [];
  }
  if (/fgm_?(\d+)/.test(k)) {
    const lo = Number(k.match(/fgm_?(\d+)/)[1]);
    return [lo < 20 ? 'fg_0_19' : lo < 30 ? 'fg_20_29' : lo < 40 ? 'fg_30_39' : lo < 50 ? 'fg_40_49' : 'fg_50p'];
  }
  if (/fgmiss/.test(k)) return ['fg_miss'];
  if (/(point_after|pat|xp|extra_point)/.test(k)) return /miss/.test(k) ? ['pat_miss'] : ['pat_made'];

  // Two-point conversions
  if (/(2_?p(oin)?t|two_point|2pt|2_point)/.test(k)) {
    if (/pass/.test(k)) return ['pass_2pt'];
    if (/rush/.test(k)) return ['rush_2pt'];
    if (/rec/.test(k)) return ['rec_2pt'];
    if (isDef) return [];
    return ['pass_2pt', 'rush_2pt', 'rec_2pt'];
  }
  // Defense / special teams
  if (/sack/.test(k) && !/pass/.test(k) && !/suffer|taken|allowed/.test(k)) return ['def_sack'];
  if (/safet|^safe$/.test(k)) return ['def_safety'];
  if (/block|^blk/.test(k)) return ['def_block'];
  if (/fum(ble)?s?_?rec/.test(k)) return ['def_fr'];
  if (/return/.test(k) && /(td|touchdown)/.test(k)) {
    if (/fumble/.test(k) && !isDef) return [];
    return isDef || /kickoff_and_punt|def/.test(k) ? ['def_ret_td'] : ['st_td'];
  }
  if (/^(st_td|def_st_td)$/.test(k)) return k === 'st_td' ? ['st_td'] : ['def_ret_td'];
  if (/interception/.test(k) || k === 'int' || k === 'def_int') {
    if (isDef && !/thrown/.test(k)) return ['def_int'];
    if (/pass|thrown/.test(k) || neg) return ['pass_int'];
    return ['def_int'];
  }
  if (/pass_int/.test(k)) return ['pass_int'];
  if (isDef && /(td|touchdown)/.test(k)) return ['def_td'];
  if (/^def_td$|defensive_t(d|ouchdown)/.test(k)) return ['def_td'];

  // Offense
  if (/first_?down|_fd$/.test(k)) {
    if (/pass/.test(k)) return ['pass_fd'];
    if (/rush/.test(k)) return ['rush_fd'];
    if (/rec/.test(k)) return ['rec_fd'];
    return [];
  }
  if (/pass/.test(k) && /(y(ar)?ds?|yd)/.test(k)) return ['pass_yds'];
  if (/pass/.test(k) && /(td|touchdown)/.test(k)) return ['pass_td'];
  if (/rush/.test(k) && /(y(ar)?ds?|yd)/.test(k)) return ['rush_yds'];
  if (/rush/.test(k) && /(td|touchdown)/.test(k)) return ['rush_td'];
  if (/rec(eiving|v)?/.test(k) && /(y(ar)?ds?|yd)/.test(k)) return ['rec_yds'];
  if (/rec(eiving|v)?/.test(k) && /(td|touchdown)/.test(k)) return ['rec_td'];
  if (/^rec(eption)?s?$|^receptions?|^ppr$/.test(k)) return ['rec'];
  if (/^targets?$|^tgt$/.test(k)) return ['tgt'];
  if (/fum/.test(k) && (/lost/.test(k) || neg)) return ['fum_lost'];
  if (/^(touchdowns?|td)$/.test(k) && isDef) return ['def_td'];
  return [];
}

const YARD_KEYS = new Set(['pass_yds', 'rush_yds', 'rec_yds']);

/**
 * Turn a league's stat_values (any reasonable shape) into internal values.
 * Returns { values, unknown: [raw keys we could not map] }.
 */
export function parseStatValues(statValues) {
  const out = {};
  const unknown = [];
  const missValues = [];
  const visit = (obj, context) => {
    if (!obj) return;
    if (Array.isArray(obj)) {
      for (const item of obj) {
        if (item && typeof item === 'object') {
          const name = item.stat || item.name || item.stat_name || item.label;
          const val = item.value ?? item.points ?? item.pts;
          if (name !== undefined && val !== undefined) visit({ [name]: val }, item.group || context);
          else visit(item, context);
        }
      }
      return;
    }
    for (const [key, raw] of Object.entries(obj)) {
      if (raw && typeof raw === 'object' && !('value' in raw) && !('points' in raw)) { visit(raw, key); continue; }
      const targets = mapKey(key, typeof raw === 'object' ? (raw.value ?? raw.points) : raw, context);
      if (!targets.length) { unknown.push(key); continue; }
      for (const t of targets) {
        const v = parseValue(raw, YARD_KEYS.has(t));
        if (v === null || Number.isNaN(v)) continue;
        if (t === 'fg_miss') missValues.push(v);
        else if (!(v === 0 && out[t])) out[t] = v; // a zero alias never wipes a real value
      }
    }
  };
  visit(statValues, '');
  if (missValues.length) out.fg_miss = missValues.reduce((a, b) => a + b, 0) / missValues.length;
  if (out.fg_any !== undefined) {
    if (out.fg_any) for (const t of ['fg_0_19', 'fg_20_29', 'fg_30_39', 'fg_40_49', 'fg_50p']) out[t] = (out[t] || 0) + out.fg_any;
    delete out.fg_any;
  }
  return { values: out, unknown };
}

/** Full scoring settings for a league (or the default format when no league). */
export function leagueScoring(league, fallbackFormat = 'PPR') {
  const L = league?.league || {};
  let format = normalizeFormat(L.scoring_format);
  const parsed = parseStatValues(L.stat_values || {});
  if (!format && parsed.values.rec !== undefined) {
    format = parsed.values.rec >= 0.95 ? 'PPR' : parsed.values.rec >= 0.45 ? 'HALF' : 'STD';
  }
  format = format || fallbackFormat;
  const values = { ...defaultValues(format), ...parsed.values };
  if (parsed.values.rec === undefined) values.rec = FORMATS[format].rec;
  return { format, label: formatLabel(format), values, unknown: parsed.unknown, custom: Object.keys(parsed.values).length > 0 };
}

export function formatScoring(format = 'PPR') {
  return { format, label: formatLabel(format), values: defaultValues(format), unknown: [], custom: false };
}

export function points(line, values) {
  if (!line) return 0;
  let total = 0;
  for (const k in line) {
    const v = values[k];
    if (v) total += line[k] * v;
  }
  return total;
}
