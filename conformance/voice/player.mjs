// This repository's own voice player, wrapped in the shape run.mjs calls. Copy this shape to test yours: README.md.
import { Performance, FORMAT, soundAddress } from '../../voice/performance.js';
import { setFor, SETS, VRM5 } from '../../voice/mouth.js';

const session = (p) => ({
  at(agent, ms) {
    const s = p.at(agent, ms), c = p.caption(agent, ms);
    return {
      state: s.state, viseme: s.viseme, weight: s.weight, open: s.talking, utterance: s.utterance?.id ?? null, position: s.position,
      reason: s.ended?.reason ?? null, speaking: s.userSpeaking, words: c.words.map((w) => w.word), now: c.now, cut: c.cut,
    };
  },
});

export const openFile = (text) => session(Performance.parse(text));

export function openLive() {
  const p = new Performance({ type: 'performance', format: FORMAT });
  return { ...session(p), take(message) { try { return p.add(message); } catch { return false; } } };
}

export const address = (audio, file, allow) => soundAddress(audio, file, allow);

export const reduce = (set, viseme) => (set === 'openxr-15' ? viseme : set === 'vrm-5' ? VRM5[viseme] : SETS[set][viseme]);

export const played = (set, pictures) => setFor(set, (shape) => pictures.includes(shape));
