// A private page to hold the same conversation with each voice service. This computer only; never published.
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { devAll } from '../dev.mjs';
import { fakeProvider } from '../fake.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

export async function compare({ port = 0, providers = [fakeProvider({ name: 'Stand-in with mouth times' }), fakeProvider({ name: 'Stand-in without', timing: false, thinkMs: 600 })] } = {}) {
  const copy = join(HERE, '../../.temp', `compare-${process.pid}`), costs = {}, write = (name, x) => writeFileSync(join(copy, name), JSON.stringify(x));
  mkdirSync(copy, { recursive: true });
  for (const f of ['index.html', 'compare.css', 'compare.js']) cpSync(join(HERE, f), join(copy, f));
  write('costs.json', costs);
  const d = await devAll(providers, { port, mounts: { compare: copy }, log: (name, l) => { const c = (costs[name] ??= { cost: 0, answers: 0 }); c.cost += l.cost; c.answers += l.answers; write('costs.json', costs); } });
  write('services.json', d.places.map((p, i) => ({ name: providers[i].name, path: p.path })));
  return { url: `${d.url}/compare/`, async close() { await d.close(); rmSync(copy, { recursive: true, force: true }); } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const c = await compare({ port: 8393 });
  console.log(c.url);
  process.on('SIGINT', () => c.close().then(() => process.exit()));
}
