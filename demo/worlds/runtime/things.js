// Things people use, as the world host sees them. No renderer and no DOM.

import { clamp, smooth } from './math.js';

const REACH = 0.55; // seconds from "I take it" to a hand on the handle
const TURNS = 3;
const TURNING = 3.8; // seconds
const TRYING = 1.9; // how long one person pulls before giving up

/** A machine with a handle on each side. One person cannot turn it; two can. What it winds up runs from then on. */
export const twoHanded = (world) => {
  const hands = new Map(); // body -> { intent, slot, since }
  let angle = 0;
  let turning = null; // when both began
  let wound = 0;
  const letGo = (body, status, reason) => {
    const { intent, slot } = hands.get(body);
    hands.delete(body);
    body.using = null;
    world.emit('scene.hold', body.id, { object: 'machine', slot, on: false });
    if (status) world.finish(body, intent, status, reason);
  };
  const self = {
    use(body, intent) {
      if (wound === 1) return 'already-done';
      const slot = this.slots.indexOf(this.slotOf(body));
      if ([...hands.values()].some((h) => h.slot === slot)) return 'taken';
      hands.set(body, { intent, slot, since: world.time });
      body.using = self;
      world.emit('scene.hold', body.id, { object: 'machine', slot, on: true });
      return true;
    },
    release: (body) => { if (hands.has(body)) letGo(body); turning = null; },
    step(dt) {
      const ready = [...hands.values()].filter((h) => world.time - h.since > REACH);
      if (ready.length === 2) {
        turning ??= { at: world.time, from: angle };
        const k = clamp((world.time - turning.at) / TURNING, 0, 1);
        angle = turning.from * (1 - k) + smooth(k) * TURNS * Math.PI * 2;
        wound = k;
        if (k === 1) { angle = 0; turning = null; for (const body of [...hands.keys()]) letGo(body, 'done'); world.happens('machine', 'wound'); }
        return;
      }
      let want = 0;
      for (const [body, h] of hands) {
        const since = world.time - h.since - REACH;
        if (since > 0 && since < TRYING) want = Math.max(Math.sin(since * 5.2), 0) ** 0.6 * 0.3; // it gives a little, and comes back
        if (since > Math.max(TRYING, h.intent.args?.wait || 0) && ready.length === 1 && hands.size === 1) letGo(body, 'failed', 'needs-two');
      }
      angle += (want - angle) * (1 - Math.exp(-14 * dt));
      if (Math.abs(angle) < 0.0005) angle = 0;
    },
    state: () => ({ angle: Number(angle.toFixed(3)), wound: Number(wound.toFixed(3)) }),
    wound: () => wound === 1,
  };
  return self;
};

const STANDING = 2.6; // seconds from flat to standing

/** A picture frame. Whoever is in it can step out once `opens(world)` says so. */
export const frame = (opens = () => true) => (world) => {
  let leaving = null;
  return {
    offer: (body) => body.form === 'picture' && opens(world),
    use(body, intent) {
      if (body.form !== 'picture') return 'not-a-picture';
      if (!opens(world)) return 'not-yet';
      body.form = 'leaving';
      leaving = { body, intent, until: world.time + STANDING };
      world.emit('scene.form', body.id, { form: 'body', ms: STANDING * 1000 });
      return true;
    },
    step() {
      if (!leaving || world.time < leaving.until) return;
      leaving.body.form = 'body';
      world.finish(leaving.body, leaving.intent);
      leaving = null;
    },
  };
};
