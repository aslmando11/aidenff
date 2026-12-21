import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FULL_SYNC, QUICK_SYNC } from '../../public/js/lib/syncmessages.js';

test('the Import Yahoo page shows the sync messages word for word from CLAUDE_IN_CHROME_SYNC.md', () => {
  const md = readFileSync(new URL('../../CLAUDE_IN_CHROME_SYNC.md', import.meta.url), 'utf8');
  const blocks = [...md.matchAll(/```\n([\s\S]*?)\n```/g)].map((m) => m[1]);
  assert.equal(blocks.length, 2);
  assert.equal(FULL_SYNC, blocks[0], 'Full sync message');
  assert.equal(QUICK_SYNC, blocks[1], 'Quick sync message');
  assert.match(FULL_SYNC, /https:\/\/aidenff\.pages\.dev\/#import-yahoo/);
  assert.match(QUICK_SYNC, /https:\/\/aidenff\.pages\.dev\/#import-yahoo/);
});
