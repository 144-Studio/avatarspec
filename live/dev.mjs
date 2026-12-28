// The page and the live service on this computer, with a stand-in voice that costs nothing.
//   npm --prefix live start            then open the address it prints
//   node live/dev.mjs --fault=dies     any fault in fake.mjs; --timing=off makes the page work the mouths out itself
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '../tools/voice/serve.mjs';
import { fakeProvider } from './fake.mjs';
import { MemoryLedger } from './ledger.mjs';
import { LIMITS } from './limits.mjs';
import { liveServer } from './server.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** One page for each provider, all on one address, so that they can be compared. The first is at demo/live/. */
export async function devAll(providers, { port = 0, limits = {}, mounts = {}, log = () => {} } = {}) {
  const origins = [], places = [];
  for (const [i, provider] of providers.entries()) places.push(await place(provider, { path: i ? `demo/live-${i}` : 'demo/live', origins, limits, log: (l) => log(provider.name, l) }));
  const site = await serve({ port, mounts: { ...mounts, ...Object.fromEntries(places.map((p) => [p.path, p.copy])) } });
  origins.push(site.url);
  return { url: site.url, places, async close() { site.close(); for (const p of places) { await p.live.stop(); rmSync(p.copy, { recursive: true, force: true }); } } };
}

export async function dev({ port = 0, livePort = 0, limits = {}, provider = fakeProvider(), log = () => {} } = {}) {
  const origins = [], { live, ledger, copy } = await place(provider, { origins, limits, livePort, log }), site = await serve({ port, mounts: { 'demo/live': copy } });
  origins.push(site.url);
  return { url: `${site.url}/demo/live/`, ledger, live, async close() { site.close(); await live.stop(); rmSync(copy, { recursive: true, force: true }); } };
}

async function place(provider, { path = 'demo/live', origins, limits, livePort = 0, log }) {
  const all = { ...LIMITS, modes: ['text', 'voice'], perVisitor: { voice: 1000, text: 1000 }, portions: 1, ...limits }, ledger = new MemoryLedger(all);
  const live = liveServer({ limits: all, ledger, provider, origins, secret: 'only for this computer, never deployed', address: (req) => req.socket.remoteAddress, log });
  await new Promise((ok) => { live.listen(livePort, '127.0.0.1', ok); });
  // The page as it is, but looking for the service here.
  const here = `127.0.0.1:${live.address().port}`, copy = join(ROOT, '.temp', `live-page-${live.address().port}`);
  cpSync(join(ROOT, 'demo/live'), copy, { recursive: true });
  const page = join(copy, 'index.html');
  writeFileSync(page, readFileSync(page, 'utf8').replaceAll('https://live.avatarspec.org', `http://${here}`).replaceAll('wss://live.avatarspec.org', `ws://${here}`));
  return { path, live, ledger, copy };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const option = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
  const d = await dev({ port: 8391, livePort: 8392, provider: fakeProvider({ fault: option('fault') ?? null, timing: option('timing') !== 'off' }), log: (l) => console.log(JSON.stringify(l)) });
  console.log(d.url);
  process.on('SIGINT', () => d.close().then(() => process.exit()));
}
