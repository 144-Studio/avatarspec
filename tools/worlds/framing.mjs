// Can you see the people a shot is about? Works out, without drawing anything, how far each face is turned from the
// camera, who stands in front of it, and whether it is in the picture. Also looks for a better place for a camera.
//
//   node tools/worlds/framing.mjs            every shot, person by person
//   node tools/worlds/framing.mjs propose    a camera for every shot, to copy into demo/worlds/cuts.js and then look at

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEVER_SHOTS, LEVER_UPRIGHT, SHOTS } from '../../demo/worlds/cuts.js';
import { openPerformance } from '../../demo/worlds/runtime/performance.js';
import { HEAD, angleDelta, clamp } from '../../demo/worlds/runtime/math.js';
import { createCamera } from '../../demo/worlds/shots.js';

const WIDTH = 0.3; // half a head, metres
const FACE = 1.2; // how high it is
const TALL = 0.48; // a face from brow to chin, metres

/** A camera with only the parts shots.js moves. */
const eye = (aspect) => {
  const c = { aspect, fov: 26, at: [0, 0, 0], to: [0, 0, 0] };
  return Object.assign(c, { position: { fromArray: (p) => { c.at = p; } }, lookAt: (...p) => { c.to = p; }, updateProjectionMatrix() {}, updateMatrixWorld() {} });
};

/** Where everybody is in this camera's picture at `t`: across and up from -1 to 1, how far away, and how much the face is turned from us. */
export function picture(show, camera, t) {
  const [cx, cy, cz] = camera.at;
  const [tx, ty, tz] = camera.to;
  const look = Math.atan2(tx - cx, tz - cz);
  const slope = (ty - cy) / Math.hypot(tx - cx, tz - cz);
  const tall = Math.tan((camera.fov * Math.PI) / 360);
  const poses = new Map(show.agents.map((a) => [a, { ...show.poseAt(a, t) }]));
  return new Map([...poses].map(([id, p]) => {
    const dx = p.x - cx;
    const dz = p.z - cz;
    const deep = dx * Math.sin(look) + dz * Math.cos(look);
    const across = -(dx * Math.cos(look) - dz * Math.sin(look)); // yaw grows to the left of a camera looking along it
    const seen = poses.get(p.gaze?.target?.split(':')[1]);
    let turn = seen ? angleDelta(p.yaw, Math.atan2(seen.x - p.x, seen.z - p.z)) : 0;
    if (Math.abs(turn) > HEAD.behind) turn = 0;
    const head = p.yaw + clamp(turn, -HEAD.most, HEAD.most) * HEAD.share;
    return [id, { x: across / (deep * tall * camera.aspect), y: (FACE - cy - slope * deep) / (deep * tall), deep, half: WIDTH / (deep * tall * camera.aspect), away: Math.abs(angleDelta(head, Math.atan2(cx - p.x, cz - p.z))) }];
  }));
}

/** Somebody so near the camera that they are a blur of colour across the picture. */
const inLens = (p) => p.deep > 0.1 && p.deep < 2.1 && Math.abs(p.x) - p.half < 1.05;

/** How much of `id`'s head is hidden by somebody nearer, 0 to 1. */
export function hidden(seen, id) {
  const me = seen.get(id);
  let most = 0;
  for (const [other, o] of seen) {
    if (other === id || o.deep > me.deep || o.deep < 0.2) continue;
    most = Math.max(most, Math.min(me.x + me.half, o.x + o.half) - Math.max(me.x - me.half, o.x - o.half));
  }
  return clamp(most / (me.half * 2), 0, 1);
}

/** Every shot, sampled: { at, id, away (median radians), hidden (share of the time a third or more is covered), out (share out of the picture), lens (share with a passer-by right in front of the camera) }. */
export function measure(show, shots, { aspect = 16 / 9, every = 0.2 } = {}) {
  const camera = eye(aspect);
  const aim = createCamera(shots, show.duration);
  const rows = [];
  shots.forEach((shot, i) => {
    const end = shots[i + 1]?.at ?? show.duration;
    const each = new Map(shot.who.map((id) => [id, { away: [], hidden: 0, out: 0, lens: 0, n: 0 }]));
    for (let t = shot.at + 0.05; t < end; t += every) {
      aim(camera, t);
      const seen = picture(show, camera, t);
      for (const [id, r] of each) {
        const p = seen.get(id);
        r.n += 1;
        if ([...seen].some(([other, o]) => !shot.who.includes(other) && inLens(o))) r.lens += 1;
        r.away.push(p.away);
        if (hidden(seen, id) > 0.33) r.hidden += 1;
        if (p.deep < 0.5 || Math.abs(p.x) + p.half > 1 || Math.abs(p.y) > 0.9) r.out += 1;
      }
    }
    for (const [id, r] of each) rows.push({ at: shot.at, id, away: r.away.sort((a, b) => a - b)[r.away.length >> 1], hidden: r.hidden / r.n, out: r.out / r.n, lens: r.lens / r.n });
  });
  return rows;
}

/**
 * Whoever talks, all the way through every line: { id, at, away (most, radians), hidden (most, 0 to 1), out, pixels (least, face height),
 * cut: a camera change inside the line }. size is the picture's, in CSS pixels.
 */
export function speakers(show, shots, { size = [1280, 720], upright = null, every = 0.1 } = {}) {
  const camera = eye(size[0] / size[1]);
  const aim = createCamera(shots, show.duration, upright);
  const used = upright && camera.aspect < 0.8 ? upright : shots;
  return [...show.voice.utterances.values()].map((u) => {
    const [from, to] = [u.start / 1000 + 0.05, u.end.at / 1000 - 0.05]; // a cut may fall on the change of speaker itself
    const row = { id: u.agent, at: from, away: 0, hidden: 0, out: false, pixels: Infinity, cut: used.find((s) => s.at > from && s.at < to)?.at ?? null };
    for (let t = from; t < to; t += every) {
      aim(camera, t);
      const seen = picture(show, camera, t);
      const p = seen.get(u.agent);
      row.away = Math.max(row.away, p.away);
      row.hidden = Math.max(row.hidden, hidden(seen, u.agent));
      row.out ||= p.deep < 0.5 || Math.abs(p.x) + p.half > 1 || Math.abs(p.y) > 0.9;
      row.pixels = Math.min(row.pixels, (TALL / (2 * p.deep * Math.tan((camera.fov * Math.PI) / 360))) * size[1]);
    }
    return row;
  });
}

/** Tries cameras all along the audience's side and keeps the one that shows the faces best. */
export function propose(show, shot, end) {
  const times = [0.03, 0.2, 0.35, 0.5, 0.65, 0.8, 0.9, 0.98].map((k) => shot.at + (end - shot.at) * k);
  const middle = (t) => { const p = shot.who.concat(shot.also || []).map((id) => show.poseAt(id, t)).map(({ x, z }) => [x, z]); return [0, 1].map((a) => (Math.min(...p.map((v) => v[a])) + Math.max(...p.map((v) => v[a]))) / 2); };
  let best = null;
  for (let deg = -44; deg <= 44; deg += 4) for (const across of [2.9, 3.2, 3.6, 4, 4.6, 5.4, 6.2].filter((v) => v >= (shot.least || 0))) for (const slide of [-0.5, -0.25, 0, 0.25, 0.5]) {
    const a = (deg * Math.PI) / 180;
    const far = across / (2 * Math.tan((26 * Math.PI) / 360) * (16 / 9));
    const place = (t, k) => { const [x, z] = middle(t); const target = [x + slide * Math.cos(a), 0.94, z - slide * Math.sin(a)]; return [[target[0] + Math.sin(a) * far * k, 1.22, target[2] + Math.cos(a) * far * k], target]; };
    const one = { ...shot, across: across * 0.9, from: place(times[0], 1.03), to: place(times[7], 0.97) };
    const camera = eye(16 / 9);
    const aim = createCamera([{ ...one, at: 0 }], end - shot.at);
    let bad = Math.abs(deg) * 0.004 + across * 0.16;
    for (const t of times) {
      aim(camera, t - shot.at);
      const seen = picture(show, camera, t);
      for (const [id, p] of seen) {
        const mine = shot.who.includes(id);
        const cover = p.deep > 0.2 ? hidden(seen, id) : 0;
        const edge = Math.abs(Math.abs(p.x) - 1) < p.half * 1.2; // cut in half by the frame
        if (mine) bad += Math.max(p.away - 0.5, 0) ** 2 * 1.4 + cover * 4 + (Math.abs(p.x) + p.half > 0.94 ? 5 : 0);
        else if (Math.abs(p.x) < 1.1) bad += cover * 0.35 + (edge ? 0.35 : 0) + (inLens(p) ? 6 : 0);
        if (!mine) for (const w of shot.who) { // a head right behind the one we should look at
          const f = seen.get(w);
          if (p.deep > f.deep && p.deep < f.deep + 5) bad += Math.max(Math.min(f.x + f.half, p.x + p.half) - Math.max(f.x - f.half, p.x - p.half), 0) * 6;
        }
      }
    }
    if (!best || bad < best.bad) best = { bad, deg, one };
  }
  const n = (v) => `[${v.map((p) => `[${p.map((q) => Number(q.toFixed(2))).join(', ')}]`).join(', ')}]`;
  return { bad: best.bad, shot: best.one, text: `  { at: ${shot.at}, who: [${shot.who.map((w) => `'${w}'`).join(', ')}], ${shot.least ? `least: ${shot.least}, ` : ''}across: ${best.one.across.toFixed(1)}, from: ${n(best.one.from)}, to: ${n(best.one.to)} }, // ${best.deg}°` };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const show = openPerformance(readFileSync(new URL('../../demo/worlds/performances/courtyard-walk.ndjson', import.meta.url), 'utf8'));
  let shots = SHOTS;
  if (process.argv[2] === 'propose') {
    const found = SHOTS.map((s, i) => propose(show, s, SHOTS[i + 1]?.at ?? show.duration));
    console.log(found.map((f) => f.text).join('\n'));
    shots = found.map((f) => f.shot);
  }
  const degrees = (r) => `${String(Math.round((r * 180) / Math.PI)).padStart(3)}°`;
  const lever = openPerformance(readFileSync(new URL('../../demo/worlds/performances/lever.ndjson', import.meta.url), 'utf8'));
  for (const size of [[1280, 720], [390, 844]]) {
    console.log(`\nwho talks in the lever scene, at ${size.join(' by ')}`);
    for (const r of speakers(lever, LEVER_SHOTS, { size, upright: LEVER_UPRIGHT })) console.log(`${r.at.toFixed(1).padStart(5)} s  ${r.id.padEnd(8)} turned ${degrees(r.away)}  hidden ${Math.round(r.hidden * 100)}%  ${r.out ? 'OUT  ' : ''}${Math.round(r.pixels)} px${r.cut ? `  CUT at ${r.cut}` : ''}`);
  }
  console.log('\nthe walk');
  for (const r of measure(show, shots)) console.log(`${r.at.toFixed(1).padStart(5)} s  ${r.id.padEnd(8)} turned ${String(Math.round((r.away * 180) / Math.PI)).padStart(3)}°  hidden ${Math.round(r.hidden * 100)}%  out ${Math.round(r.out * 100)}%  lens ${Math.round(r.lens * 100)}%`);
}
