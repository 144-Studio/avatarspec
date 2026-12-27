// The courtyard film's cuts. Each framing: when it starts, whose faces it is about (tools/worlds/framing.mjs checks that
// they can be seen), how many metres must fit across, and [position, target] at its start and its end.

export const SHOTS = [
  { at: 0, who: ['nova', 'echo'], across: 2.6, from: [[0, 1.22, 4.5], [0.25, 0.94, 0.87]], to: [[0.01, 1.22, 4.29], [0.25, 0.94, 0.87]] },
  { at: 3, who: ['echo'], also: ['nova'], across: 2.6, from: [[-1.71, 1.22, 4.07], [-0.23, 0.94, 0.75]], to: [[-1.62, 1.22, 3.88], [-0.23, 0.94, 0.75]] },
  { at: 5.2, who: ['scout'], also: ['nova'], across: 3.2, from: [[0.39, 1.22, 4.56], [-2, 0.94, 0.73]], to: [[0.93, 1.22, 4.48], [-1.32, 0.94, 0.88]] },
  { at: 7, who: ['nova', 'echo'], across: 2.6, from: [[-2.35, 1.22, 3.67], [-0.42, 0.94, 0.59]], to: [[-2.24, 1.22, 3.49], [-0.42, 0.94, 0.59]] },
  { at: 8.7, who: ['scout'], also: ['nova'], across: 2.6, from: [[0.28, 1.22, 4.18], [-1.2, 0.94, 0.86]], to: [[0.19, 1.22, 3.99], [-1.2, 0.94, 0.86]] },
  { at: 10.8, who: ['quill'], also: ['juniper'], across: 2.6, from: [[1.41, 1.22, 3.97], [2.65, 0.94, 0.55]], to: [[1.48, 1.22, 3.77], [2.65, 0.94, 0.55]] },
  { at: 13.1, who: ['juniper'], also: ['quill'], across: 2.6, from: [[5.06, 1.22, 3.84], [3.58, 0.94, 0.52]], to: [[4.97, 1.22, 3.65], [3.58, 0.94, 0.52]] },
  { at: 15.5, who: ['nova', 'echo', 'scout'], across: 3.6, from: [[0.36, 1.22, 5.87], [-0.69, 0.94, 0.96]], to: [[0.29, 1.22, 5.58], [-0.69, 0.94, 0.96]] },
  { at: 19.6, who: ['scout'], least: 4.6, also: ['nova', 'echo'], across: 4.9, from: [[0.7, 1.22, 7.61], [-1.17, 0.94, 1.1]], to: [[1.59, 1.22, 6.51], [-0.16, 0.94, 0.38]] },
  { at: 25, who: ['nova'], also: ['moss'], across: 2.6, from: [[-4, 1.22, 1.53], [-2.29, 0.94, -1.68]], to: [[-3.9, 1.22, 1.34], [-2.29, 0.94, -1.68]] },
  { at: 27.1, who: ['moss'], also: ['nova'], across: 2.6, from: [[-0.13, 1.22, 1.8], [-1.38, 0.94, -1.62]], to: [[-0.21, 1.22, 1.6], [-1.38, 0.94, -1.62]] },
  { at: 30, who: ['scout'], also: ['juniper'], across: 3.4, from: [[2.6, 1.22, 5.35], [-0.66, 0.94, 1.72]], to: [[2.4, 1.22, 5.13], [-0.66, 0.94, 1.72]] },
  { at: 32.3, who: ['juniper'], also: ['scout'], across: 3.6, from: [[-2.65, 1.22, 6.55], [-0.62, 0.94, 1.95]], to: [[-2.53, 1.22, 6.28], [-0.62, 0.94, 1.95]] },
  { at: 35, who: ['quill', 'echo'], across: 2.6, from: [[3.14, 1.22, 2.16], [3.14, 0.94, -1.48]], to: [[3.14, 1.22, 1.95], [3.14, 0.94, -1.48]] },
  { at: 39, who: ['nova', 'echo'], across: 5.6, from: [[0.15, 1.22, 6.34], [0.15, 0.94, -1.44]], to: [[-0.49, 1.22, 8.15], [-0.49, 0.94, 0.83]] },
  { at: 45.6, who: ['nova', 'echo'], across: 2.6, from: [[0, 1.22, 4.48], [0.25, 0.94, 0.85]], to: [[0.02, 1.22, 4.26], [0.25, 0.94, 0.85]] },
];

// The machine that needs two. A shot lasts for whole lines: no cut lands inside a sentence.
const from = (deg, far, x, z, y = 1.2, ty = 0.86) => [[x + Math.sin((deg * Math.PI) / 180) * far, y, z + Math.cos((deg * Math.PI) / 180) * far], [x, ty, z]];
export const LEVER_SHOTS = [
  { at: 0, who: ['nova'], also: ['moss'], across: [1.7, 2.9], from: from(8, 3.2, 1.5, -1.6, 1.2, 0.98), to: from(-2, 4.2, 2.35, -1.6) }, // a face first, then who is coming; the next one goes on from here, so nothing jumps as Moss cuts in
  { at: 7.18, who: ['nova', 'moss'], across: 2.9, from: from(-2, 4.2, 2.35, -1.6), to: from(-2, 3.9, 2.35, -1.6) },
  { at: 13.35, who: ['nova', 'moss'], across: 5, from: from(2, 6.6, 1.3, -1.6, 1.3, 0.8), to: from(2, 6.3, 1.25, -1.6, 1.3, 0.8) }, // the lamps run from the machine to the picture
  { at: 17.4, who: ['scout'], across: 1.9, from: from(6, 3.8, -0.3, -1.3, 1.15, 0.76), to: from(4, 5.6, -0.25, -1, 1.15, 0.66) },
  { at: 24.7, who: ['nova', 'scout', 'moss'], across: 3.5, from: from(2, 4.9, 0.75, -1.1), to: from(2, 4.7, 0.75, -1.1) },
  { at: 30.1, who: ['scout'], also: ['nova'], across: 2.4, from: from(4, 5.3, 0.1, -0.6, 1.2, 0.76), to: from(4, 5.6, 0.1, -0.6, 1.2, 0.68) }, // room below for the row of pictures,
];

/** On a phone: a long line has its speaker alone, turning the machine takes two, and the floor is left for the words. */
export const LEVER_UPRIGHT = [
  { at: 0, who: ['nova'], across: 1.3, from: from(8, 3.4, 1.35, -1.6, 1.15, 0.86), to: from(8, 3.9, 1.4, -1.6, 1.15, 0.84) },
  { at: 7.18, who: ['moss'], across: 1.5, from: from(-10, 4, 3.2, -1.6, 1.15, 0.8), to: from(-10, 4, 3.15, -1.6, 1.15, 0.8) },
  { at: 9.4, who: ['nova'], across: 1.4, from: from(20, 4, 1.35, -1.6, 1.15, 0.84), to: from(20, 4, 1.35, -1.6, 1.15, 0.84) },
  { at: 10.45, who: ['moss'], across: 1.4, from: from(-20, 4, 3.3, -1.6, 1.15, 0.84), to: from(-20, 4, 3.3, -1.6, 1.15, 0.84) },
  { at: 11.55, who: ['nova', 'moss'], across: 2.83, from: from(8, 8.6, 2.4, -1.6, 1.1, 1.5), to: from(8, 8.6, 2.4, -1.6, 1.1, 1.5) },
  { at: 15.3, who: ['scout'], across: 1.6, from: from(8, 4.6, -0.36, -1.3, 1.15, 0.72), to: from(5, 4.4, -0.45, -1, 1.15, 0.8) }, // the lamps reach the picture, and it wakes
  { at: 24.7, who: ['nova', 'scout'], across: 2.25, from: from(2, 7, 0.2, -1, 1.1, 1.22), to: from(2, 7, 0.2, -1, 1.1, 1.22) },
  { at: 28, who: ['moss'], across: 1.5, from: from(-8, 4, 2.02, -1, 1.15, 0.8), to: from(-8, 4, 2.02, -1, 1.15, 0.8) },
  { at: 29.8, who: ['scout'], across: 1.5, from: from(6, 4, -0.3, -0.6, 1.15, 0.6), to: from(6, 4, -0.3, -0.6, 1.15, 0.6) },
];

// `light` lifts the soft light on faces where the lamps leave them dark.
// `match` moves the camera of the drawn world sideways, in metres, so that the line cuts both mouths in half.
// `aside` puts the words beside somebody's feet, not over them.
// The street corner, which is also the sunny corner: both worlds are seen from here, so the line can cross any shot.
const eye = (deg, far, x, z) => from(deg, far, x, z, 1.6, 1.47);
export const CORNER_SHOTS = [
  { at: 0, who: [], light: 2, across: 4.8, from: from(5, 8, 0.1, -0.1, 1.5, 1.36), to: from(4, 7.4, 0.1, -0.1, 1.5, 1.36) },
  { at: 1.5, who: ['nova'], also: ['moss'], across: 1.9, from: eye(17, 3.04, -0.15, -0.2), to: eye(16, 2.89, -0.15, -0.2) },
  { at: 5.1, who: ['moss'], also: ['nova'], across: 1.9, from: eye(-19, 3.04, 0.05, -0.2), to: eye(-18, 2.92, 0.05, -0.2) },
  { at: 8.12, who: ['nova'], across: 1.3, from: eye(17, 1.95, -0.58, -0.2), to: eye(17, 1.92, -0.58, -0.2) },
  { at: 9.1, who: ['juniper'], light: 3, across: 1.4, from: eye(-56, 2, 1.265, 0.75), to: eye(-55, 1.94, 1.265, 0.75) },
  { at: 12.05, who: [], also: ['scout'], across: 1.9, from: from(38, 4.4, -2.5, 0.5, 1.5, 1.18), to: from(36, 3.8, -1.5, 0.5, 1.56, 1.32) }, // the fourth walks in
  { at: 14, who: ['scout'], also: ['nova'], across: 1.9, from: eye(36, 2.89, -1.15, 0.35), to: eye(35, 2.81, -1.15, 0.35) },
  { at: 16.05, who: ['moss'], across: 1.3, from: eye(-24, 1.94, 0.47, -0.17), to: eye(-24, 1.88, 0.47, -0.17) },
  { at: 19.2, who: ['nova'], also: ['moss'], across: 1.9, from: eye(4, 2.89, -0.15, -0.2), to: eye(3, 2.73, -0.15, -0.2) },
  { at: 23.1, who: ['moss', 'nova'], across: 2.3, from: from(-7, 3.02, -0.04, -0.2, 1.5, 1.24), to: from(-7, 2.96, -0.04, -0.2, 1.5, 1.24) },
  { at: 25.7, who: ['nova'], whole: true, aside: true, lens: 42, match: 0.055, light: 1.6, glow: 1, across: 1.9, from: from(-2, 2.7, -0.7, 1.5, 1.2, 0.84), to: from(-2, 2.65, -0.7, 1.5, 1.2, 0.84) }, // Nova steps up, the line comes and rests on them, from head to feet: half a person, half a block, in the same place
  { at: 29.27, who: ['juniper'], across: 1.6, from: from(-9, 3.3, 1.89, -0.93, 1.5, 1.16), to: from(-8, 3.2, 1.89, -0.93, 1.5, 1.16) },
  { at: 32.4, who: ['scout'], light: 5, across: 1.6, from: eye(12, 2.6, -3.82, 0.05), to: eye(12, 2.5, -3.82, 0.05) },
  { at: 35, who: [], light: 2, across: 4.8, from: from(1, 7, 0.05, -0.1, 1.5, 1.36), to: from(3, 8.6, 0.1, -0.1, 1.5, 1.36) },
];
// On a phone whoever talks is alone in the picture. Everybody together is for arriving and for leaving.
const one = (deg, x, z) => { const v = from(deg, 3.35, x, z, 1.5, 1.16); return { across: 1.05, from: v, to: v }; };
export const CORNER_UPRIGHT = [
  { at: 0, who: [], light: 2, across: 3.9, from: from(3, 7.6, 0, 0, 1.5, 0.9), to: from(3, 7.6, 0, 0, 1.5, 0.9) },
  { at: 1.5, who: ['nova'], ...one(16, -0.5, -0.2) },
  { at: 5.1, who: ['moss'], ...one(-18, 0.38, -0.2) },
  { at: 8.12, who: ['nova'], ...one(16, -0.5, -0.2) },
  { at: 9.1, who: ['juniper'], light: 3, ...one(-54, 1.2, 0.62) },
  { at: 12.05, who: [], also: ['scout'], across: 1.6, from: from(36, 5, -2.5, 0.5, 1.5, 1), to: from(36, 5, -1.4, 0.45, 1.5, 1) },
  { at: 14, who: ['scout'], ...one(34, -1.4, 0.6) },
  { at: 16.05, who: ['moss'], ...one(-22, 0.4, -0.2) },
  { at: 19.2, who: ['nova'], ...one(3, -0.52, -0.2) },
  { at: 23.1, who: ['moss'], ...one(-14, 0.42, -0.2) },
  { at: 25.7, who: ['nova'], whole: true, match: 0.03, across: 1.3, glow: 1, from: from(9, 4, -0.7, 1.5, 1.2, 0.7), to: from(9, 3.9, -0.7, 1.5, 1.2, 0.7) }, // the line comes
  { at: 29.27, who: ['juniper'], ...one(-14, 1.89, -0.93) },
  { at: 32.4, who: ['scout'], light: 5, ...one(12, -3.92, 0.05) },
  { at: 35, who: [], light: 2, across: 3.9, from: from(2, 7.6, -0.2, 0, 1.5, 0.9), to: from(3, 7.8, -0.2, 0, 1.5, 0.9) },
];

/**
 * Cameras for a scene nobody has planned, such as a live one: whoever talks and whoever they talk to, or everybody when
 * it goes quiet. Whoever talks is always in the picture. Otherwise a shot lasts at least `hold` seconds, and a cut waits
 * for the end of a line.
 */
export function followTalk(show, { hold = 4, quiet = 3, upright = false } = {}) {
  const lines = [...show.voice.utterances.values()].map((u) => ({ agent: u.agent, at: u.start / 1000, end: Math.min(u.end?.at / 1000 || Infinity, show.duration) })).sort((a, b) => a.at - b.at);
  const picture = (id, t) => show.header.cast.find((c) => c.agent === id)?.form === 'picture' && !show.last('scene.form', id, t);
  const apart = (a, b, t) => Math.hypot(show.poseAt(a, t).x - show.poseAt(b, t).x, show.poseAt(a, t).z - show.poseAt(b, t).z);
  const room = upright ? 1.6 : 2.6;
  const people = (t) => show.agents.filter((id) => !picture(id, t));
  const wide = (who, t) => who.some((a) => who.some((b) => apart(a, b, t) >= room));
  const cuts = [{ at: 0, who: people(0), wide: wide(people(0), 0) }];
  const cut = (at, who, must) => {
    const last = cuts.at(-1);
    if (who.slice().sort().join() === last.who.slice().sort().join()) return;
    const shot = { at, who, wide: wide(who, at) };
    if (at <= last.at + (upright && last.wide ? 2.5 : 0.5)) Object.assign(last, shot, { at: last.at });
    else if (must || at - last.at >= hold) cuts.push(shot);
  };
  const closest = (t) => { // on a phone, the two who stand closest once they have walked there
    const all = people(t);
    const pairs = all.flatMap((a, i) => all.slice(i + 1).map((b) => [a, b]));
    return pairs.sort((p, q) => apart(...p, t + 2) - apart(...q, t + 2))[0] || all;
  };
  const pair = (a, b, t) => (apart(a, b, t) < room ? [a, b] : [a]);
  lines.forEach((u, n) => {
    const at = Math.max(u.at - 0.1, 0);
    const to = show.events.find((e) => e.type === 'act.intent' && e.agent === u.agent && e.data.verb === 'say' && Math.abs(e.at / 1000 - u.at) < 0.06)?.data.target?.split(':')[1];
    const near = show.agents.filter((id) => id !== u.agent).sort((a, b) => apart(a, u.agent, at) - apart(b, u.agent, at))[0];
    const other = show.agents.includes(to) && to !== u.agent ? to : near;
    cut(at, pair(u.agent, other, at), !cuts.at(-1).who.includes(u.agent) || (upright && cuts.at(-1).wide));
    const next = lines[n + 1]?.at ?? show.duration;
    const calm = Math.max(u.end + 1, cuts.at(-1).at + hold); // nobody talks: show what they do
    if (next - calm > quiet) cut(calm, upright ? closest(calm) : people(calm), false);
  });
  // A shot fits its people wherever they walk while it lasts.
  return cuts.map(({ at, who }, n) => {
    const end = cuts[n + 1]?.at ?? show.duration;
    const p = [];
    for (let t = at; t <= end; t += 0.25) for (const id of who) p.push(show.poseAt(id, t));
    const [x0, x1] = [Math.min(...p.map((q) => q.x)), Math.max(...p.map((q) => q.x))];
    const [x, z] = [(x0 + x1) / 2, Math.max(...p.map((q) => q.z))];
    const across = Math.max(x1 - x0 + (upright ? 1 : 1.3), upright ? 1.7 : 2.9);
    // Somebody who talks with their back to us is filmed from the side they face.
    const { yaw } = show.poseAt(who[0], Math.min(at + 1, end));
    const side = who.length === 1 && Math.abs(yaw) > 0.7 ? ((yaw - Math.sign(yaw) * 0.6) * 180) / Math.PI : 0;
    const view = (deg, far) => from(deg, far, x, z, 1.18, upright ? 0.6 : 0.84);
    return { at, who, across, from: view(side + 3, upright ? 5 : 4.2), to: view(side - 1, upright ? 5 : 4) };
  });
}
