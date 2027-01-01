// Plays a recording of held keys through the game and says which picture the character shows at each named moment.
// The page, the tool that writes recording.json and the test all use this one function, so "the expected poses" mean
// the same thing in all three. No DOM.

import { spriteFrame } from '../scene/bodies.js';
import { TICKS, createWorld, movement, parseLevel, step } from './game.js';
import { createPoser } from './pose.js';

/** The picture for one moment: which clip was asked for, and which frame of the atlas answers it. */
export function pictureFor(pkg, pose, facing) {
  const found = spriteFrame(pkg.atlas, pkg.body, pose.clip, facing, pose.seconds, { loop: pose.loop });
  if (!found) return null;
  return { clip: pose.clip, animation: found.anim, frame: pkg.names[found.index], rect: found.frame, flip: found.flip, from: pose.from };
}

/** The body block without the three clips this example adds, to see what a package that lacks them shows. */
export function withoutJumpClips(body) {
  return { ...body, clips: Object.fromEntries(Object.entries(body.clips).filter(([key]) => !key.includes(':'))) };
}

/**
 * A recording, stepped one tick at a time. `keys` and `states` are lists of { tick, … } that hold until the next one.
 * next() advances one tick and returns { tick, did, move, state, picture }, or null when the recording is over.
 */
export function createReplay(recording, rows, pkg, { reduced = false } = {}) {
  const world = createWorld(parseLevel(rows));
  const poser = createPoser(TICKS);
  const held = (list, tick) => list.findLast((entry) => entry.tick <= tick);
  return {
    world,
    next() {
      if (world.tick >= recording.ticks) return null;
      const keys = held(recording.keys, world.tick) ?? { x: 0, run: false, jump: false };
      const did = step(world, keys);
      const state = held(recording.states, world.tick)?.state ?? 'idle';
      const move = movement(world);
      const pose = poser.next(world.tick, move, state, pkg.body, { reduced });
      return { tick: world.tick, did, move, state, keys, picture: pictureFor(pkg, pose, move.facing) };
    },
  };
}

/** What the character shows at each checkpoint of a recording: a list the same length as recording.checkpoints. */
export function posesAt(recording, rows, pkg, options) {
  const replay = createReplay(recording, rows, pkg, options);
  const out = [];
  for (let now = replay.next(); now; now = replay.next()) {
    const at = recording.checkpoints.find((c) => c.tick === now.tick);
    if (!at) continue;
    const p = replay.world.player;
    out.push({
      tick: now.tick, x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100, facing: p.facing, state: now.state,
      clip: now.picture.clip, frame: now.picture.frame, flip: now.picture.flip,
    });
  }
  return out;
}
