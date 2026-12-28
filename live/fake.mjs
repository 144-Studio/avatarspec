// A provider that costs nothing and needs no network. It hums instead of speaking, with a time for every mouth shape, and
// it can be told to fail in the ways real ones do. Like a real one, it sends sound faster than it is heard.

const ANSWERS = [
  ['Hello! I am a stand-in voice. Ask me anything, and cut in whenever you like.', 'happy'],
  ['Every shape my mouth makes comes with a time, so my lips should meet on map, bop and mum.', 'speaking'],
  ['You can stop me in the middle of a long sentence, and I should close my mouth at once and turn to you.', 'speaking'],
];
const SHAPES = { a: 'aa', e: 'E', i: 'ih', o: 'oh', u: 'ou', y: 'ih', p: 'PP', b: 'PP', m: 'PP', f: 'FF', v: 'FF', s: 'SS', z: 'SS', c: 'kk', k: 'kk', g: 'kk', q: 'kk', x: 'kk', t: 'DD', d: 'DD', n: 'nn', l: 'nn', r: 'RR', j: 'CH', w: 'ou', h: 'E' };
const PITCH = { aa: 220, E: 247, ih: 294, oh: 196, ou: 175 };

/** What a line sounds like: cues in ms, and 16-bit samples. Letters stand in for sounds, which is close enough to test with. */
export function hum(text, rate = 24_000) {
  const cues = [];
  let t = 120;
  for (const word of text.split(/\s+/)) {
    const from = t, mine = [];
    for (const letter of word.toLowerCase()) {
      const v = SHAPES[letter], vowel = v in PITCH;
      if (!v || mine.at(-1)?.viseme === v) continue;
      mine.push({ t, d: vowel ? 110 : 70, viseme: v, weight: vowel ? 0.9 : 0.6 });
      t += vowel ? 110 : 70;
    }
    cues.push({ t: from, d: t - from, word }, ...mine);
    t += /[.!?,]$/.test(word) ? 260 : 40;
  }
  const pcm = Buffer.alloc(Math.ceil((t / 1000) * rate) * 2);
  for (const c of cues) {
    if (!c.viseme || c.viseme === 'PP') continue; // shut lips are silent
    const from = Math.round((c.t / 1000) * rate), length = Math.round((c.d / 1000) * rate), f = PITCH[c.viseme];
    for (let i = 0; i < length; i++) {
      const edge = Math.min(1, i / 240, (length - i) / 240), s = f ? Math.sin((2 * Math.PI * f * i) / rate) + 0.4 * Math.sin((4 * Math.PI * f * i) / rate) : (Math.random() - 0.5) * 0.5;
      pcm.writeInt16LE(Math.round(s * edge * 7000), (from + i) * 2);
    }
  }
  return { cues, pcm, ms: t };
}

/**
 * @param {{ timing?: boolean, fault?: 'refuse' | 'no-money' | 'dies' | 'money-runs-out' | 'day-is-spent' | 'stalls' | 'late-sound' | 'never-stops' | 'deaf' | 'chatty' | 'nonsense' | 'moderated' | 'full', speed?: number }} [options]
 */
export function fakeProvider({ name = 'a stand-in', timing = true, fault = null, speed = 4, thinkMs = 250 } = {}) {
  // Made-up prices, in millionths of a dollar: a character spoken, an answer thought up, a second listened to.
  // An answer is billed the moment it is made, not as it is heard.
  const CHARACTER = 20, ANSWER = 500, SECOND = 28;
  return {
    name,
    lines: 0, // open now: a test can see that none is left behind
    answers: 0,
    work: 0, // what the answers it was asked for really cost, reported or not
    worstAnswer: (limits) => limits.answerCharacters * CHARACTER + ANSWER,
    worstCase(mode, limits) { return limits.answers[mode] * this.worstAnswer(limits) + (mode === 'voice' ? Math.ceil(((limits.sessionMs.voice / 1000) + limits.soundAhead) * SECOND) : 0); },
    async open({ limits, on }) {
      const fail = (code) => Object.assign(new Error(code), { code });
      if (fault === 'refuse') throw Object.assign(fail('key'), { until: Date.now() + 3_600_000 }); // a time that means nothing here
      if (fault === 'full') throw fail('busy');
      if (fault === 'no-money') throw fail('money');
      const self = this, rate = limits.soundRate, timers = new Set();
      let turn = 0, asks = 0, saying = null, open = true, bill = 0;
      self.lines++;
      const later = (ms, f) => { const t = setTimeout(() => { timers.delete(t); if (open) f(); }, ms); timers.add(t); };
      const say = () => {
        const [text, state] = ANSWERS[turn++ % ANSWERS.length], id = `fake-${turn}`, { cues, pcm } = hum(text, rate);
        self.answers++;
        saying = id;
        bill += text.length * CHARACTER + ANSWER;
        on({ type: 'billed' });
        on({ type: 'state', state });
        on({ type: 'say', id, text: timing ? undefined : text, timing });
        const step = Math.round(rate * 0.1) * 2; // 100 ms
        const next = (at) => {
          if (saying !== id && fault !== 'late-sound' && fault !== 'deaf') return;
          if (fault === 'dies' && at > step * 8) return on({ type: 'broke', code: 'line' });
          if (fault === 'money-runs-out' && at > step * 8) return on({ type: 'broke', code: 'money' });
          if (fault === 'day-is-spent' && at > step * 8) return on({ type: 'broke', code: 'money', until: Date.now() + 9 * 86_400_000 });
          if (fault === 'nonsense') { on({ type: 'wobble' }); on({ type: 'sound', id: 'someone-else', pcm: pcm.subarray(0, step) }); }
          if (at >= pcm.length && fault !== 'never-stops' && fault !== 'deaf') {
            if (saying === id) saying = null;
            on({ type: 'said', id });
            if (fault === 'chatty') later(20, say);
            return;
          }
          const from = at % pcm.length, part = pcm.subarray(from, from + step), t0 = (from / 2 / rate) * 1000;
          if (at && from < step) bill += text.length * CHARACTER; // round again
          if (timing) { const mine = cues.filter((c) => c.t >= t0 && c.t < t0 + 100); if (mine.length) on({ type: 'cues', id, cues: mine }); }
          on({ type: 'sound', id, pcm: part });
          later(fault === 'stalls' && at === step * 10 ? 1500 : 100 / speed, () => next(at + step));
        };
        next(0);
      };
      const ask = () => { const mine = ++asks; saying = null; if (fault === 'moderated') { on({ type: 'billed' }); on({ type: 'declined' }); return; } self.work += ANSWERS[turn % ANSWERS.length][0].length * CHARACTER + ANSWER; /* it starts work when asked, and tells us later */ later(thinkMs, () => { if (mine === asks) say(); }); }; // a new question drops the last one
      return {
        type: ask,
        talk(down, question) { if (down) { asks++; saying = null; self.heard = 0; } else if (question) { on({ type: 'transcript', text: `(${(self.heard / rate).toFixed(1)} seconds of sound)` }); ask(); } },
        sound(bytes) { self.heard += bytes.length / 2; bill += (bytes.length / 2 / rate) * SECOND; },
        cost: () => bill,
        cut(id, heard) { self.lastCut = { id, heard }; if (saying === id) saying = null; },
        close() { if (!open) return; open = false; self.lines--; timers.forEach(clearTimeout); },
      };
    },
  };
}
