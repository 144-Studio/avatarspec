// "Before": three people wait on a street corner at night after rain, sure that they have said all this already. A fourth
// arrives. Then they notice who is watching, and the line that person holds: on its other side the same four, saying
// the same words, are made of blocks and stand in the sun.
//
// Nothing here knows which world it is played in. Both draw this one file.

import { readFileSync } from 'node:fs';
import { CORNER } from '../../../demo/worlds/stages/city/place.js';

export const VOICES = JSON.parse(readFileSync(new URL('corner-voices.json', import.meta.url), 'utf8'));
export const PLACE = CORNER;
export const DURATION = 40;
export const NAME = 'corner';

export const NOTES = [
  [0.2, 'A street corner at night, after rain. Nova, Moss and Juniper stand outside a lit shop.'],
];

const { left, midleft, midright, right, west } = CORNER.spots;
export const CAST = [
  { id: 'nova', name: 'Nova', ...midleft, speed: 1.24 },
  { id: 'moss', name: 'Moss', ...midright, speed: 0.64 },
  { id: 'juniper', name: 'Juniper', ...right, speed: 1.04 },
  { id: 'scout', name: 'Scout', ...west, x: west.x + 0.2, speed: 1.04 },
];

const line = (id) => ({ text: VOICES[id].text });
const word = (id, w) => VOICES[id].cues.find((c) => c.word === w).t / 1000;
const HOLD = { turn: false }; // look with the eyes and head only
const US = 'spot:audience';

export const MINDS = {
  *nova({ act, heard }) {
    act('look-at', 'agent:moss', HOLD);
    yield 1.6;
    yield act('say', 'agent:moss', line('before'));
    yield heard('moss');
    yield 0.45;
    yield act('say', 'agent:moss', line('shorter'));
    yield heard('juniper');
    yield 0.2;
    act('look-at', 'agent:scout', HOLD);
    yield heard('moss', 2);
    yield 0.5;
    act('look-at', US, HOLD);
    yield 0.8;
    const watching = act('say', null, line('watching'));
    yield watching;
    yield 1.95; // sets off while Moss is still saying "Pull it"
    const up = act('go-to', 'spot:front', { look: US }); // steps up to the line, so that everybody else is behind them
    yield 1.95;
    act('gesture', 'shrug', { hold: 1.2 }); // one hand on each side of the line, which stops on Nova in the middle of "Oh!"
    yield up;
    yield 0.1;
    yield act('say', null, line('oh'));
    yield heard('juniper', 2);
    yield 0.2; // while others are in the picture
    yield act('go-to', 'spot:back', { look: 'agent:scout' });
    act('look-at', 'agent:scout', { turn: true }); // the four of them close up again
    yield 3;
    act('look-at', US, HOLD); // and one last look at whoever has the line
  },
  *moss({ act, heard }) {
    act('look-at', 'agent:nova', HOLD);
    yield heard('nova');
    yield 0.4;
    yield act('say', 'agent:nova', line('every'));
    yield heard('juniper');
    yield 0.35;
    act('look-at', 'agent:scout', HOLD);
    yield heard('scout');
    yield 0.4;
    yield act('say', 'agent:scout', line('nothing'));
    yield word('watching', 'watching') + 0.9;
    act('look-at', US, HOLD); // looks where Nova looks
    yield heard('nova', 3);
    yield 0.45;
    const pull = act('say', null, line('pull'));
    yield word('pull', 'go');
    act('gesture', 'point', { hand: 'left' }); // toward the line's handle, at the right edge of the picture
    yield pull;
    yield 0.5;
    act('go-to', 'spot:aloof', { look: 'agent:nova' }); // turns to them on the spot, so that we look there too
    yield heard('scout', 2);
    yield 0.1;
    act('go-to', 'spot:midright', { look: 'agent:scout' }); // open to us again, while Scout is alone in the picture
  },
  *juniper({ act, heard }) {
    act('look-at', 'agent:nova', HOLD);
    yield heard('nova', 2);
    yield 0.25;
    yield act('say', 'agent:nova', line('squarer'));
    act('look-at', 'agent:scout', HOLD);
    yield heard('moss', 2);
    yield 0.6; // steps back while nobody films them, so that the crossing has one face in front
    yield act('go-to', 'spot:behind', { look: 'agent:nova' });
    yield heard('nova', 3);
    yield heard('nova', 4);
    yield 0.3;
    act('look-at', US, HOLD);
    yield act('say', null, line('and'));
    yield 2.1; // and back again, while Scout is alone in the picture
    yield act('go-to', 'spot:right', { look: 'agent:scout' });
    act('look-at', 'agent:scout', HOLD);
  },
  *scout({ act, heard }) {
    yield 7.2; // they arrive just after Juniper has finished
    const walk = act('go-to', 'spot:left', { look: 'agent:juniper' });
    yield walk;
    yield 0.35;
    yield act('say', 'agent:juniper', line('late'));
    yield heard('moss');
    yield 0.6; // steps out of the picture while nobody films them: the crossing is about Nova
    yield act('go-to', 'spot:aside');
    yield heard('moss', 2);
    yield 0.9;
    act('look-at', 'agent:nova', HOLD);
    yield 1.6; // turns to us just before the line passes over them
    act('look-at', US, HOLD);
    yield heard('juniper'); // the first thing Juniper says that reaches Scout
    yield 2.4; // the line goes back
    yield act('say', null, line('sun'));
    yield 0.5;
    yield act('go-to', 'spot:near', { look: 'agent:nova' }); // back to the others for the last picture
  },
};
