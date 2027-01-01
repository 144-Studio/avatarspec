// Writes demo/platformer/recording.json: the keys held, tick by tick, and the picture the character must show at each
// named moment, for both packages and for the two cases the example documents (a package without the jump clips, and
// reduced motion).
//
//   node tools/platformer/record.mjs            writes the file
//   node tools/platformer/record.mjs --check    writes nothing; exits 1 if the file in the repository differs
//   node tools/platformer/record.mjs --trace    prints where the character is every 10 ticks, to choose moments by
//
// The keys and the moments are written by hand, below. Only the expected pictures and places are filled in by running
// the game, and tools/platformer/test/ says in words what several of them must be, so a change to the game that moves
// them does not pass unnoticed.

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROWS } from '../../demo/platformer/level.js';
import { createReplay, posesAt, withoutJumpClips } from '../../demo/platformer/replay.js';
import { ROOT, loadPackage } from './load.mjs';

const FILE = join(ROOT, 'demo', 'platformer', 'recording.json');

const key = (tick, x = 0, { run = false, jump = false } = {}) => ({ tick, x, run, jump });

export const SCRIPT = {
  ticksPerSecond: 60,
  ticks: 600,
  keys: [
    key(0),
    key(20, 1), // walk right
    key(80), // let go
    key(120, 1, { run: true }), // run right
    key(150, 1, { run: true, jump: true }), // jump while running
    key(175, 1, { run: true }),
    key(215), // let go
    key(240, -1), // turn and walk left
    key(300), // stop, facing left
    key(330, 0, { jump: true }), // jump straight up
    key(350),
    key(420, 1), // walk right again
    key(470, 1, { jump: true }), // a short hop: the key is let go at once
    key(474, 1),
    key(540),
  ],
  states: [
    { tick: 0, state: 'idle' },
    { tick: 90, state: 'thinking' },
    { tick: 225, state: 'working' },
    { tick: 310, state: 'needs-you' },
    { tick: 560, state: 'idle' },
  ],
  checkpoints: [
    { tick: 10, name: 'Standing at the start' },
    { tick: 60, name: 'Walking right' },
    { tick: 112, name: 'Standing still while the agent thinks' },
    { tick: 146, name: 'Running right while the agent thinks' },
    { tick: 160, name: 'Jumping, on the way up' },
    { tick: 175, name: 'Falling' },
    { tick: 185, name: 'Landing on a block' },
    { tick: 236, name: 'Standing still while the agent works' },
    { tick: 260, name: 'Walking off the block: falling, facing left' },
    { tick: 280, name: 'Walking left while the agent works' },
    { tick: 325, name: 'Standing still, facing left: the agent needs you' },
    { tick: 340, name: 'Jumping straight up: still facing left' },
    { tick: 355, name: 'Falling straight down: still facing left' },
    { tick: 400, name: 'Standing again, facing left: the agent needs you' },
    { tick: 450, name: 'Walking right while the agent needs you' },
    { tick: 480, name: 'A short hop: the key was let go early' },
    { tick: 580, name: 'Standing at the end' },
  ],
};

/** The whole file: the script above with what each package must show at each checkpoint. */
export function record() {
  const pocket = loadPackage('pocket');
  const courier = loadPackage('pocket-courier');
  const show = (pkg, options) => posesAt(SCRIPT, ROWS, pkg, options);
  const places = show(pocket);
  const pictures = (list) => list.map(({ clip, frame, flip }) => ({ clip, frame, flip }));
  return {
    about: 'Keys held from each tick until the next entry, at 60 ticks a second, and what the character must show at each checkpoint. Written by tools/platformer/record.mjs; checked by tools/platformer/test/.',
    ...SCRIPT,
    checkpoints: SCRIPT.checkpoints.map((c, i) => ({ ...c, x: places[i].x, y: places[i].y, facing: places[i].facing, state: places[i].state })),
    expected: {
      pocket: pictures(places),
      'pocket-courier': pictures(show(courier)),
      'pocket, without the jump clips': pictures(show({ ...pocket, body: withoutJumpClips(pocket.body) })),
      'pocket, reduced motion': pictures(show(pocket, { reduced: true })),
    },
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--trace')) {
    const replay = createReplay(SCRIPT, ROWS, loadPackage('pocket'));
    for (let now = replay.next(); now; now = replay.next()) {
      const p = replay.world.player;
      if (now.tick % 5 === 0 || now.did.length) console.log(String(now.tick).padStart(4), `x ${p.x.toFixed(1).padStart(6)} y ${p.y.toFixed(1).padStart(6)} vx ${p.vx.toFixed(2).padStart(5)} ${p.facing} ${now.state.padEnd(9)} ${now.picture.clip.padEnd(30)} ${now.picture.frame.padEnd(9)} ${now.picture.flip ? 'flip' : '    '} ${now.did.join(' ')}`);
    }
  } else {
    const text = `${JSON.stringify(record(), null, 2)}\n`;
    if (process.argv.includes('--check')) {
      if (readFileSync(FILE, 'utf8') !== text) { console.error('demo/platformer/recording.json is not what the game plays now: run node tools/platformer/record.mjs and read the difference'); process.exit(1); }
      console.log('recording.json matches the game');
    } else {
      writeFileSync(FILE, text);
      console.log('wrote demo/platformer/recording.json');
    }
  }
}
