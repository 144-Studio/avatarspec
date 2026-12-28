// "Six people in a courtyard": they arrive, notice each other, stand and face each other, and part again. The last
// pose of everyone matches the first, so the recording loops.
//
// Staging: the audience is on the +z side. People who talk stand side by side, a little open to the audience, and
// nobody's way crosses in front of or behind the people a shot is about (test/framing.test.js measures it).

export const DURATION = 52;
export const LOOPS = true;

// What a viewer who cannot see the picture, or cannot hear it, needs to know. [seconds, words]
export const NOTES = [
  [0.4, 'Nova and Echo are talking in a sunny courtyard. Moss is by the tree.'],
  [5.2, 'Scout walks in from the west gate.'],
  [7, 'Nova waves.'],
  [8.7, 'Scout joins them and waves back.'],
  [10.8, 'Across the courtyard, Juniper and Quill have just arrived.'],
  [13.1, 'Juniper likes the place.'],
  [15.5, 'Nova, Echo and Scout agree on something.'],
  [19.6, 'They split up.'],
  [25, 'Nova finds Moss under the tree. Moss cheers.'],
  [30, 'Scout and Juniper meet in the middle. Juniper is glad.'],
  [35, 'Quill shows Echo the machine.'],
  [39, 'Everyone sets off again.'],
  [45.6, 'Nova and Echo are back where they started.'],
];

const OPEN = 0.62; // how far a talking body stands turned from the audience

export const CAST = [
  { id: 'nova', name: 'Nova', x: -0.74, z: 0.85, yaw: OPEN, speed: 0.68 },
  { id: 'echo', name: 'Echo', x: 0.74, z: 0.85, yaw: -OPEN, speed: 0.58 },
  { id: 'moss', name: 'Moss', x: -2.5, z: -1.5, yaw: OPEN, speed: 0.85 },
  { id: 'scout', name: 'Scout', x: -7.2, z: 0.4, yaw: Math.PI / 2, speed: 0.85 },
  { id: 'juniper', name: 'Juniper', x: 7.2, z: 0.2, yaw: -Math.PI / 2, speed: 0.68 },
  { id: 'quill', name: 'Quill', x: 7.2, z: -1.1, yaw: -Math.PI / 2, speed: 0.58 },
];

const at = (world, t) => () => world.time >= t;
const spot = (x, z, yaw) => ({ x, z, yaw });
const HOLD = { turn: false }; // look with the eyes and head only

export const MINDS = {
  *nova({ act, world }) {
    act('look-at', 'agent:echo', HOLD);
    yield 1.2;
    yield act('gesture', 'nod');
    yield at(world, 5.6);
    yield act('go-to', spot(-0.74, 0.85, -0.5), { look: 'agent:scout' });
    yield at(world, 7);
    yield act('gesture', 'wave', { hand: 'left' });
    yield at(world, 12);
    yield act('go-to', spot(-0.74, 0.85, 0.1), { look: 'agent:echo' });
    yield at(world, 15.8);
    act('look-at', 'agent:scout', HOLD);
    yield 1.4;
    yield act('gesture', 'nod');
    yield at(world, 19.4);
    yield act('go-to', spot(-1.2, -1.42, -OPEN), { look: 'agent:moss' });
    yield at(world, 25.3);
    yield act('gesture', 'wave', { hand: 'left' });
    yield at(world, 40.4);
    yield act('go-to', spot(-0.74, 0.85, OPEN), { look: 'agent:echo' });
    act('look-at', 'agent:echo', HOLD);
  },
  *echo({ act, world }) {
    act('look-at', 'agent:nova', HOLD);
    yield 3.4;
    yield act('gesture', 'shrug');
    yield at(world, 5.8);
    act('look-at', 'agent:scout', HOLD);
    yield at(world, 12);
    act('look-at', 'agent:nova', HOLD);
    yield at(world, 16);
    yield act('gesture', 'shrug');
    act('look-at', 'agent:scout', HOLD);
    yield 0.6;
    yield act('gesture', 'nod');
    yield at(world, 20.2);
    yield act('go-to', spot(2.5, -1.5, OPEN), { look: 'spot:machine' });
    act('look-at', 'agent:quill', HOLD);
    yield at(world, 37.3);
    yield act('gesture', 'nod');
    yield at(world, 39.6);
    yield act('go-to', spot(0.74, 0.85, -OPEN), { look: 'agent:nova' });
    act('look-at', 'agent:nova', HOLD);
  },
  *scout({ act, world }) {
    yield 0.6;
    yield act('go-to', spot(-2.1, 1.05, 0.7), { look: 'agent:nova' });
    act('look-at', 'agent:nova', HOLD);
    yield at(world, 8.8);
    yield act('gesture', 'wave');
    yield 1.6;
    act('look-at', 'agent:echo', HOLD);
    yield at(world, 17.8);
    act('look-at', 'agent:nova', HOLD);
    yield at(world, 18.3);
    yield act('gesture', 'nod');
    yield at(world, 21.8);
    yield act('go-to', spot(-1.45, 1.9, OPEN), { look: 'agent:juniper' });
    act('look-at', 'agent:juniper', HOLD);
    yield at(world, 30.3);
    yield act('gesture', 'wave');
    yield at(world, 35.4);
    yield act('go-to', 'spot:west', { look: 'spot:west' });
    act('look-at', null);
  },
  *moss({ act, world }) {
    act('look-at', 'agent:nova', HOLD);
    yield at(world, 5);
    act('look-at', 'agent:scout', HOLD);
    yield at(world, 12);
    act('look-at', 'agent:nova', HOLD);
    yield at(world, 27.4);
    yield act('gesture', 'cheer');
  },
  *juniper({ act, world }) {
    yield 1.6;
    yield act('go-to', spot(2.45, 0.75, OPEN), { look: 'agent:quill' });
    act('look-at', 'agent:quill', HOLD);
    yield at(world, 13.4);
    yield act('gesture', 'cheer');
    yield at(world, 24.7);
    yield act('go-to', spot(-0.15, 1.9, -OPEN), { look: 'agent:scout' });
    act('look-at', 'agent:scout', HOLD);
    yield at(world, 32.6);
    yield act('gesture', 'cheer');
    yield at(world, 35.2);
    yield act('go-to', 'spot:east', { look: 'spot:east', speed: 0.95 }); // gone before the wide shot
    act('look-at', null);
  },
  *quill({ act, world }) {
    yield 1.8;
    yield act('go-to', spot(3.75, 0.7, -OPEN), { look: 'agent:juniper' });
    act('look-at', 'agent:juniper', HOLD);
    yield at(world, 11.2);
    yield act('gesture', 'shrug');
    yield at(world, 14.6);
    yield act('gesture', 'nod');
    yield at(world, 19);
    yield act('go-to', spot(3.8, -1.5, -OPEN), { look: 'spot:machine' });
    act('look-at', 'agent:echo', HOLD);
    yield at(world, 35.4);
    yield act('gesture', 'point');
    yield at(world, 39.8);
    yield act('go-to', 'spot:eastback', { look: 'spot:east' });
    act('look-at', null);
  },
};
