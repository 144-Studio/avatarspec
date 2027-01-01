// Which clip of a package the character plays, given what its body is doing in the game and what its agent is doing.
// The two are separate inputs and stay separate: moving picks the clip, the agent's state is shown beside it by the host
// (a label and the standard badge), and the state's own clip plays whenever the body is standing still. No DOM.
//
// What is standard and what is not:
//   - `locomotion.idle`, `locomotion.walk`, `locomotion.run` and the eight state names are Avatar Spec 0.1 (SPEC.md §7.6).
//   - A jump is not in 0.1. This example asks for three clips under names of its own: JUMP, FALL and LAND below. The
//     names follow the pattern SPEC.md §5 uses for extensions, and the 0.1 schema accepts them as clip names. What they
//     mean is this example's own. A package that has none of them still plays: see clipFor().

export const JUMP = 'org.avatarspec.examples:jump';
export const FALL = 'org.avatarspec.examples:fall';
export const LAND = 'org.avatarspec.examples:land';

export const RUN_THRESHOLD = 2.5; // m/s, when the package declares none (SCENE.md §4)
const MOVING = 0.1; // m/s: slower than this is standing

/**
 * The clip for one moment.
 * @param {{ air: 'up' | 'down' | null, landing: boolean, speed: number }} move from game.js movement()
 * @param {string} state the agent's state: idle, listening, thinking, working, speaking, needs-you, error or offline
 * @param {object} body the package's body block
 * @param {{ reduced?: boolean }} [options] reduced motion: no walk cycle, every clip held on its first frame
 * @returns {{ clip: string, loop: boolean, hold: boolean, from: string }} `hold` shows the first frame only. `from` says
 *   why this clip: 'move' (what the body does), 'state' (what the agent does) or 'fallback' (the package has no clip
 *   for what the body does, so it shows its resting pose)
 */
export function clipFor(move, state, body, { reduced = false } = {}) {
  const has = (name) => Object.hasOwn(body.clips, name);
  const rest = () => ({ clip: has(state) ? state : has('idle') ? 'idle' : 'locomotion.idle', loop: true, hold: reduced, from: 'state' });
  if (move.air) {
    const name = move.air === 'up' ? JUMP : FALL;
    // No clip for the air: the resting pose of locomotion.idle, held. Never a walk cycle in mid-air.
    if (!has(name)) return { clip: 'locomotion.idle', loop: false, hold: true, from: 'fallback' };
    return { clip: name, loop: move.air === 'down', hold: reduced, from: 'move' };
  }
  // A landing is short and extra: without its clip, or under reduced motion, the body goes straight on.
  if (move.landing && has(LAND) && !reduced) return { clip: LAND, loop: false, hold: false, from: 'move' };
  if (move.speed <= MOVING || reduced) return rest(); // under reduced motion the state's pose slides along (SCENE.md §5)
  const threshold = typeof body.runThreshold === 'number' && body.runThreshold > 0 ? body.runThreshold : RUN_THRESHOLD;
  const run = move.speed > threshold && has('locomotion.run');
  return { clip: run ? 'locomotion.run' : 'locomotion.walk', loop: true, hold: false, from: 'move' };
}

/**
 * Keeps track of when the current clip started, so a clip that is still playing carries on from where it was.
 * Call next() once per tick; it returns the clip and how many seconds it has been playing.
 */
export function createPoser(ticksPerSecond) {
  let clip = null;
  let since = 0;
  return {
    next(tick, move, state, body, options) {
      const now = clipFor(move, state, body, options);
      if (now.clip !== clip) { clip = now.clip; since = tick; }
      return { ...now, seconds: now.hold ? 0 : (tick - since) / ticksPerSecond };
    },
  };
}

/**
 * The words a person would use for what a clip shows, for the line under the game and for screen readers.
 */
export function describeMove(move) {
  if (move.air === 'up') return 'jumping';
  if (move.air === 'down') return 'falling';
  if (move.landing) return 'landing';
  if (move.speed > RUN_THRESHOLD) return 'running';
  return move.speed > MOVING ? 'walking' : 'standing';
}
