// Test setup: lets the browser modules in public/js run under Node.
// - "/config.js"-style absolute imports resolve inside public/
// - a tiny in-memory localStorage
import { register } from 'node:module';

register('./hooks.mjs', import.meta.url);

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
  clear: () => mem.clear(),
};
globalThis.window = globalThis;
