// "The machine that needs two": Nova cannot turn it. Moss walks up and sees why. When both turn it, the picture beside it
// wakes up, and whoever is in it climbs out, finds their feet and joins them.
//
// Everybody acts on what they hear and on how their own actions end, as a live mind would; nobody reads the clock.

import { readFileSync } from 'node:fs';
import { LEVER } from '../../../demo/worlds/stages/block/place.js';

export const VOICES = JSON.parse(readFileSync(new URL('lever-voices.json', import.meta.url), 'utf8'));
export const PLACE = LEVER;
export const DURATION = 34;
export const NAME = 'lever';

// What a viewer who cannot see the picture needs to know; speech is captioned by itself. [seconds, words]
export const NOTES = [
  [0.1, 'A sunny courtyard. Nova pulls at the handle of a machine. It will not turn. Moss walks up to the other side of it.'],
];

const { slots } = LEVER.objects.machine;
export const CAST = [
  { id: 'nova', name: 'Nova', ...slots[0], speed: 0.68 },
  { id: 'moss', name: 'Moss', x: 5.1, z: -0.4, yaw: -1.7, speed: 0.95 },
  { id: 'scout', name: 'Scout', ...LEVER.objects.picture.slots[0], speed: 0.75, form: 'picture' },
];

const line = (id) => ({ text: VOICES[id].text });
const word = (id, w) => VOICES[id].cues.find((c) => c.word === w).t / 1000;
const HOLD = { turn: false }; // look with the eyes and head only
/** True once `agent` is this many seconds into something it says. */
const into = (world, agent, seconds) => () => { const { speech } = world.bodies.get(agent); return speech && world.time - speech.from >= seconds; };

export const MINDS = {
  *nova({ act, heard }) {
    act('look-at', 'obj:machine', HOLD);
    act('use', 'obj:machine');
    yield 0.8;
    act('say', null, line('stuck'));
    yield 0.2;
    act('look-at', 'spot:audience', HOLD);
    yield word('stuck', "I've") + 0.9;
    act('use', 'obj:machine'); // "I've pulled it"
    act('look-at', 'agent:moss', HOLD);
    yield word('stuck', 'starting') - word('stuck', "I've") - 1.1;
    act('look-at', 'spot:audience', HOLD);
    yield heard('moss');
    act('look-at', 'obj:machine', HOLD);
    yield 0.55;
    yield act('say', 'agent:moss', line('oh'));
    yield heard('moss', 2);
    yield 0.25;
    const count = act('say', 'agent:moss', line('count'));
    yield word('count', 'Three!') - 0.55;
    act('look-at', 'obj:machine', HOLD);
    const turned = act('use', 'obj:machine');
    yield count;
    yield turned;
    act('go-to', { x: 0.84, z: -1.62, yaw: -0.3 }, { look: 'obj:picture' }); // over to see who that is
    yield heard('scout');
    act('look-at', 'agent:scout', HOLD);
    yield 0.25;
    yield act('say', 'agent:scout', line('out'));
    yield heard('scout', 2);
    yield 0.2;
    act('look-at', 'agent:moss', HOLD);
    yield heard('scout', 3);
    act('look-at', 'spot:audience', HOLD);
  },
  *moss({ act, heard, world }) {
    yield 0.5;
    yield act('go-to', 'obj:machine', { look: 'agent:nova' });
    act('look-at', 'agent:nova', HOLD);
    yield into(world, 'nova', word('stuck', 'please,'));
    act('look-at', 'obj:machine', HOLD); // there is a handle here too
    yield into(world, 'nova', word('stuck', 'like') - 0.62);
    act('gesture', 'point', { at: 'obj:machine' }); // the hand goes first, then the words
    act('look-at', 'agent:nova', HOLD);
    yield into(world, 'nova', word('stuck', 'like') - 0.02);
    yield act('say', 'agent:nova', { ...line('handle'), interrupt: true });
    yield heard('nova', 2);
    yield 0.3;
    yield act('say', 'agent:nova', line('three'));
    yield 0.25 + word('count', 'Three!') - 0.55;
    act('look-at', 'obj:machine', HOLD);
    yield act('use', 'obj:machine');
    act('go-to', { x: 1.95, z: -1.0, yaw: -0.25 }, { look: 'obj:picture' });
    yield heard('nova', 4);
    yield heard('scout', 2);
    yield 0.2;
    act('look-at', 'spot:audience', HOLD); // an aside
    yield 0.35;
    yield act('say', null, line('all'));
  },
  *scout({ act, heard, happened }) {
    yield happened('wound');
    yield 0.65;
    const hello = act('say', 'agent:nova', line('hello'));
    yield word('hello', 'lean') - 0.1;
    act('look-at', 'spot:audience', HOLD);
    yield act('use', 'obj:picture');
    act('gesture', 'cheer');
    yield hello;
    act('look-at', 'agent:nova', HOLD);
    act('go-to', { x: -0.36, z: -0.62, yaw: 0.4 }, { look: 'agent:nova' });
    yield heard('nova', 4);
    yield 0.35;
    act('look-at', 'spot:audience', HOLD); // the answer is for whoever is watching
    yield 0.3;
    yield act('say', null, line('deep'));
    yield heard('moss', 3);
    yield 0.6;
    act('look-at', 'spot:audience', { turn: true });
    yield 0.45;
    act('say', null, line('next'));
    yield act('gesture', 'shrug');
  },
};
