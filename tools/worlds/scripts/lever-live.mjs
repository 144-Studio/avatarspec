// The machine scene for minds from outside: whoever is not driven follows this. Scout cannot count on anybody saying a
// certain line, so it waits for quiet, and reacts to being spoken to.

import { CAST as cast, MINDS as minds, PLACE, VOICES } from './lever.mjs';

export { PLACE, VOICES };
export const CAST = cast.map((c) => (c.id === 'moss' ? { ...c, yaw: -0.6 } : c)); // nobody knows when Moss will move, so Moss waits with an open face

const line = (id) => ({ text: VOICES[id].text });

export const MINDS = {
  ...minds,
  *scout({ act, happened, heard, results }) {
    const say = function* (target, args) { // politely: tries again until nobody else is talking
      for (let i = 0; i < 40; i += 1) {
        const id = act('say', target, args);
        yield 0.05;
        if (results.get(id)?.status !== 'refused') return id;
        yield 0.4;
      }
      return null;
    };
    yield happened('wound');
    yield 0.7;
    const hello = yield* say('agent:nova', line('hello'));
    yield VOICES.hello.cues.find((c) => c.word === 'lean').t / 1000 - 0.1;
    act('look-at', 'spot:audience', { turn: false });
    yield act('use', 'obj:picture');
    act('go-to', { x: -0.36, z: -0.5, yaw: 0.45 }, { look: 'spot:audience' });
    yield 0.4;
    act('gesture', 'cheer');
    if (hello) yield hello;
    act('look-at', 'agent:nova', { turn: false });
    const before = ['nova', 'moss'].map((who) => { let n = 1; while (heard(who, n)()) n += 1; return heard(who, n); });
    yield () => before.some((spoke) => spoke()); // the next thing anybody says
    yield 0.4;
    yield* say(null, line('deep'));
  },
};
