// Runs a scripted world and writes its performance file. The same script always gives the same bytes.
//
//   node tools/worlds/record.mjs               # writes demo/worlds/performances/courtyard-walk, lever and corner
//   node tools/worlds/record.mjs --check       # fails if a committed file is not what its script makes
//   node tools/worlds/record.mjs --unplug 20   # writes unplugged.ndjson: every mind in the lever scene stops after 20 s

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STEP, createWorld } from '../../demo/worlds/runtime/world.js';
import { createRecorder } from '../../demo/worlds/runtime/performance.js';
import { scripted } from '../../demo/worlds/runtime/minds.js';
import { COURTYARD, LEVER } from '../../demo/worlds/stages/block/place.js';
import * as walk from './scripts/courtyard-walk.mjs';
import * as lever from './scripts/lever.mjs';
import * as corner from './scripts/corner.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(ROOT, 'demo', 'worlds', 'performances');

/** `unplug`: the second at which every mind goes silent. The world and the bodies carry on. */
export function record(place, script, id, onStep = () => {}, { unplug = Infinity } = {}) {
  const lines = new Map(Object.values(script.VOICES || {}).map((v) => [`${v.agent} ${v.text}`, v]));
  const recorder = createRecorder({ header: { id, place: place.id, durationMs: script.DURATION * 1000, ...(script.LOOPS ? { loops: true } : {}), made: 'scripted', cast: Object.fromEntries(script.CAST.map(({ id: agent, name, form }) => [agent, { name, ...(form ? { form } : {}) }])) } });
  const world = createWorld(place, { onEvent: recorder.event, voice: (agent, text) => lines.get(`${agent} ${text}`) || null });
  for (const { id: agent, ...at } of script.CAST) world.addBody(agent, at);
  const minds = new Map(script.CAST.map(({ id: agent }) => [agent, scripted(script.MINDS[agent])]));
  for (const [t, text] of script.NOTES || []) recorder.event({ at: Math.round(t * 1000), type: 'scene.note', data: { text } });
  recorder.sample(world);
  const steps = Math.round(script.DURATION / STEP);
  for (let i = 0; i < steps; i += 1) {
    if (world.time < unplug) for (const [agent, mind] of minds) mind.tick(world, agent);
    world.step();
    recorder.sample(world);
    onStep(world);
  }
  return { text: recorder.toString(), world };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cut = process.argv.indexOf('--unplug');
  const made = cut > 0
    ? { unplugged: record(LEVER, lever, 'unplugged', undefined, { unplug: Number(process.argv[cut + 1]) }) }
    : { 'courtyard-walk': record(COURTYARD, walk, 'courtyard-walk'), lever: record(LEVER, lever, 'lever'), corner: record(corner.PLACE, corner, 'corner') };
  for (const [name, { text }] of Object.entries(made)) {
    const file = join(OUT, `${name}.ndjson`);
    if (process.argv.includes('--check')) {
      if (readFileSync(file, 'utf8') !== text) { console.error(`${name}.ndjson is out of date; run node tools/worlds/record.mjs`); process.exit(1); }
      console.log(`${name}.ndjson is current`);
    } else {
      mkdirSync(OUT, { recursive: true });
      writeFileSync(file, text);
      console.log(`${name}.ndjson: ${text.split('\n').length - 1} lines, ${(text.length / 1024).toFixed(0)} kB`);
    }
  }
}
