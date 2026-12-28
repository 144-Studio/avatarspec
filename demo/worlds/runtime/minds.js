// Three sources of behaviour behind one interface. A mind gets messages (`act.offer`, `act.percept`, `act.result`)
// and sends intents. It never sees a bone, a frame or a renderer, and a body keeps living without one.
//
//   mind.tick(world, id)   called once per world step
//
// - scripted(): a generator that yields what to wait for
// - replayed(): a recorded performance's intents, sent again at the same times
// - bridged():  a socket-like channel to an outside mind (local use only; see tools/worlds/bridge.mjs)

/**
 * A scripted mind. The script is a generator function: `yield 1.5` waits seconds, `yield intentId` waits until that
 * intent ends, `yield () => bool` waits until something is true. `heard(agent, n)` is true once this body has heard that
 * agent n times, and `happened(name)` once something with that name has happened to a thing nearby.
 */
export function scripted(script) {
  let run = null;
  let wait = null;
  const ended = new Map();
  const news = [];
  const heard = (agent, n = 1) => () => news.filter((p) => p.kind === 'heard' && p.agent === agent).length >= n;
  const happened = (name) => () => news.some((p) => p.kind === 'event' && p.name === name);
  return {
    tick(world, id) {
      for (const m of world.take(id)) {
        if (m.type === 'act.percept') news.push(m.data);
        else if (m.type === 'act.result' && !['accepted', 'running'].includes(m.data.status)) ended.set(m.data.id, m.data);
      }
      const act = (verb, target, args) => world.intend(id, { verb, ...(target ? { target } : {}), ...(args ? { args } : {}) });
      if (!run) run = script({ act, world, id, heard, happened, results: ended });
      for (let guard = 0; guard < 50; guard += 1) {
        if (typeof wait === 'number' && world.time < wait) return;
        if (typeof wait === 'string' && !ended.has(wait)) return;
        if (typeof wait === 'function' && !wait()) return;
        const { value, done } = run.next(typeof wait === 'string' ? ended.get(wait) : undefined);
        if (done) { wait = Infinity; return; }
        wait = typeof value === 'number' ? world.time + value : value;
      }
    },
  };
}

/** Sends a recording's intents to a live world again. (Playing back poses needs no mind: see performance.js.) */
export function replayed(performance, agent) {
  const intents = performance.events.filter((e) => e.type === 'act.intent' && e.agent === agent);
  let next = 0;
  return {
    tick(world, id) {
      world.take(id);
      while (next < intents.length && intents[next].at / 1000 <= world.time) { world.intend(id, intents[next].data); next += 1; }
    },
  };
}

const NAME = /^[a-z0-9_-]{1,40}$/i;
const TARGET = /^((agent|obj|spot):)?[a-z0-9_-]{1,40}$/i;

/** What an outside mind sent, cut down to what the world understands. Returns null if it makes no sense. */
export function cleanIntent(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const number = (v, low, high) => (Number.isFinite(v) ? Math.min(Math.max(v, low), high) : undefined);
  const target = (v) => (typeof v === 'string' && TARGET.test(v) ? v : v && Number.isFinite(v.x) && Number.isFinite(v.z) ? { x: v.x, z: v.z } : undefined);
  const out = {};
  for (const key of ['id', 'cancel', 'verb']) if (typeof raw[key] === 'string' && NAME.test(raw[key])) out[key] = raw[key];
  if (typeof raw.offer === 'string' && raw.offer.length < 90) out.offer = raw.offer;
  if (raw.target !== undefined && raw.target !== null) { out.target = target(raw.target); if (!out.target) return null; }
  const a = raw.args && typeof raw.args === 'object' ? raw.args : {};
  const args = { distance: number(a.distance, 0.9, 3), speed: number(a.speed, 0.4, 1.3), wait: number(a.wait, 0, 15), look: target(a.look), turn: typeof a.turn === 'boolean' ? a.turn : undefined, hand: a.hand === 'left' ? 'left' : undefined, at: target(a.at),
    text: typeof a.text === 'string' ? a.text.replace(/[\p{Cc}\p{Cf}]/gu, ' ').slice(0, 400) : undefined, interrupt: a.interrupt === true ? true : undefined };
  for (const key of Object.keys(args)) if (args[key] === undefined) delete args[key];
  if (Object.keys(args).length) out.args = args;
  return out.verb || out.offer || out.cancel ? out : null;
}

/** Where everybody is, as someone standing there would put it: nearest first. */
export function around(world, id) {
  const self = world.bodies.get(id);
  const spotOf = (b) => Object.entries(world.place.spots).filter(([, s]) => !s.hidden).map(([name, s]) => [Math.hypot(s.x - b.x, s.z - b.z), name]).sort((a, b2) => a[0] - b2[0])[0];
  const place = (b) => { const thing = [...(world.objects?.values() || [])].find((o) => o.slotOf(b)); if (thing) return { at: `obj:${thing.id}`, ...(b.using ? { holding: true } : {}) }; const [far, name] = spotOf(b); return far < 1.5 ? { at: `spot:${name}` } : {}; };
  const others = [...world.bodies.values()].filter((o) => o !== self).map((o) => ({
    agent: o.id, metres: Number(Math.hypot(o.x - self.x, o.z - self.z).toFixed(1)), ...place(o), walking: o.speed > 0.05, ...(o.look ? { looking: o.look } : {}),
  }));
  return { self: place(self), others: others.sort((a, b) => a.metres - b.metres) };
}

/** Lets an outside mind drive a body through `channel`: { send(message), onmessage }. */
const OPEN = 0.6; // radians away from the audience, at most, while talking

export function bridged(channel, { every = 1 } = {}) {
  const incoming = [];
  let known = '';
  let checked = -Infinity;
  const near = new Set();
  const seen = new Map();
  channel.onmessage = (message) => {
    const intent = message?.type === 'act.intent' ? cleanIntent(message.data) : null;
    if (!intent || incoming.length >= 16) return false;
    incoming.push(intent);
    return true;
  };
  const comingFor = (other, id) => [...other.running.values()].some((i) => (i.verb === 'go-to' || i.verb === 'follow') && i.target === `agent:${id}`);
  /** Things a person standing there would notice: somebody comes close or leaves, somebody close makes a gesture. */
  function notice(world, id) {
    const self = world.bodies.get(id);
    for (const other of world.bodies.values()) {
      if (other === self) continue;
      const far = Math.hypot(other.x - self.x, other.z - self.z);
      if (far < 2 && !near.has(other.id)) { near.add(other.id); world.percept(id, { kind: 'near', agent: other.id, ...(comingFor(other, id) ? { came: true } : {}) }); }
      if (far > 2.6 && near.delete(other.id)) world.percept(id, { kind: 'left', agent: other.id });
      if (other.gesture && other.gesture.at !== seen.get(other.id)) {
        seen.set(other.id, other.gesture.at);
        if (far < 4) world.percept(id, { kind: 'gesture', agent: other.id, name: other.gesture.name, ...(typeof other.look === 'string' ? { toward: other.look } : {}) });
      }
    }
  }
  return {
    tick(world, id) {
      notice(world, id);
      for (const message of world.take(id)) channel.send({ agent: id, ...message });
      if (world.time - checked >= every) {
        checked = world.time;
        const offers = world.offers(id);
        const key = offers.map((o) => o.id).join();
        if (key !== known) { known = key; channel.send({ agent: id, type: 'act.offer', data: offers }); }
      }
      for (const intent of incoming.splice(0, 4)) { // a flood of intents cannot stall the world
        const { verb, target, args, id: ref, cancel, offer } = intent;
        const picked = offer ? world.offers(id).find((o) => o.id === offer) : null;
        const self = world.bodies.get(id);
        if (verb === 'say' && self.form === 'body' && !self.path && Math.abs(self.yaw) > OPEN) self.goalYaw = Math.sign(self.yaw) * OPEN; // like an actor: whoever talks lets the audience see their face
        world.intend(id, { ...(ref ? { id: ref } : {}), ...(cancel ? { cancel } : {}), verb: picked?.verb ?? verb, target: picked?.target ?? target, args });
      }
    },
  };
}
