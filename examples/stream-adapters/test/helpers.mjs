// Test helper: run a fixture through an adapter and return the claims and the sequence of distinct states.
import { readFile } from 'node:fs/promises';
import { ADAPTERS } from '../../../adapters/index.mjs';
import { hostCall } from '../lib/serve.mjs';

export async function loadFixture(url) {
  return (await readFile(url, 'utf8')).split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
}

/** Distinct consecutive states with attention/cause folded in, e.g. ['idle', 'thinking', 'needs-you/approval']. */
export function runFixture(adapterName, events) {
  const claims = [];
  const adapter = ADAPTERS[adapterName]((c) => claims.push(c));
  for (const ev of events) {
    if ('__wait' in ev) continue;
    if ('__host' in ev) { hostCall(adapter, ev); continue; }
    adapter.feed(ev);
  }
  const states = [];
  for (const c of claims) {
    if (!c.state) continue;
    const key = c.state + (c.attention ? `/${c.attention}` : '') + (c.cause ? `/${c.cause}` : '');
    if (states[states.length - 1] !== key) states.push(key);
  }
  return { claims, states };
}
