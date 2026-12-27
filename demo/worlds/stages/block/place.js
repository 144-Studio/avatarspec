// The courtyard as the world host sees it: what is solid, where people can stand, what can be used. The stage draws
// the same place (stage.js); this file has no renderer in it, so the recorder and the tests can read it too.

import { frame, twoHanded } from '../../runtime/things.js';

export const COURTYARD = {
  id: 'courtyard',
  front: 0, // the audience is this way (yaw); people who talk stand a little open to it
  bounds: { x0: -7.4, x1: 7.4, z0: -3.6, z1: 3.4 },
  obstacles: [
    { x: -3.7, z: -2.3, r: 0.95 }, // round planter with the big tree
    { x0: 2.0, x1: 3.5, z0: -3.2, z1: -2.2 }, // the wind-up machine
    { x0: -1.5, x1: 0.5, z0: -3.45, z1: -2.95 }, // bench
    { x: 5.1, z: -2.6, r: 0.55 }, // small planter
  ],
  spots: {
    middle: { x: 0, z: 0.7, label: 'the middle of the courtyard' },
    tree: { x: -2.5, z: -1.55, yaw: -2.1, label: 'the tree' },
    bench: { x: -0.5, z: -2.35, yaw: 0, label: 'the bench' },
    machine: { x: 2.75, z: -1.6, yaw: Math.PI, label: 'the machine' },
    west: { x: -7.2, z: 0.4, yaw: Math.PI / 2, label: 'the west gate' },
    east: { x: 7.2, z: 0.2, yaw: -Math.PI / 2, label: 'the east gate' },
    eastback: { x: 7.2, z: -1.1, yaw: -Math.PI / 2, hidden: true },
  },
  objects: {},
};

const M = { x: 2.35, z: -1.75 }; // the machine
const F = { x: -0.5, z: -1.45 }; // the picture

/** The same courtyard with something to do in it: a machine that needs two, and a picture that is somebody. */
export const LEVER = {
  ...COURTYARD,
  id: 'courtyard-machine',
  machine: M,
  picture: { ...F, size: 1.1, up: 0.84 },
  obstacles: [
    COURTYARD.obstacles[0],
    { x0: M.x - 0.5, x1: M.x + 0.5, z0: M.z - 0.42, z1: M.z + 0.36 },
    { x0: F.x - 0.72, x1: F.x + 0.72, z0: F.z - 0.12, z1: F.z + 0.02 },
    COURTYARD.obstacles[3],
  ],
  spots: {
    middle: { x: 0, z: 1.1, label: 'the middle of the courtyard' },
    audience: { x: 0.2, z: 3.4, hidden: true }, // whoever is watching
    west: COURTYARD.spots.west,
    east: COURTYARD.spots.east,
  },
  objects: {
    machine: {
      ...M, name: 'the machine', label: 'Turn the handle',
      slots: [{ x: M.x - 1.06, z: M.z + 0.02, yaw: 0.22 }, { x: M.x + 1.06, z: M.z + 0.02, yaw: -0.22 }],
      make: twoHanded,
    },
    picture: { x: F.x, z: F.z, name: 'the picture', label: 'Step out of the picture', slots: [{ x: F.x, z: F.z + 0.5, yaw: 0 }], make: frame((world) => world.objects.get('machine').wound()) },
  },
};
