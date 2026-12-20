// Cloudflare Pages Function: reads a PUBLIC ESPN fantasy league for the My Teams
// import. ESPN's API doesn't allow calls straight from the browser, so this
// small proxy fetches it on the server side. No cookies, no private leagues,
// nothing stored. Runs on Cloudflare's free tier.
//
// GET /api/espn?league=12345678&season=2026

const VIEWS = ['mSettings', 'mTeam', 'mRoster', 'mMatchup', 'mMatchupScore', 'mStandings'];

export async function onRequestGet({ request }) {
  const url = new URL(request.url);
  const league = (url.searchParams.get('league') || '').trim();
  const season = (url.searchParams.get('season') || '').trim();
  if (!/^\d{1,12}$/.test(league) || !/^\d{4}$/.test(season)) {
    return json({ error: 'bad_request', message: 'Use a numeric league ID and a four-digit season.' }, 400);
  }
  const api = new URL(`https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons/${season}/segments/0/leagues/${league}`);
  for (const v of VIEWS) api.searchParams.append('view', v);
  let res;
  try {
    res = await fetch(api.toString(), { headers: { accept: 'application/json', 'user-agent': 'AidenFF league import' }, cf: { cacheTtl: 300 } });
  } catch {
    return json({ error: 'unreachable', message: "Couldn't reach ESPN. Try again." }, 502);
  }
  if (res.status === 401 || res.status === 403) {
    return json({ error: 'private', message: 'This ESPN league is private. Only public leagues can be imported.' }, 403);
  }
  if (res.status === 404) return json({ error: 'not_found', message: 'No ESPN league with that ID for this season.' }, 404);
  if (!res.ok) return json({ error: 'espn_error', message: `ESPN answered ${res.status}.` }, 502);
  const text = await res.text();
  if (!text.trim().startsWith('{')) {
    return json({ error: 'private', message: 'This ESPN league is private. Only public leagues can be imported.' }, 403);
  }
  return new Response(text, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, max-age=60' } });
}

function json(body, status) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });
}
