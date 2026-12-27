// A picture frame somebody can climb out of. What of them is still behind the paper has to be seen through the frame, and
// nowhere else. So every point behind the paper is moved toward the eye until it lies just in front of it, thin as a
// relief: from where we look nothing changes, but the paper no longer hides it. What lands outside the frame is left out.

import * as THREE from '../../vendor/three.webgpu.js';
import { modelWorldMatrix, modelWorldMatrixInverse, positionLocal, positionWorld, uniform, varying, vec4 } from '../../vendor/three.tsl.js';

const THICK = 0.025; // how deep the relief is, for somebody up to DEEP metres behind the paper
const DEEP = 1.6;
const IDLE = -1e3; // nobody is ever behind this

/** `picture` is { x, z, up, size }. The paper itself is 3 cm in front of z. */
export function createOpening({ x, z, up, size }) {
  const plane = uniform(IDLE); // where the relief ends and the real body begins
  const lean = uniform(0); // the frame rocks about its feet
  const eye = uniform(new THREE.Vector3(0, 1.2, 10));
  const ahead = uniform(0); // metres the drawn face is drawn toward the eye
  const half = size / 2 + 0.01;
  const seen = positionWorld.x.sub(x).abs().lessThan(half).and(positionWorld.y.sub(up).abs().lessThan(half));
  return {
    front: z + 0.058,
    /**
     * Makes a material part of whoever climbs out. `lift` brings it in front of what it lies on. A head is a few large
     * triangles and the face on it many small ones, so while they pass through the paper the head would cut through the
     * face. So the face is also brought toward the eye, which nobody can see from there.
     */
    through(material, lift = 0) {
      const world = modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz;
      const behind = plane.add(world.y.mul(lean)).sub(world.z);
      const to = plane.sub(behind.sub(lift).mul(THICK / DEEP));
      const way = world.sub(eye);
      const flat = eye.add(way.mul(to.add(eye.y.mul(lean)).sub(eye.z).div(way.z.sub(way.y.mul(lean)))));
      const inside = behind.greaterThan(0);
      const depth = varying(behind);
      const there = inside.select(flat, world);
      material.positionNode = lift
        ? plane.lessThan(IDLE / 2).select(positionLocal, modelWorldMatrixInverse.mul(vec4(there.add(eye.sub(there).normalize().mul(ahead)), 1)).xyz)
        : inside.select(modelWorldMatrixInverse.mul(vec4(flat, 1)).xyz, positionLocal);
      material.maskNode = depth.lessThan(0).or(seen);
    },
    /** The drawing stays inside the frame too, once somebody is on the way out. */
    keep(material) { material.maskNode = plane.lessThan(IDLE / 2).or(seen); },
    /** On every frame: is somebody on the way out, how far the frame leans, is the drawing gone, and where we look from. */
    set(open, rock = 0, gone = false) { plane.value = open ? z + 0.058 : IDLE; lean.value = Math.tan(rock); ahead.value = gone ? 0.05 : 0; },
    from(camera) { eye.value.copy(camera); },
  };
}
