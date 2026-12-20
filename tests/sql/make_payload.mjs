// Writes the example league, converted exactly the way the site sends it, as SQL.
import { writeFileSync, readFileSync } from 'node:fs';

const { leagueToPayload } = await import('../../public/js/lib/sync.js');
const ex = JSON.parse(readFileSync(new URL('../../schema/example-league.json', import.meta.url), 'utf8'));
const lg = { ...ex, source: 'yahoo', key: `yahoo:${ex.league.league_id}`, syncedAt: Date.now() };
const json = JSON.stringify(leagueToPayload(lg));
writeFileSync(process.argv[2], `select set_config('test.payload', $payload$${json}$payload$, false);\n`);
