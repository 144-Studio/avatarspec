// "Walk around": the button that puts the visitor in a world, and everything that follows from it on the page. The keys
// and the stick are ../steer.js; where the body goes and where the camera stands is visitor.js. The recording plays on
// around the visitor, and the same button, or Escape, goes back to watching it.

import { steer } from '../steer.js';
import { createWorld } from './runtime/world.js';
import { createChase, createVisitor, findRoom, nearest, quicken } from './visitor.js';

const WAVE = 1.6; // seconds a wave lasts
const WAVE_BACK = 0.45; // seconds until the one waved at answers
const REACH = 3; // metres a wave carries

/**
 * Everybody solid in the recording right now, for the visitor to keep clear of: [{ id, name, x, z, busy }]. Somebody
 * who is still a picture is not in the way; somebody walking, holding on to something or in the middle of a gesture is
 * too busy to wave back.
 */
export function company(show, player) {
  const cast = show.header.cast || {};
  return () => show.agents.filter((id) => cast[id]?.form !== 'picture' || show.last('scene.form', id, player.time)).map((id) => {
    const p = player.poses.get(id);
    const g = show.last('scene.gesture', id, player.time);
    const form = show.last('scene.form', id, player.time);
    const busy = Math.hypot(p.vx, p.vz) > 0.05 || Boolean(show.last('scene.hold', id, player.time)?.data.on)
      || Boolean(g && player.time * 1000 < g.at + g.data.ms) || Boolean(form && player.time * 1000 < form.at + form.data.ms);
    return { id, name: cast[id]?.name || id, x: p.x, z: p.z, busy };
  });
}

/**
 * @param {object} o
 * @param {object} o.place the place, as runtime/world.js takes it
 * @param {{ x: number, z: number, yaw?: number }[]} o.starts where the visitor would like to come in, best first
 * @param {() => Promise<object[]>} o.make builds the visitor's bodies, one for each stage, the first time they are needed
 * @param {() => object[]} o.others see company()
 * @param {() => boolean} o.calm reduced motion
 * @param {() => boolean} o.playing is the recording running: only then can anybody wave back
 * @param {(id: string, seconds: number) => void} o.answer somebody in the recording waves
 * @param {(landings: object[]) => void} [o.steps] the visitor's feet, for sound
 * @param {() => void} [o.onchange] walking began or ended
 * @param {object} [o.chase] the camera, see CHASE in visitor.js
 */
export function createStroll({ place, starts, make, others, calm, playing, answer, steps = () => {}, onchange = () => {}, chase: lens = {} }) {
  const world = document.getElementById('world');
  const button = document.getElementById('walk');
  const pad = document.getElementById('pad');
  const keys = document.getElementById('keys');
  const said = document.getElementById('walked');
  const { gap } = createWorld(place);
  const front = (place.front ?? 0) + Math.PI; // the audience looks into the place
  let shapes = null; // the visitor's bodies
  let body = null;
  let chase = null;
  let hands = null; // steer.js, while walking
  let active = false;
  let busy = false;
  let clock = 0;
  let reply = null; // { id, name, at }: who waves back, and when
  const off = new AbortController();

  const say = (text) => { said.textContent = text; };
  const show = (on) => { for (const s of shapes || []) s.group.visible = on; };

  function wave() {
    if (!active) return;
    for (const s of shapes) s.gesture('wave', WAVE, undefined, 0, clock);
    const near = nearest(body, others().filter((o) => !o.busy), REACH);
    reply = near && playing() ? { id: near.id, name: near.name, at: clock + WAVE_BACK } : null;
    say(reply ? `You wave at ${near.name}.` : 'You wave.');
  }

  async function enter() {
    if (active || busy) return;
    busy = true;
    button.setAttribute('aria-busy', 'true');
    try {
      shapes ||= await make();
    } catch (error) {
      console.error(error);
      say('Walking is not working here right now.');
      return;
    } finally {
      busy = false;
      button.removeAttribute('aria-busy');
    }
    if (off.signal.aborted) return; // the scene stopped meanwhile
    const now = others();
    const here = body && findRoom(place, gap, now, [body]) === body ? body : findRoom(place, gap, now, starts);
    if (!here) { say('There is no room to walk right now.'); return; }
    body ||= createVisitor(place, gap, here);
    body.put({ x: here.x, z: here.z, yaw: here === body ? body.yaw : here.yaw ?? front });
    chase = createChase(body, { front, ...lens });
    for (const s of shapes) s.reset(body);
    show(true);
    active = true;
    hands = steer(world, { onchange() {}, actions: { KeyE: wave }, stick: document.getElementById('stick') });
    world.classList.add('walking');
    pad.hidden = false;
    keys.hidden = false;
    button.textContent = 'Stop walking';
    say(`You are in the scene. ${keys.innerText.trim()}`); // read out once; the line itself stays in sight
    world.focus({ preventScroll: true }); // the keys count from here on
    onchange();
  }

  function leave() {
    if (!active) return;
    const held = world.contains(document.activeElement);
    active = false;
    hands.destroy();
    hands = null;
    reply = null;
    show(false);
    world.classList.remove('walking');
    pad.hidden = true;
    keys.hidden = true;
    button.textContent = 'Walk around';
    say('You are watching again.');
    if (held) button.focus({ preventScroll: true });
    onchange();
  }

  return {
    /** The scene is ready: the button works from here on. Not before, so a scene that has to start again leaves nothing behind. */
    open() {
      button.disabled = false;
      button.addEventListener('click', () => (active ? leave() : enter()), { signal: off.signal });
      document.getElementById('wave').addEventListener('click', () => { wave(); world.focus({ preventScroll: true }); }, { signal: off.signal });
      world.addEventListener('keydown', (e) => { if (e.key === 'Escape' && active) { e.preventDefault(); leave(); } }, { signal: off.signal });
    },
    get active() { return active; },
    get body() { return body; },
    get shapes() { return shapes; },
    get way() { return hands?.way; },
    enter, leave, wave,
    /** For good: the scene has stopped. */
    stop() { leave(); off.abort(); button.disabled = true; },
    /**
     * Once a drawn frame, whether or not the recording is paused. Moves the visitor and returns where the camera
     * stands: { position, target, fov }, or null while nobody is walking.
     */
    frame(dt, aspect) {
      if (!active) return null;
      clock += dt;
      const still = calm();
      const now = others();
      body.update(dt, hands.way, chase.heading, now);
      const shot = chase.update(dt, { calm: still, aspect });
      const moving = Math.hypot(body.vx, body.vz) > 0.02 || Math.abs(body.yawRate) > 0.05;
      // With reduced motion nobody walks: the body stands, and goes where it is sent without a step.
      const pose = still ? { x: body.x, z: body.z, yaw: body.yaw, vx: 0, vz: 0, yawRate: 0 } : body;
      const friend = moving ? null : nearest(body, now, REACH);
      for (const s of shapes) {
        if (still && moving) s.reset(pose);
        quicken(s.gait, Math.hypot(pose.vx, pose.vz));
        const landed = s.update(pose, friend && { x: friend.x, y: s.eyeHeight, z: friend.z }, dt, { state: 'idle', time: clock, calm: still });
        if (s === shapes[0]) steps(landed.map((l) => ({ ...l, speed: Math.min(l.speed ?? 0.5, 1) })));
      }
      if (reply && clock >= reply.at) {
        if (playing() && !others().find((o) => o.id === reply.id)?.busy) { answer(reply.id, WAVE); say(`${reply.name} waves back.`); }
        reply = null;
      }
      return shot;
    },
  };
}
