// Advisor: plain rules-based advice for your team, plus optional "Ask AI"
// that calls Claude with your own API key (stored only in this browser).
import { loadCore, loadNews } from '../lib/data.js';
import { store, keys } from '../lib/store.js';
import { MSG } from '../lib/messages.js';
import { esc, fmt, skeleton, playerLink, posBadge } from '../lib/ui.js';
import { listLeagues, leaguePickerHTML, toolContext, defaultLeague, myTeamId, leagueName, slotStatus, isStarting, ownerMap, teamName, roster } from '../lib/league.js';
import { lineupCheck, waiverList, enrichRoster, leagueLevels, playerValue } from '../lib/analysis.js';
import { allValues } from '../lib/proj.js';
import { gameInfo } from '../lib/matchup.js';
import { AI_MODELS } from './settings.js';

const ui = { leagueKey: undefined, question: '', answer: '', busy: false, error: '' };
let abortCtl = null;

export async function render(root) {
  root.innerHTML = skeleton(3);
  const [db, news] = await Promise.all([loadCore(), loadNews()]);
  drawPage(root, db, news);
  return () => { abortCtl?.abort(); abortCtl = null; };
}

function currentLeague() {
  if (ui.leagueKey === undefined) return defaultLeague();
  return ui.leagueKey ? store.getLeague(ui.leagueKey) : null;
}

/** Rules-based advice. Returns [{ title, items: [html] }]. */
export function buildAdvice(db, league, ctx, news) {
  const sections = [];
  const mine = league ? myTeamId(league) : null;
  if (league && mine) {
    const check = lineupCheck(league, db, ctx, mine);
    sections.push({
      title: `Lineup for week ${db.week}`,
      items: [
        ...check.warnings.map((w) => ({ tone: 'bad', html: esc(w.text) })),
        ...check.swaps.map((s) => ({ tone: 'warn', html: esc(s.text) })),
        ...(check.warnings.length || check.swaps.length ? [] : [{ tone: 'good', html: esc(MSG.lineupGood) }]),
      ],
    });
    const players = check.players;
    // Upcoming byes for starters.
    const byeItems = [];
    for (const w of [db.week + 1, db.week + 2]) {
      const out = players.filter((p) => isStarting(p) && p.bye === w);
      if (out.length) byeItems.push({ tone: 'warn', html: `Week ${w} byes: ${out.map((p) => esc(p.name)).join(', ')}. Line up a replacement now.` });
    }
    // Injured players taking a bench spot.
    const irSlots = (league.league?.roster_slots || []).length ? ctx.slots.find((s) => s.code === 'IR')?.count || 0 : 0;
    const irUsed = players.filter((p) => slotStatus(p.slot) === 'IR').length;
    for (const p of players) {
      if (slotStatus(p.slot) === 'BN' && ['ir', 'out'].includes(p.injuryKind) && p.injuryKind === 'ir' && irSlots > irUsed) {
        byeItems.push({ tone: 'warn', html: `Move ${esc(p.name)} to IR to free a bench spot.` });
      }
    }
    if (byeItems.length) sections.push({ title: 'Plan ahead', items: byeItems });

    // Waiver adds that help the lineup.
    const w = waiverList(league, db, ctx, { limit: 40 });
    const helpful = w.rows.filter((r) => r.gain > 0.5).slice(0, 4);
    const benchByValue = players.filter((p) => !isStarting(p) && p.pid && slotStatus(p.slot) !== 'IR').sort((a, b) => a.ros - b.ros);
    sections.push({
      title: 'Waiver wire',
      items: helpful.length
        ? helpful.map((r, i) => ({ tone: '', html: `Add ${playerLink(r.p)} (${esc(r.p.pos)}, ${esc(r.p.team || 'FA')}): +${fmt(r.gain)} points per week to your lineup${r.bid !== null ? `. Bid about $${r.bid} (${r.pct}% of your budget)` : ''}.${i === 0 && benchByValue[0] ? ` Drop candidate: ${esc(benchByValue[0].name)}.` : ''}` }))
        : [{ tone: 'good', html: 'No free agent would improve your starting lineup right now. Check again after injuries.' }],
    });

    // Trade idea: surplus bench value for the weakest starting spot.
    const levels = leagueLevels(db, ctx);
    const starters = players.filter((p) => isStarting(p) && p.pid);
    const weakest = starters.filter((p) => ['QB', 'RB', 'WR', 'TE'].includes(p.pos)).sort((a, b) => (a.perGame - (levels.level[a.pos] || 0) / 17) - (b.perGame - (levels.level[b.pos] || 0) / 17))[0];
    const surplus = players.filter((p) => !isStarting(p) && p.pid && ['RB', 'WR', 'QB', 'TE'].includes(p.pos)).sort((a, b) => playerValue(db, ctx, levels, b.pid) - playerValue(db, ctx, levels, a.pid))[0];
    if (weakest && surplus && playerValue(db, ctx, levels, surplus.pid) > 5) {
      const offer = playerValue(db, ctx, levels, surplus.pid);
      const owners = ownerMap(league);
      const vals = allValues(db, ctx.scoring, ctx.lastWeek);
      let target = null, best = Infinity;
      for (const [pid, tid] of owners) {
        if (tid === mine) continue;
        const p = db.player(pid);
        if (!p || p.pos !== weakest.pos) continue;
        if ((vals.get(pid)?.perGame || 0) <= weakest.perGame + 1) continue;
        const err = Math.abs(playerValue(db, ctx, levels, pid) - offer);
        if (err < best) { best = err; target = { p, tid }; }
      }
      if (target) {
        sections.push({
          title: 'Trade idea',
          items: [{ tone: '', html: `Your weakest starter is ${esc(weakest.name)} (${esc(weakest.pos)}). Offer ${esc(surplus.name)} from your bench to ${esc(teamName(league, target.tid))} for ${playerLink(target.p)}. <a href="#trade/${encodeURIComponent(target.tid)}">Open the trade analyzer</a>.` }],
        });
      }
    }
  } else {
    // No league: general advice.
    const vals = allValues(db, ctx.scoring, ctx.lastWeek);
    const top = db.players.filter((p) => ['QB', 'RB', 'WR', 'TE'].includes(p.pos)).map((p) => ({ p, v: vals.get(p.id), g: gameInfo(db, p) }))
      .filter((x) => x.v && x.v.week > 8 && x.g.rank && x.g.rank <= 6).sort((a, b) => b.v.week - a.v.week).slice(0, 6);
    sections.push({
      title: 'Best matchups this week',
      items: top.length ? top.map((x) => ({ tone: '', html: `${posBadge(x.p.pos)} ${playerLink(x.p)} ${esc(x.g.oppText)} (${esc(x.g.rankText)}): ${fmt(x.v.week)} projected.` })) : [{ tone: '', html: 'No standout matchups found.' }],
    });
    const w = waiverList(null, db, ctx, { limit: 200 });
    void w;
  }
  const inj = (news.items || []).filter((n) => ['Out', 'Doubtful'].includes(n.status)).slice(0, 8);
  if (inj.length) {
    const owned = league ? ownerMap(league) : new Map();
    sections.push({
      title: 'Injury news',
      items: inj.map((n) => {
        const p = db.player(n.id);
        const own = league && owned.get(n.id) === mine ? ' <span class="badge">Your player</span>' : '';
        return { tone: '', html: `${p ? playerLink(p) : esc(n.name)} (${esc(n.pos)}, ${esc(n.team)}): ${esc(n.status)}${n.detail ? ` – ${esc(n.detail)}` : ''}${own}` };
      }),
    });
  }
  return sections;
}

function drawPage(root, db, news) {
  const league = currentLeague();
  const ctx = toolContext(league);
  const leagues = listLeagues();
  const apiKey = keys.get('anthropic');
  const model = store.get().settings.aiModel || 'claude-opus-5-5';
  const modelLabel = AI_MODELS.find((m) => m.id === model)?.label.replace(/ \(.*/, '') || model;
  const sections = buildAdvice(db, league, ctx, news);

  root.innerHTML = `<div class="page stack">
    <div class="page-head"><div><h1>Advisor</h1><p>${league ? esc(leagueName(league)) : 'General advice'} · week ${esc(db.week)} · ${esc(ctx.formatName)}</p></div>
      ${leaguePickerHTML('advisor-league', league ? league.key : '')}</div>
    ${leagues.length ? '' : `<div class="msg warn"><p>${esc(MSG.noLeagueForTool(ctx.formatName))}</p></div>`}
    <div class="grid grid-2">
      <div class="stack" id="advisor-advice">
        ${sections.map((s) => `<section class="card"><h2>${esc(s.title)}</h2><ul class="list">${s.items.map((it) => `<li class="${it.tone ? `tone-${it.tone}` : ''}">${it.html}</li>`).join('')}</ul></section>`).join('')}
      </div>
      <section class="card stack" aria-labelledby="ask-ai-title">
        <h2 id="ask-ai-title">Ask AI</h2>
        ${apiKey ? `<p class="muted small">Uses your own Claude API key with ${esc(modelLabel)}. Your team, scoring and AidenFF's projections are sent with the question. Change the model in <a href="#settings">Settings</a>.</p>` : `<p class="msg" id="ask-ai-nokey">${esc(MSG.askAiNoKey)} <a href="#settings">Open Settings</a></p>`}
        <form id="ask-ai-form" class="stack">
          <div class="field"><label for="advisor-question">Your question</label><textarea id="advisor-question" rows="4" placeholder="Should I start Player A or Player B this week? Who should I target in a trade for a WR?">${esc(ui.question)}</textarea></div>
          <div class="row"><button type="submit" class="btn btn-primary" id="ask-ai-btn" ${apiKey && !ui.busy ? '' : 'disabled'}>${ui.busy ? 'Thinking…' : 'Ask AI'}</button>${ui.busy ? '<button type="button" class="btn btn-ghost" id="ask-ai-stop">Stop</button>' : ''}</div>
        </form>
        <div id="advisor-answer" class="answer" aria-live="polite" ${ui.answer || ui.error ? '' : 'hidden'}>${ui.error ? `<span class="tone-bad">${esc(ui.error)}</span>` : esc(ui.answer)}</div>
      </section>
    </div>
  </div>`;

  root.querySelector('#advisor-league')?.addEventListener('change', (e) => { ui.leagueKey = e.target.value || null; if (e.target.value) store.setActiveLeague(e.target.value); drawPage(root, db, news); });
  root.querySelector('#advisor-question').addEventListener('input', (e) => { ui.question = e.target.value; });
  root.querySelector('#ask-ai-stop')?.addEventListener('click', () => abortCtl?.abort());
  root.querySelector('#ask-ai-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!apiKey || ui.busy) return;
    const q = ui.question.trim();
    if (!q) { root.querySelector('#advisor-question').focus(); return; }
    ui.busy = true; ui.answer = ''; ui.error = '';
    drawPage(root, db, news);
    const out = root.querySelector('#advisor-answer');
    out.hidden = false;
    try {
      await askClaude({ apiKey, model, question: q, context: aiContext(db, league, ctx, sections), onText: (t) => {
        ui.answer += t;
        const el = root.querySelector('#advisor-answer');
        if (el) el.textContent = ui.answer;
      } });
    } catch (err) {
      if (err?.name !== 'AbortError' && !/abort/i.test(String(err?.message))) {
        console.error(err);
        ui.error = errorText(err);
      }
    } finally {
      ui.busy = false;
      abortCtl = null;
      if (root.isConnected && location.hash.startsWith('#advisor')) drawPage(root, db, news);
    }
  });
}

function errorText(err) {
  const status = err?.status;
  if (status === 401) return 'Claude rejected the API key. Check it in Settings.';
  if (status === 429) return 'Claude is rate-limiting this key right now. Try again in a minute.';
  if (status === 529 || status === 503) return 'Claude is busy right now. Try again shortly.';
  return MSG.generalError;
}

const SYSTEM = `You are a fantasy football advisor inside AidenFF, a personal fantasy football site.
Answer the user's question using the league data, roster and projections provided. Be direct: lead with a clear recommendation, then give two to four short reasons with numbers from the data.
Projections come from AidenFF's own model (recent weighted averages adjusted for opponent and Vegas totals). If the data doesn't cover something, say so rather than guessing. Keep answers under 250 words and use plain text, not Markdown tables.`;

function aiContext(db, league, ctx, sections) {
  const lines = [`Season ${db.season}, NFL week ${db.week}. Scoring: ${ctx.formatName}.`];
  const vals = allValues(db, ctx.scoring, ctx.lastWeek);
  const desc = (p, extra = '') => {
    const v = vals.get(p.id) || {};
    const g = gameInfo(db, p);
    return `${p.name} (${p.pos}, ${p.team || 'FA'}) proj ${fmt(v.week)} [floor ${fmt(v.floor)}, ceiling ${fmt(v.ceil)}], ROS ${fmt(v.ros, 0)}, ${g.none ? g.text : `${g.oppText}${g.rankText ? `, ${g.rankText}` : ''}`}${p.injury ? `, injury: ${p.injury}` : ''}${extra}`;
  };
  if (league) {
    lines.push(`League: ${leagueName(league)}, ${ctx.numTeams} teams. Starting slots: ${ctx.starters.map((s) => s.label).join(', ')}.`);
    const mine = myTeamId(league);
    if (mine) {
      const t = (league.teams || []).find((x) => String(x.team_id) === mine);
      if (t) lines.push(`My team: ${t.name}, record ${t.wins ?? 0}-${t.losses ?? 0}${t.ties ? `-${t.ties}` : ''}, rank ${t.rank ?? '?'}.`);
      lines.push('My roster:');
      for (const rp of roster(league, mine)) {
        const p = rp.pid ? db.player(rp.pid) : null;
        lines.push(`- [${rp.slot || 'BN'}] ${p ? desc(p) : `${rp.name} (not matched)`}`);
      }
    }
  }
  // Players named in the question get their numbers included too.
  lines.push('', 'Advice AidenFF already shows:');
  for (const s of sections) for (const it of s.items) lines.push(`- ${s.title}: ${it.html.replace(/<[^>]+>/g, '')}`);
  return { lines, desc };
}

async function askClaude({ apiKey, model, question, context, onText }) {
  const { default: Anthropic } = await import('/vendor/anthropic-sdk.mjs');
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 2 });
  const db = await loadCore();
  const { searchPlayers } = await import('../lib/data.js');
  // Add numbers for any player names in the question.
  const named = new Set();
  for (const chunk of question.split(/,| or | and | vs\.? |\?|\n/i)) {
    const words = chunk.trim().split(/\s+/).filter(Boolean);
    for (let n = Math.min(4, words.length); n >= 2; n--) {
      for (let i = 0; i + n <= words.length; i++) {
        const hit = searchPlayers(db, words.slice(i, i + n).join(' '))[0];
        if (hit && hit.norm.split(' ').length <= n + 1) named.add(hit.id);
      }
    }
  }
  const extra = [...named].slice(0, 8).map((id) => `- ${context.desc(db.player(id))}`);
  const content = [...context.lines, ...(extra.length ? ['', 'Players mentioned in the question:', ...extra] : []), '', `Question: ${question}`].join('\n');

  abortCtl = new AbortController();
  // Server-side refusal fallbacks are on for Opus and Sonnet; Haiku has none.
  const supportsFallback = model !== 'claude-haiku-5-5';
  const params = {
    model,
    max_tokens: 16000,
    system: SYSTEM,
    output_config: { effort: 'medium' },
    messages: [{ role: 'user', content }],
  };
  const stream = supportsFallback
    ? client.beta.messages.stream({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }, { signal: abortCtl.signal })
    : client.messages.stream(params, { signal: abortCtl.signal });
  stream.on('text', (t) => onText(t));
  const final = await stream.finalMessage();
  if (final.stop_reason === 'refusal') {
    onText(`\n\nClaude declined to answer this question${final.stop_details?.explanation ? ` (${final.stop_details.explanation})` : ''}. Try asking it a different way.`);
  } else if (final.stop_reason === 'max_tokens') {
    onText('\n\n(The answer was cut off.)');
  }
  return final;
}
