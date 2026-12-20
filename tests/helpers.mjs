import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDb } from '../public/js/lib/data.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const readJSON = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

let db = null;
/** The real player database from public/data (written by the pipeline). */
export function testDb() {
  if (!db) {
    const d = (f) => readJSON(`public/data/${f}`);
    db = buildDb(d('meta.json'), d('players.json'), d('projections.json'), d('schedule.json'), d('defense.json'));
  }
  return db;
}

export const exampleLeague = () => readJSON('schema/example-league.json');
