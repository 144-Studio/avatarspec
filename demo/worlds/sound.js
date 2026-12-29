// The world's sound, made in the browser: no files, and no sound until somebody asks for it. Steps, a gate of birds
// and the machine's slow tick each come from where they are. The street has drips off the awning instead.

import { quiet, sounding } from '../../voice/sound.js';
import { random } from './runtime/math.js';

const VOICE = 0.55; // speech, against everything else
const PATIENCE = 3000; // ms a browser gets to start its sound
const LATE = 30000; // ms a line gets to arrive

/** `audio` is an AudioContext opened in the press that started the scene, if that asked for sound. */
export function createSound({ machine = null, drips = null, audio = null } = {}) {
  let ctx = null;
  let master = null;
  let noise = null;
  let on = false;
  const rand = random(7);
  const next = { bird: 1.2, tick: 0.4, drip: 0.5 };
  let day = 1; // 1 in the sun, 0 on the street at night
  const files = new Map(); // audio name -> decoded, once there is somewhere to play it
  const decoding = new Map(); // audio name -> the promise of that
  const playing = new Map(); // utterance id -> { source, gain, panner, from }
  let voices = null; // { show, where(agent), bytes: name -> file }

  function open() {
    ctx = audio || new AudioContext({ latencyHint: 'interactive' });
    master = ctx.createGain();
    master.gain.value = 0;
    const soft = ctx.createDynamicsCompressor();
    soft.threshold.value = -14;
    master.connect(soft).connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = rand() * 2 - 1;

    // Air: very quiet noise that swells slowly.
    const air = ctx.createBufferSource();
    air.buffer = noise;
    air.loop = true;
    const low = Object.assign(ctx.createBiquadFilter(), { type: 'lowpass' });
    low.frequency.value = 420;
    const level = ctx.createGain();
    level.gain.value = 0.02;
    const swell = ctx.createOscillator();
    swell.frequency.value = 0.09;
    const depth = ctx.createGain();
    depth.gain.value = 0.009;
    swell.connect(depth).connect(level.gain);
    air.connect(low).connect(level).connect(master);
    air.start();
    swell.start();
  }

  const decode = () => Promise.all([...voices.bytes].map(([name, b]) => {
    if (!decoding.has(name)) decoding.set(name, ctx.decodeAudioData(b.slice(0)).then((d) => { files.set(name, d); }, (error) => console.error(name, error)));
    return decoding.get(name);
  }));

  function place(x, y, z, reach = 3) {
    const p = new PannerNode(ctx, { panningModel: 'HRTF', distanceModel: 'inverse', refDistance: reach, rolloffFactor: 1.1, positionX: x, positionY: y, positionZ: z });
    p.connect(master);
    return p;
  }

  function burst(out, { at = ctx.currentTime, type = 'bandpass', frequency, q = 1, level, length }) {
    const source = ctx.createBufferSource();
    source.buffer = noise;
    const filter = new BiquadFilterNode(ctx, { type, frequency, Q: q });
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(level, at + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    source.connect(filter).connect(gain).connect(out);
    source.start(at, rand() * 2, length + 0.05);
  }

  function tone(out, { at = ctx.currentTime, from, to = from, level, length, type = 'sine' }) {
    const o = new OscillatorNode(ctx, { type, frequency: from });
    o.frequency.exponentialRampToValueAtTime(to, at + length);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(level, at + Math.min(0.012, length / 4));
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    o.connect(gain).connect(out);
    o.start(at);
    o.stop(at + length + 0.02);
  }

  function hush(id) {
    const v = playing.get(id);
    if (!v) return;
    playing.delete(id);
    const now = ctx.currentTime;
    v.gain.gain.cancelScheduledValues(now);
    v.gain.gain.setValueAtTime(v.gain.gain.value, now);
    v.gain.gain.linearRampToValueAtTime(0, now + 0.03);
    v.source.stop(now + 0.04);
  }

  /**
   * Speech, kept in step with the player's clock: each line is set up a little early, for the moment it will be heard.
   * A pause, a jump or a cut takes the sound away and, if somebody is still talking, puts it back in the right place.
   */
  function speak(time) {
    const { show, where } = voices;
    const late = ctx.outputLatency || ctx.baseLatency || 0;
    for (const u of show.voice.utterances.values()) {
      const start = u.start / 1000;
      const end = u.end ? u.end.at / 1000 : Infinity;
      const v = playing.get(u.id);
      const wanted = time > start - 0.4 && time < end;
      if (v && (!wanted || Math.abs(ctx.currentTime - late - v.from - (time - start)) > 0.09)) { hush(u.id); if (!wanted) continue; } else if (v || !wanted) {
        if (v) { const p = where(u.agent); for (const a of ['X', 'Y', 'Z']) v.panner[`position${a}`].setTargetAtTime(p[a.toLowerCase()], ctx.currentTime, 0.04); }
        continue;
      }
      const buffer = files.get(u.audio);
      if (!buffer) continue;
      const from = ctx.currentTime + (start - time) - late; // it leaves here a little before it is heard
      const skip = Math.max(ctx.currentTime + 0.005 - from, 0);
      if (skip >= buffer.duration) continue;
      const p = where(u.agent);
      const panner = place(p.x, p.y, p.z, 5);
      const gain = new GainNode(ctx, { gain: skip ? 0 : VOICE });
      const source = new AudioBufferSourceNode(ctx, { buffer });
      source.connect(gain).connect(panner);
      const begin = Math.max(from, ctx.currentTime + 0.005);
      if (skip) { gain.gain.setValueAtTime(0, begin); gain.gain.linearRampToValueAtTime(VOICE, begin + 0.02); }
      if (u.end?.reason === 'interrupted') { gain.gain.setValueAtTime(VOICE, Math.max(from + (end - start) - 0.035, begin + 0.03)); gain.gain.linearRampToValueAtTime(0, Math.max(from + (end - start), begin + 0.05)); }
      source.start(begin, skip);
      playing.set(u.id, { source, gain, panner, from });
    }
  }

  return {
    get talking() { return playing.size; },
    /**
     * Speech for a recording: where(agent) is the place a voice comes from, address(utterance) its file, or nothing. Each
     * line comes by itself: one that is missing or slow leaves the others speaking, and the captions have its words.
     */
    async loadVoices(show, where, address) {
      voices = { show, where, bytes: new Map() };
      if (audio && !ctx) open();
      await Promise.all([...show.voice.utterances.values()].filter(address).map(async (u) => {
        try {
          const response = await fetch(address(u), { signal: AbortSignal.timeout(LATE) });
          if (!response.ok) throw new Error(`${response.status}`);
          voices.bytes.set(u.audio, await response.arrayBuffer());
          if (ctx) await decode();
        } catch (error) { console.error(u.audio, error); }
      }));
    },
    /** What the machine does: turned by this much, this fast, with a click for every notch passed. */
    turn(angle, was) {
      if (!on) return;
      const notch = Math.PI / 5;
      if (Math.floor(angle / notch) !== Math.floor(was / notch)) burst(place(machine.x, 0.8, machine.z, 3), { frequency: 1300 + (Math.abs(angle) % 6) * 90, q: 3, level: 0.16, length: 0.045 });
    },
    /** Something happened: 'wound' a rising chime, 'stuck' a dull knock, 'step' the picture letting go, 'knock' hands on the frame, 'land' a foot that comes down hard. */
    event(name, x = machine?.x, z = machine?.z) {
      if (!on) return;
      const out = place(x, 1, z, 4);
      const t = ctx.currentTime;
      if (name === 'wound') [523, 659, 784, 1047].forEach((f, i) => tone(out, { at: t + i * 0.09, from: f, level: 0.09, length: 0.6, type: 'triangle' }));
      if (name === 'stuck') { tone(out, { from: 120, to: 60, level: 0.3, length: 0.12 }); burst(out, { frequency: 500, level: 0.15, length: 0.06 }); }
      if (name === 'knock') { burst(out, { frequency: 620, q: 2, level: 0.22, length: 0.07 }); burst(out, { at: t + 0.05, frequency: 480, q: 2, level: 0.16, length: 0.07 }); }
      if (name === 'step') tone(out, { from: 240, to: 720, level: 0.1, length: 0.4 });
      if (name === 'land') { tone(out, { from: 170, to: 70, level: 0.3, length: 0.14 }); burst(out, { frequency: 700, level: 0.2, length: 0.08 }); }
    },
    get on() { return on; },
    set day(k) { day = k; },
    get context() { return ctx; },
    get output() { return master; },

    /** Call from a tap or a key press: browsers allow sound only then. False when it did not start. */
    async set(want) {
      on = want;
      if (want && !ctx) open();
      if (!ctx) return true;
      if (want) { // asked for in the press itself, before anything that takes time
        sounding(ctx);
        const started = ctx.resume().catch(() => {});
        if (voices) await decode();
        await Promise.race([started, new Promise((done) => { setTimeout(done, PATIENCE); })]);
        if (!on) return true; // turned off again meanwhile
        if (ctx.state !== 'running') return false;
      }
      const now = ctx.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(master.gain.value, now);
      master.gain.linearRampToValueAtTime(want ? 2 : 0, now + (want ? 0.25 : 0.06)); // silent soon, without a click
      if (!want) for (const id of [...playing.keys()]) hush(id);
      if (!want) { quiet(ctx); setTimeout(() => { if (!on) ctx.suspend(); }, 120); }
      return true;
    },

    /** Feet that touched the ground this frame: { x, z, speed }. */
    steps(landings) {
      if (!on) return;
      for (const l of landings) {
        if (l.heavy || l.knock) { this.event(l.heavy ? 'land' : 'knock', l.x, l.z); continue; }
        const out = place(l.x, 0, l.z);
        const level = 0.05 + Math.min(l.speed, 1) * 0.1;
        burst(out, { frequency: 900 + rand() * 500, q: 0.8, level, length: 0.05 });
        tone(out, { from: 150 + rand() * 25, to: 75, level: level * 1.3, length: 0.07 });
        burst(out, { at: ctx.currentTime + 0.035, frequency: 2400 + rand() * 700, q: 0.7, level: level * 0.3, length: 0.06 });
      }
    },

    /** Once per frame while playing. */
    update(camera, dt, time) {
      if (!on) return;
      if (voices) speak(time);
      const under = playing.size ? 0.3 : 1; // the birds let people talk
      const { listener } = ctx;
      const e = camera.matrixWorld.elements;
      const set = (param, value) => param?.setTargetAtTime(value, ctx.currentTime, 0.03);
      set(listener.positionX, e[12]); set(listener.positionY, e[13]); set(listener.positionZ, e[14]);
      set(listener.forwardX, -e[8]); set(listener.forwardY, -e[9]); set(listener.forwardZ, -e[10]);
      next.bird -= dt;
      next.tick -= dt;
      next.drip -= dt;
      if (drips && next.drip <= 0) {
        next.drip = 0.25 + rand() ** 2 * 2.2;
        if (day < 0.5) { const at = drips[Math.floor(rand() * drips.length)]; const f = 1500 + rand() * 1500; tone(place(at.x, 0.1, at.z, 3), { from: f, to: f * 1.5, level: 0.03 * under, length: 0.05 }); }
      }
      if (machine && next.tick <= 0) {
        next.tick += 1;
        burst(place(machine.x, 0.8, machine.z, 2), { frequency: 1700, q: 6, level: 0.05, length: 0.035 });
      }
      if (next.bird <= 0) {
        next.bird = 2.5 + rand() * 5;
        if (day < 0.5) return;
        const out = place(-8 + rand() * 18, 3, -7 - rand() * 4, 7);
        const base = 2300 + rand() * 1300;
        const notes = 2 + Math.floor(rand() * 3);
        for (let i = 0; i < notes; i += 1) tone(out, { at: ctx.currentTime + i * 0.13, from: base * (1 + rand() * 0.2), to: base * (1.15 + rand() * 0.35), level: 0.035 * under, length: 0.09 });
      }
    },
  };
}
