// Plays a performance on a stage: reads the file, moves the bodies, and keeps one clock for all of it. Sound follows
// this clock too. What a face does is worked out from the file and the time alone, so a jump lands on the same picture.

import { SETS, drawnTrack } from '../../voice/mouth.js';
import { hash, smoothstep } from './runtime/math.js';
import { planSpeech } from './runtime/speech.js';

const STUNG = 0.4; // seconds somebody cut off in a sad thought keeps that face, before they look at who did it

/** grip(object, slot, state) gives where a hand holds a thing. */
export function createPlayer(show, bodies, { objects = {}, spots = {} } = {}, grip = () => null) {
  const plans = new Map();
  const planOf = (u) => plans.get(u.id) || plans.set(u.id, planSpeech(u)).get(u.id);
  const tracks = new Map();
  const flat = new Set(Object.entries(show.header.cast || {}).filter(([, c]) => c.form === 'picture').map(([id]) => id)); // who starts as a picture

  const wound = show.events.find((e) => e.type === 'scene.event' && e.data.name === 'wound');
  const woken = (t) => (wound ? smoothstep(wound.at / 1000 + 0.1, wound.at / 1000 + 0.6, t) : flat.size ? 0 : 1);

  function drawnMouth(set, u, position) {
    const key = `${set} ${u.id}`;
    if (!tracks.has(key)) { const last = u.cues[u.cues.length - 1]; tracks.set(key, drawnTrack(u.cues, set, last ? { end: last.t + (last.d ?? 90) } : {})); }
    let shape = SETS[set].sil;
    for (const m of tracks.get(key)) { if (m.t > position) break; shape = m.shape; }
    return shape;
  }

  /** Listeners nod at the end of some of the things they are told. */
  function nodding(agent, t) {
    for (const u of show.voice.utterances.values()) {
      if (u.agent === agent || u.start / 1000 > t || t > u.start / 1000 + 12) continue;
      for (const [i, stop] of planOf(u).stops.entries()) {
        const since = t - u.start / 1000 - stop - 0.12;
        if (since < 0 || since > 0.7 || (u.end && u.start / 1000 + stop > u.end.at / 1000)) continue;
        if (hash(`${agent} ${u.id} ${i}`) % 3) return Math.sin((since / 0.7) * Math.PI * 2) * (1 - since / 0.7);
      }
    }
    return 0;
  }

  /** 0 to 1: taken aback, by an "Oh!" of their own until their last word, or by somebody else's until the end of the line. */
  function awe(agent, t) {
    let k = 0;
    for (const u of show.voice.utterances.values()) {
      const oh = u.words?.find((w) => /^(oh|ah|wow|whoa)!$/i.test(w.word));
      if (!oh) continue;
      const own = u.agent === agent;
      const from = (u.start + oh.t) / 1000 + (own ? -0.05 : -0.15); // the others see it coming, so nobody is still smiling at the "Oh!"
      const to = own ? (u.start + u.words.at(-1).t) / 1000 : (u.end?.at ?? Infinity) / 1000;
      k = Math.max(k, smoothstep(from, from + 0.18, t) * (1 - smoothstep(to, to + 0.3, t)));
    }
    return k;
  }

  /** Everything going on with one body at t, besides where it is. */
  function nowOf(agent, body, t) {
    const at = t * 1000;
    const s = show.voice.at(agent, at);
    const out = { state: s.state, time: t, calm, awe: awe(agent, t), soon: awe(agent, t + 0.6) };
    if (s.utterance && (!s.ended || at - s.ended.at < 1700)) {
      const cut = s.ended?.reason === 'interrupted' ? s.ended.heard / 1000 : null;
      const since = s.ended ? (at - s.ended.at) / 1000 : 0;
      if (s.talking || cut !== null) out.talk = planOf(s.utterance).at(s.position / 1000 + since, cut);
      if (cut !== null) {
        const stung = planOf(s.utterance).at(cut).feel.sad > 0.5 ? STUNG : 0;
        const turn = since - stung; // seconds since they looked up
        out.startle = smoothstep(0.04, 0.2, turn) * (1 - smoothstep(0.4, 1.1, turn));
        if (stung) {
          out.talk.feel = { glad: 0, sad: 1 - smoothstep(0, 0.2, turn) };
          out.glum = turn < 0.45; // the smile comes last
          if (turn < 0) out.gaze = show.poseAt(agent, s.ended.at / 1000 - 0.02).gaze;
        }
      }
    }
    out.feel = out.talk?.feel;
    if (s.state === 'listening') out.nod = nodding(agent, t);
    const hold = show.last('scene.hold', agent, t);
    if (hold?.data.on) out.grip = grip(hold.data.object, hold.data.slot, show.thingAt(hold.data.object, t));
    if (flat.has(agent)) {
      const form = show.last('scene.form', agent, t);
      out.form = form ? Math.min((at - form.at) / form.data.ms, 1) : 0;
      out.awake = woken(t);
    }
    if (body.set) {
      const rest = SETS[body.set].sil;
      out.shape = s.talking ? drawnMouth(body.set, s.utterance, s.position) : rest;
      if (out.shape === 'teeth' && out.feel?.glad > 0.5) out.shape = SETS[body.set].E; // bared teeth are not a smile
      if (out.shape === rest && !out.glum && (out.form ?? 1) > 0.3) out.shape = 'smile'; // out of the picture, a mouth at rest is a smile
    }
    return out;
  }

  let time = 0;
  const poses = new Map(show.agents.map((a) => [a, show.poseAt(a, 0)]));
  const listeners = new Set();
  let calm = false; // reduced motion: nobody walks; people fade out where they were and in where they go
  let walks = null;

  const FADE = 0.3;
  function findWalks() { // [start, end, when they go] of every walk, per person; for a few steps they stay in view as long as they can
    const found = new Map();
    for (const agent of bodies.keys()) {
      const list = [];
      let from = null;
      for (let t = 0; t <= show.duration; t += 0.05) {
        const p = show.poseAt(agent, t);
        const moving = Math.hypot(p.vx, p.vz) > 0.03;
        if (moving && from === null) from = t;
        if ((!moving || t + 0.05 > show.duration) && from !== null) { if (t - from > 0.4) { const a = show.poseAt(agent, from); list.push([from, t, Math.hypot(p.x - a.x, p.z - a.z) < 0.8 ? Math.max(t - 2 * FADE, from) : from]); } from = null; }
      }
      found.set(agent, list);
    }
    return found;
  }

  const shown = new Map(); // who stands at the end of which walk
  function stand(agent, body, pose) { // replaces a moving pose with the nearest resting one, and fades between them
    const walk = walks.get(agent).find(([a, b]) => time >= a && time <= b);
    const key = !walk ? `rest${walks.get(agent).filter(([, b]) => b < time).length}` : time < walk[2] + FADE ? `rest${walks.get(agent).indexOf(walk)}` : `rest${walks.get(agent).indexOf(walk) + 1}`;
    if (walk) {
      const { gaze } = pose;
      show.poseAt(agent, time < walk[2] + FADE ? walk[0] : walk[1], pose);
      Object.assign(pose, { gaze, vx: 0, vz: 0, yawRate: 0 });
      const left = time < walk[2] + FADE ? 1 - (time - walk[2]) / FADE : 1 - (walk[1] - time) / FADE;
      body.fade(Math.min(Math.max(left * 1.15 - 0.15, 0), 1)); // quite gone for a moment, also when frames are few: that is when they move
    } else body.fade(1);
    if (shown.get(agent) !== key) { shown.set(agent, key); body.reset(pose); }
  }

  const point = (target) => {
    if (!target) return null;
    const [kind, id] = target.split(':');
    if (kind === 'agent' && poses.has(id)) { const p = poses.get(id); const flatAt = bodies.get(id)?.picture; if (flatAt && !show.last('scene.form', id, time)) return { x: flatAt.x, y: flatAt.up, z: flatAt.z }; return { x: p.x, y: bodies.get(id)?.eyeHeight ?? 1.2, z: p.z }; }
    if (kind === 'obj' && objects[id]) return { x: objects[id].x, y: objects[id].y ?? 0.75, z: objects[id].z };
    if (kind === 'spot' && spots[id]) return { x: spots[id].x + Math.sin(spots[id].yaw || 0) * 2, y: 1.1, z: spots[id].z + Math.cos(spots[id].yaw || 0) * 2 };
    return null;
  };

  /** What a pointing hand points at. At a thing with handles, that is the handle on this one's side. */
  function about(agent, target) {
    const thing = target?.startsWith('obj:') && objects[target.slice(4)];
    if (!thing?.slots) return point(target);
    const p = poses.get(agent);
    const far = (s) => Math.hypot(s.x - p.x, s.z - p.z);
    const slot = thing.slots.reduce((best, s, i) => (far(s) < far(thing.slots[best]) ? i : best), 0);
    return grip(target.slice(4), slot, { angle: 0 }) || point(target);
  }

  function seek(t) {
    time = t;
    const note = show.events.filter((e) => e.type === 'scene.note' && e.at / 1000 <= t).pop();
    if (note) for (const fn of listeners) fn(note);
    for (const [agent, body] of bodies) { show.poseAt(agent, time, poses.get(agent)); body.reset(poses.get(agent)); }
    for (const [agent, body] of bodies) { // a jump into the middle of a gesture
      const g = show.last('scene.gesture', agent, t);
      if (g && t - g.at / 1000 < g.data.ms / 1000) body.gesture(g.data.name, g.data.ms / 1000, g.data.hand, t - g.at / 1000, t, about(agent, g.data.at));
    }
  }

  /** At the end of a recording that does not loop, time stops and the bodies go on living. */
  function advance(dt) {
    const from = time;
    time += dt;
    let events = show.between(from, time);
    if (time >= show.duration) {
      if (show.header.loops) { time -= show.duration; events = events.concat(show.between(-1, time)); } else time = show.duration;
    }
    for (const e of events) {
      const body = e.agent && bodies.get(e.agent);
      if (body && e.type === 'scene.gesture') body.gesture(e.data.name, e.data.ms / 1000, e.data.hand, 0, e.at / 1000, about(e.agent, e.data.at));
      for (const fn of listeners) fn(e);
    }
    const landings = [];
    for (const [agent, body] of bodies) { show.poseAt(agent, time, poses.get(agent)); if (calm) stand(agent, body, poses.get(agent)); }
    for (const [agent, body] of bodies) {
      const now = quietly(body, nowOf(agent, body, time));
      for (const l of body.update(poses.get(agent), point((now.gaze || poses.get(agent).gaze)?.target), dt, now)) landings.push({ agent, ...l });
    }
    return landings;
  }

  /** With reduced motion nobody leans out of a picture: it fades, and they fade in where they will stand. */
  function quietly(body, now) {
    if (!calm || now.form === undefined || now.form === 0 || now.form === 1) return now;
    body.fade(Math.max(Math.abs(now.form * 2 - 1) * 1.1 - 0.1, 0));
    return { ...now, form: now.form < 0.5 ? 0 : 1 };
  }

  function setCalm(on) {
    if (on === calm) return;
    calm = on;
    walks ||= findWalks();
    shown.clear();
    for (const [agent, body] of bodies) { show.poseAt(agent, time, poses.get(agent)); body.fade(1); body.reset(poses.get(agent)); }
  }

  return { advance, seek, setCalm, poses, point, show, planOf, get awake() { return woken(time); }, get ended() { return !show.header.loops && time >= show.duration; }, on: (fn) => listeners.add(fn), get time() { return time; } };
}
