// Plays a package's own clips (VRM Animation files, .vrma) on a VRM 1.0 body: each clip's motion, and the face its state
// or mood holds. For bodies something else already draws (demo/wall/toy.js): it takes over from that pose and gives it back
// without a snap. Under reduced motion a clip holds its first moment.

import * as THREE from './vendor/three.module.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { fetchModel } from './fetch-model.js';

const FADE = 0.2; // seconds from one pose to the next (SPEC.md §8.2 allows up to 200 ms)
const MAX = 200_000; // bytes: a clip is about 10 KB

/** A clip as functions of time: { seconds, bones: { name: (t) => Quaternion }, hips, face: { name: (t) => weight } }. */
async function load(url, integrity) {
  const manager = new THREE.LoadingManager();
  manager.setURLModifier(() => { throw new Error('the clip names a file outside itself'); });
  const { animations: [animation], parser } = await new GLTFLoader(manager).parseAsync(await fetchModel(url, { integrity, maxBytes: MAX }), '');
  const { humanoid, expressions } = parser.json.extensions?.VRMC_vrm_animation ?? {};
  if (!animation || !humanoid) throw new Error(`${url} is no VRM animation`);
  const track = async (node, kind) => {
    const { name } = await parser.getDependency('node', node);
    return animation.tracks.find((t) => t.name === `${name}.${kind}`)?.createInterpolant() ?? null;
  };
  const clip = { seconds: animation.duration, bones: {}, hips: null, face: {} };
  for (const [bone, { node }] of Object.entries(humanoid.humanBones)) {
    const turn = await track(node, 'quaternion');
    if (turn) clip.bones[bone] = (t) => new THREE.Quaternion().fromArray(turn.evaluate(t));
  }
  const move = await track(humanoid.humanBones.hips.node, 'position');
  if (move) clip.hips = (t) => new THREE.Vector3().fromArray(move.evaluate(t));
  for (const [name, { node }] of Object.entries(expressions?.preset ?? {})) {
    const weight = await track(node, 'position');
    if (weight) clip.face[name] = (t) => Math.max(0, Math.min(1, weight.evaluate(t)[0])); // the format keeps a weight in x
  }
  return clip;
}

/**
 * @param {string} base the package's folder
 * @param {{ integrity: Record<string, string>, body: { clips: Record<string, string>, expressions?: Record<string, [string, number][]> } }} manifest
 * @returns {{ show: (name: string | null, options?: { at?: () => number }) => Promise<void>, pose: (vrm: object, options: { reduced: boolean }) => void }}
 *   show() names a state or mood, or null to give the body back. With `at` the clip doesn't run by the clock: at() says which
 *   second of it shows, and the face stays the body's own, so a walk can keep pace with the floor. Call pose() after the body's own pose is set
 */
export function createClips(base, { integrity, body }) {
  const files = new Map();
  const get = (file) => {
    if (!files.has(file)) files.set(file, load(base + file, integrity[file] ?? '').catch((e) => { files.delete(file); throw e; }));
    return files.get(file);
  };
  let asked = 0;
  let playing = null; // { clip, face, at, own }: own is the caller's at()
  let from = null; // what was on screen when it changed
  let shown = null;
  let changed = -Infinity;
  let used = false;
  const now = () => performance.now() / 1000;

  return {
    /** Fetches a clip ahead of use. */
    async ready(name) { await get([body.clips[name]].flat()[0]); },
    async show(name, { at: own = null } = {}) {
      asked += 1;
      const me = asked;
      const file = name === null ? null : [body.clips[name]].flat()[0];
      const clip = file ? await get(file) : null;
      if (me !== asked) return; // something newer was chosen while it loaded
      playing = clip && { clip, face: body.expressions?.[name] ?? [], at: now(), own };
      from = shown;
      changed = now();
      used = true;
    },
    pose(vrm, { reduced }) {
      if (!used) return; // the body has only been its own
      const k = Math.min(1, (now() - changed) / FADE), ease = k * k * (3 - 2 * k), t = playing && !reduced ? (playing.own?.() ?? now() - playing.at) % playing.clip.seconds : 0;
      const next = { bones: {}, hips: null, face: {} };
      for (const bone of Object.keys(vrm.humanoid.humanBones)) {
        const node = vrm.humanoid.getNormalizedBoneNode(bone);
        const to = playing ? playing.clip.bones[bone]?.(t) ?? new THREE.Quaternion() : node.quaternion.clone();
        next.bones[bone] = from?.bones[bone] ? from.bones[bone].clone().slerp(to, ease) : to;
        node.quaternion.copy(next.bones[bone]);
      }
      const hips = vrm.humanoid.getNormalizedBoneNode('hips');
      const to = playing?.clip.hips?.(t) ?? hips.position.clone();
      next.hips = from ? from.hips.clone().lerp(to, ease) : to;
      hips.position.copy(next.hips);
      for (const name of Object.keys(vrm.expressionManager.expressionMap)) {
        const held = playing?.face.find(([n]) => n === name)?.[1] ?? 0, moving = reduced ? 0 : playing?.clip.face[name]?.(t) ?? 0;
        const own = playing && !playing.own ? Math.max(held, moving) : vrm.expressionManager.getValue(name) ?? 0;
        next.face[name] = from ? from.face[name] + (own - from.face[name]) * ease : own;
        vrm.expressionManager.setValue(name, next.face[name]);
      }
      shown = next;
    },
  };
}
