// The live half of the bake-off: the shipped listener on a real MediaStream track in Chromium.
//   node tools/voice/bakeoff/live.mjs --playwright <playwright-core folder> --audio <dir from synthesize.mjs> [--voices a,b]
// Each voice plays in its own page at real speed, so a run takes about as long as one voice's clips.

import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { serve } from '../serve.mjs';
import { scoreSentence, total, truthOf } from './score.mjs';
import { loudness, readWav } from './wav.mjs';

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const { chromium } = createRequire(import.meta.url)(resolve(args.playwright));
const server = await serve({ mounts: { audio: resolve(args.audio) } });
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
const pct = (list, q) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * q))];
const rows = [], all = { drawn: [], cues: [] };
await Promise.all((args.voices ?? readdirSync(args.audio).sort().join(',')).split(',').map(async (voice) => {
  const names = readdirSync(join(args.audio, voice)).filter((f) => f.endsWith('.wav')).sort();
  const context = await browser.newContext(), page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error') console.error(voice, m.text()); });
  page.on('pageerror', (e) => console.error(voice, e.message));
  await page.goto(`${server.url}/tools/voice/bakeoff/live.html`);
  await page.waitForFunction('window.ready');
  const r = await page.evaluate(([u, f]) => window.run(u, f), [names.map((n) => `/audio/${voice}/${n}`), '/demo/voice/faces/moods.json']);
  const clips = names.map((n) => { const audio = readWav(readFileSync(join(args.audio, voice, n))); return { audio, truth: truthOf(JSON.parse(readFileSync(join(args.audio, voice, n.replace('.wav', '.json')), 'utf8')), audio), loud: loudness(audio) }; });
  const score = (pick) => clips.map((c, i) => {
    const length = (c.audio.samples.length / c.audio.rate) * 1000;
    return scoreSentence(c.truth, r.log.filter(([t]) => t >= r.starts[i] - 100 && t <= r.starts[i] + length + 300).map((x) => ({ t: x[0] - r.starts[i], v: pick(x) })), c.loud);
  });
  const drawn = score((x) => (x[2] === 'closed' ? 'sil' : 'aa')), cues = score((x) => ({ ih: 'I', oh: 'O', ou: 'U' })[x[1]] ?? x[1]);
  all.drawn.push(...drawn); all.cues.push(...cues);
  rows.push({ voice, 'cues within80': total(cues).within80, ...total(drawn), costMean: +(r.costs.reduce((a, b) => a + b) / r.costs.length).toFixed(2), cost95: +pct(r.costs, 0.95).toFixed(2), frame95: +pct(r.gaps, 0.95).toFixed(1), delayMs: r.delayMs, missed: r.missed });
}));
rows.push({ voice: 'ALL', 'cues within80': total(all.cues).within80, ...total(all.drawn) });
console.log('Live track in Chromium, scored on the drawn mouth (80 ms holds included):');
console.table(rows);
await browser.close();
server.close();
