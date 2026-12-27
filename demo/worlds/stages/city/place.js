// The street corner as the world host sees it: what is solid, where people can stand. The stage draws the same place
// (stage.js); this file has no renderer in it, so the recorder and the tests can read it too.
// Metres, y up, yaw 0 faces the audience at +z. The pavement people stand on is y = 0; the road is 0.13 lower.

export const KERB = { front: 2.6, side: 3.4, radius: 2.2, drop: 0.13 }; // the pavement ends here, toward the audience and to the east

export const CORNER = {
  id: 'corner',
  front: 0,
  bounds: { x0: -7.6, x1: 2.75, z0: -2.35, z1: 2.1 },
  obstacles: [
    { x: 2.72, z: -5.6, r: 0.3 }, // the street lamp
    { x0: -10.6, x1: -2.0, z0: -3.2, z1: -2.75 }, // planters and the step along the shopfront
    { x0: -5.4, x1: -3.7, z0: -2.75, z1: -1.7 }, // a table and two chairs under the awning
    { x0: -8.3, x1: -6.5, z0: -2.75, z1: -1.7 }, // and another
    { x: 2.75, z: -2.5, r: 0.36 }, // litter bin
    { x: 1.95, z: 2.12, r: 0.12 }, // bollards
    { x: 2.92, z: 1.15, r: 0.12 },
    { x: -2.55, z: -2.3, r: 0.4 }, // the folding board by the door
  ],
  // Four people talking: a shallow arc, open to the audience. Nobody hides anybody from the front.
  spots: {
    left: { x: -1.42, z: 0.62, yaw: 0.95, label: 'by the kerb, left' },
    aside: { x: -3.95, z: 0.05, yaw: 0.45, label: 'by the shop window' },
    near: { x: -1.62, z: 0.8, yaw: 0.8, label: 'beside the others' },
    back: { x: -0.74, z: 0.16, yaw: 0.2, label: 'a step back from the kerb' },
    midleft: { x: -0.56, z: -0.22, yaw: 0.34, label: 'in front of the door' },
    front: { x: -0.7, z: 1.5, yaw: 0.05, label: 'at the kerb' },
    midright: { x: 0.42, z: -0.2, yaw: -0.36, label: 'under the lamp' },
    aloof: { x: 0.42, z: -0.2, yaw: -1.2, label: 'under the lamp, turned to the others' },
    behind: { x: 1.9, z: -0.95, yaw: -0.75, label: 'back from the crossing' },
    right: { x: 1.26, z: 0.66, yaw: -0.82, label: 'by the crossing, right' },
    door: { x: -0.35, z: -2.2, yaw: Math.PI / 4, label: 'the shop door' },
    west: { x: -7.4, z: 0.2, yaw: Math.PI / 2, label: 'along the shopfront' },
    audience: { x: 0, z: 6, hidden: true }, // whoever is watching
    north: { x: 1.5, z: -11, yaw: 0, label: 'up the side street', hidden: true },
  },
  objects: {},
};
