import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequestGet } from '../../functions/api/espn.js';

const call = (qs) => onRequestGet({ request: new Request(`https://aidenff.pages.dev/api/espn?${qs}`) });

function withFetch(fake, fn) {
  const real = globalThis.fetch;
  globalThis.fetch = fake;
  return fn().finally(() => { globalThis.fetch = real; });
}

test('rejects bad input without calling ESPN', async () => {
  await withFetch(() => { throw new Error('should not fetch'); }, async () => {
    const res = await call('league=abc&season=2026');
    assert.equal(res.status, 400);
  });
});

test('passes a public league through with the right views', async () => {
  let asked = '';
  await withFetch(async (url) => { asked = url; return new Response('{"teams":[]}', { status: 200 }); }, async () => {
    const res = await call('league=123456&season=2026');
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { teams: [] });
  });
  assert.match(asked, /seasons\/2026\/segments\/0\/leagues\/123456\?/);
  for (const v of ['mSettings', 'mTeam', 'mRoster', 'mMatchup']) assert.match(asked, new RegExp(`view=${v}`));
});

test('private, missing and unreachable leagues get friendly errors', async () => {
  await withFetch(async () => new Response('denied', { status: 401 }), async () => {
    const res = await call('league=1&season=2026');
    assert.equal(res.status, 403);
    assert.match((await res.json()).message, /private/);
  });
  await withFetch(async () => new Response('<html>login</html>', { status: 200 }), async () => {
    assert.equal((await call('league=1&season=2026')).status, 403);
  });
  await withFetch(async () => new Response('', { status: 404 }), async () => {
    assert.equal((await call('league=1&season=2026')).status, 404);
  });
  await withFetch(async () => { throw new TypeError('network down'); }, async () => {
    assert.equal((await call('league=1&season=2026')).status, 502);
  });
});
