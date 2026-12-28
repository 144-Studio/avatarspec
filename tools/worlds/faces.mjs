// Copies the faces the block world uses from the talking gallery. They leave out the cut-up parts for looking around,
// which a block head does in its own way.
//
//   node tools/worlds/faces.mjs    # writes demo/worlds/faces/

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEMO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'demo');
const OUT = join(DEMO, 'worlds', 'faces');

/** Every face file: [name, what it should hold, what it holds]. */
export const faces = () => readdirSync(OUT).filter((f) => f.endsWith('.json')).map((name) => {
  const { turn, ...face } = JSON.parse(readFileSync(join(DEMO, 'voice', 'faces', name), 'utf8'));
  return [name, `${JSON.stringify(face)}\n`, readFileSync(join(OUT, name), 'utf8')];
});

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const [name, wanted, held] of faces()) {
    if (wanted !== held) writeFileSync(join(OUT, name), wanted);
    console.log(`${name}: ${wanted === held ? 'current' : 'updated'}`);
  }
}
