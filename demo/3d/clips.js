// Reads clips.json, the source of the package's VRM Animation files (its $comment describes the format). Pure
// functions, no library and no clock: the same clip and time always give the same result, so the demo, the
// fallback renderer and the exporter agree.

export const VOWELS = ['aa', 'ih', 'ou', 'ee', 'oh'];
const AXIS = { x: 0, y: 1, z: 2 };
const BLINK_SECONDS = 0.16;

const wave = (m, phase) => {
  const a = 2 * Math.PI * m.cycles * phase;
  return m.wave === 'hump' ? m.amp * (0.5 - 0.5 * Math.cos(a)) : m.amp * Math.sin(a);
};

/** The source of the file that body.clips names, e.g. clipFor(body, clips, 'locomotion.walk') for walk.vrma. */
export function clipFor(body, data, name) {
  if (!Object.hasOwn(body.clips, name)) return null;
  const clip = [].concat(body.clips[name])[0].replace(/\.vrma$/, '');
  return Object.hasOwn(data.clips, clip) ? data.clips[clip] : null;
}

/** The held pose of a clip over rest: { bone: [x, y, z] }. */
export function poseOf(data, clip) {
  const out = Object.fromEntries(Object.entries(data.rest).map(([b, r]) => [b, [...r]]));
  for (const [b, r] of Object.entries(clip.pose)) out[b] = [...r];
  return out;
}

/** The motion of a clip at t seconds: added rotations per bone, blink 0-1, the open vowel or null, and lift. */
export function motionAt(clip, t) {
  const s = clip.loop ? t % clip.seconds : Math.min(t, clip.seconds);
  const phase = s / clip.seconds;
  const bones = {};
  for (const m of clip.motion) (bones[m.bone] ||= [0, 0, 0])[AXIS[m.axis]] += wave(m, phase);
  let blink = 0;
  for (const at of clip.blink || []) blink = Math.max(blink, 1 - Math.abs((s - at) / (BLINK_SECONDS / 2) - 1));
  const steps = clip.mouth ? clip.mouth.steps : [null];
  const mouth = steps[Math.min(steps.length - 1, Math.floor(phase * steps.length + 1e-6))];
  return { bones, blink, mouth, mouthWeight: clip.mouth ? clip.mouth.weight : 0, lift: clip.lift ? wave(clip.lift, phase) : 0 };
}
