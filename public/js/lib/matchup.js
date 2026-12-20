// This week's game context for a player: opponent, defense rank, vegas, weather.
import { fmt } from './ui.js';

export function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

export function gameInfo(db, p, week = db.week) {
  if (!p || !p.team) return { none: true, text: 'No team' };
  if (p.bye === week) return { none: true, bye: true, text: 'Bye week' };
  const g = db.game(p.team, week);
  if (!g) return { none: true, text: 'No game' };
  const opp = g.opp;
  const rank = db.defense.ranks?.[opp]?.[p.pos] ?? null; // 1 = easiest matchup
  const allowed = db.defense.allowed?.[opp]?.[p.pos] ?? null;
  const implied = g.isHome ? g.home_implied : g.away_implied;
  const hasLines = g.spread !== null && g.spread !== undefined && g.total !== null && g.total !== undefined;
  const teamSpread = hasLines ? (g.isHome ? g.spread : -g.spread) : null;
  const dome = ['dome', 'closed'].includes(String(g.roof || g.weather?.roof || '').toLowerCase());
  let weather = null, weatherFlag = false;
  if (dome) weather = 'Indoors';
  else if (g.weather) {
    const w = g.weather;
    weather = `${w.temp}°F, wind ${w.wind} mph${w.precip !== null && w.precip !== undefined ? `, ${w.precip}% chance of rain` : ''}${w.desc ? ` (${w.desc})` : ''}`;
    weatherFlag = w.wind >= 15 || (w.precip ?? 0) >= 60 || w.temp <= 20;
  }
  const played = g.home_score !== null && g.home_score !== undefined;
  return {
    game: g, opp, isHome: g.isHome, rank, allowed, implied, teamSpread, hasLines, dome, weather, weatherFlag, played,
    oppText: `${g.isHome ? 'vs' : '@'} ${opp}`,
    rankText: rankText(rank, p.pos),
    vegasText: hasLines ? `Team total ${fmt(implied, 1)} · ${teamSpread > 0 ? `favored by ${fmt(teamSpread, 1)}` : teamSpread < 0 ? `underdog by ${fmt(-teamSpread, 1)}` : 'pick’em'} · O/U ${fmt(g.total, 1)}` : null,
    kickoff: g.day ? `${g.day}${g.time ? ` ${g.time} ET` : ''}` : '',
  };
}

/** "3rd easiest matchup for RBs" style text. Rank 1 = allows the most points. */
export function rankText(rank, pos) {
  if (!rank) return '';
  const teams = 32;
  return rank <= teams / 2 ? `${ordinal(rank)} easiest vs ${pos}` : `${ordinal(teams + 1 - rank)} toughest vs ${pos}`;
}

/** Matchup quality from the defense rank: 'good' | 'bad' | ''. */
export function matchupTone(rank) {
  if (!rank) return '';
  if (rank <= 10) return 'good';
  if (rank >= 23) return 'bad';
  return '';
}
