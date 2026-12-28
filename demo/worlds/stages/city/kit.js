// The builder's kit: boxes, tubes, walls with openings, windows. Pieces are sorted by what they are made of and merged,
// so a whole street draws in a handful of calls. Surfaces get their texture coordinates in metres.

import * as THREE from '../../vendor/three.webgpu.js';
import { RoundedBoxGeometry } from '../../vendor/RoundedBoxGeometry.js';
import { mergeGeometries } from '../../vendor/BufferGeometryUtils.js';

const paint = new THREE.Color();

export function createKit(rand) {
  const bins = new Map();
  let matrix = new THREE.Matrix4();
  let suffix = '';

  /** Puts one piece away. Coordinates are still local to the wall being built, which keeps brick courses level. */
  function add(bin, geometry, hex = '#ffffff', { rough = 0.6, metal = 0, vary = 0, shade = null } = {}) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const uv = new Float32Array(p.count * 2);
    const c = new Float32Array(p.count * 3);
    const s = new Float32Array(p.count * 2);
    paint.set(hex);
    if (vary) paint.multiplyScalar(1 + (rand() - 0.5) * vary);
    for (let i = 0; i < p.count; i += 1) {
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
      const t = i - (i % 3); // one direction per triangle, or its texture would twist
      const nx = n.getX(t) + n.getX(t + 1) + n.getX(t + 2);
      const ny = n.getY(t) + n.getY(t + 1) + n.getY(t + 2);
      const nz = n.getZ(t) + n.getZ(t + 1) + n.getZ(t + 2);
      const [ax, ay, az] = [Math.abs(nx), Math.abs(ny), Math.abs(nz)];
      if (ay > ax && ay > az) uv.set([x, -z], i * 2);
      else if (ax > az) uv.set([nx > 0 ? -z : z, y], i * 2);
      else uv.set([nz > 0 ? x : -x, y], i * 2);
      const k = shade ? shade(x, y, z) : 1;
      c.set([paint.r * k, paint.g * k, paint.b * k], i * 3);
      s.set([rough, metal], i * 2);
    }
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.setAttribute('surf', new THREE.BufferAttribute(s, 2));
    keep(bin, g);
  }
  function keep(bin, g) {
    g.applyMatrix4(matrix);
    const name = bin + suffix;
    if (!bins.has(name)) bins.set(name, []);
    bins.get(name).push(g);
  }

  const kit = {
    add, keep, bins,
    /** Everything built in `work` is placed with its origin at x, y, z, facing `yaw`. */
    at(x, y, z, yaw, work) {
      const before = matrix;
      matrix = before.clone().multiply(new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z));
      work();
      matrix = before;
    },
    /** Pieces too far away to throw a shadow anyone sees. */
    far(work) { const before = suffix; suffix = ':far'; work(); suffix = before; },

    box(bin, w, h, d, x, y, z, hex, { r = 0, tilt = null, ...rest } = {}) {
      const g = r ? new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2.01, h / 2.01, d / 2.01)) : new THREE.BoxGeometry(w, h, d);
      if (tilt) { if (tilt[0]) g.rotateX(tilt[0]); if (tilt[1]) g.rotateY(tilt[1]); if (tilt[2]) g.rotateZ(tilt[2]); }
      g.translate(x, y, z);
      add(bin, g, hex, rest);
    },
    /** A round post, from the ground up: [radius, height] pairs. */
    lathe(bin, profile, x, y, z, hex, { sides = 20, ...rest } = {}) {
      const g = new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), sides);
      g.computeVertexNormals();
      g.translate(x, y, z);
      add(bin, g, hex, rest);
    },
    tube(bin, points, radius, hex, { sides = 8, steps = 12, ...rest } = {}) {
      add(bin, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), steps, radius, sides), hex, rest);
    },
    quad(bin, a, b, c, d, hex, rest) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([...a, ...b, ...c, ...a, ...c, ...d]), 3));
      g.computeVertexNormals();
      add(bin, g, hex, rest);
    },

    /** A flat wall w wide from y0 to y1, with openings [{ x0, x1, y0, y1 }] cut out and their sides closed `deep` metres back. */
    wall(bin, w, y0, y1, openings, hex, { deep = 0.16, side = bin, sideHex = hex, ...rest } = {}) {
      const xs = [...new Set([0, w, ...openings.flatMap((o) => [o.x0, o.x1])])].sort((a, b) => a - b);
      const ys = [...new Set([y0, y1, ...openings.flatMap((o) => [o.y0, o.y1])])].filter((v) => v >= y0 && v <= y1).sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 1) for (let j = 0; j + 1 < ys.length; j += 1) {
        const [cx, cy] = [(xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2];
        if (openings.some((o) => cx > o.x0 && cx < o.x1 && cy > o.y0 && cy < o.y1)) continue;
        kit.quad(bin, [xs[i], ys[j], 0], [xs[i + 1], ys[j], 0], [xs[i + 1], ys[j + 1], 0], [xs[i], ys[j + 1], 0], hex, rest);
      }
      for (const o of openings) {
        const b = -(o.deep ?? deep);
        kit.quad(side, [o.x0, o.y0, 0], [o.x0, o.y0, b], [o.x0, o.y1, b], [o.x0, o.y1, 0], sideHex, rest);
        kit.quad(side, [o.x1, o.y0, b], [o.x1, o.y0, 0], [o.x1, o.y1, 0], [o.x1, o.y1, b], sideHex, rest);
        kit.quad(side, [o.x0, o.y1, b], [o.x1, o.y1, b], [o.x1, o.y1, 0], [o.x0, o.y1, 0], sideHex, rest);
        kit.quad(side, [o.x0, o.y0, 0], [o.x1, o.y0, 0], [o.x1, o.y0, b], [o.x0, o.y0, b], sideHex, rest);
      }
    },

    /** A pane somebody can look through: what is behind it is worked out in the shader. `lit` from 0 to about 1.5; `kind` 0 a home, 1 a shop. */
    pane(x0, x1, y0, y1, z, lit, kind = 0, room = 0) {
      const g = new THREE.BufferGeometry();
      const v = [[x0, y0], [x1, y0], [x1, y1], [x0, y0], [x1, y1], [x0, y1]];
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(v.flatMap(([x, y]) => [x, y, z])), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(v.flatMap(() => [0, 0, 1])), 3));
      const seed = room || rand();
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(v.flatMap(([x, y]) => [x - x0, y - y0])), 2));
      g.setAttribute('pane', new THREE.BufferAttribute(new Float32Array(v.flatMap(() => [x1 - x0, y1 - y0, seed, lit + kind * 10])), 4));
      keep('pane', g);
    },

    /** One mesh per material. */
    meshes(materials) {
      const out = new Map();
      for (const [name, list] of bins) {
        const mesh = new THREE.Mesh(mergeGeometries(list), materials[name.split(':')[0]]);
        for (const g of list) g.dispose();
        mesh.name = name;
        out.set(name, mesh);
      }
      return out;
    },
  };
  return kit;
}
