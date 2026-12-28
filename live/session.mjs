// One conversation between a browser and a provider. It knows nothing about sockets or about which provider it is.
//
// The browser may only: start, type, hold the button and talk, say how much it heard, and stop. It never names a model, a
// voice, instructions or a tool. A provider never answers unless it is asked from here, so answers are counted before they
// cost anything. All clocks and limits are kept here.
//
// To the browser: JSON messages, and sound as binary: a 32-bit answer number, then 16-bit mono samples.
//   ready { mode, sessionMs, answers }   state { state }   you { text }   ending { ms }
//   help { text }: where to get help, to be shown until the next question, whatever becomes of the voice
//   say { n, text?, timing }    cues { n, cues }   said { n }      cut { n }      declined {}      bye { reason }
// From the browser: start { mode }   type { text }   cut {}   talk { on }   heard { n, ms, done }   stop {}
//   and, while the button is held, microphone sound as binary.
//
// `said` means the last sound was sent, not heard. Only the browser knows what was heard.

import { randomUUID } from 'node:crypto';

const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

export class Session {
  /**
   * @param {object} o
   * @param {(message: object) => void} o.send   @param {(bytes: Buffer) => void} o.sendSound
   * @param {(reason: string) => void} o.onEnd   @param {() => number} [o.waiting] bytes the browser has not taken yet
   */
  constructor({ limits, ledger, provider, visitor, send, sendSound, onEnd, waiting = () => 0, now = () => performance.now() }) {
    Object.assign(this, { limits, ledger, provider, visitor, send, sendSound, onEnd, waiting, now });
    this.phase = 'new'; // new, opening, open, over
    this.asked = 0;        // questions put to the provider
    this.n = 0;            // answers it has begun
    this.billed = 0;       // questions whose final bill has arrived
    this.controls = [];
    this.sounds = [];
    this.current = null;   // the answer being said: { n, id, samples, began, cut, sent, over }
    this.held = null;      // since when the button is down
    this.heldMs = 0;       // how long it was down before that
    this.micSamples = 0;
    this.timers = [];
    this.#after(limits.startMs, () => { if (this.phase === 'new') this.end('slow'); });
  }

  /** Asks the ledger something. One that hangs is as good as gone. */
  #ledger(what, ...args) { return this.#inTime((async () => this.ledger[what](...args))()); }

  async #inTime(asked) {
    let timer;
    const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error('the ledger is too slow')), this.limits.storeMs); });
    try { return await Promise.race([asked, late]); } finally { clearTimeout(timer); }
  }

  /** What this has cost: what the provider has billed, and the most it may still bill for every question it hasn't. */
  #cost() { return this.line ? this.line.cost() + (this.asked - this.billed) * this.provider.worstAnswer(this.limits) : 0; }

  #after(ms, f) { const t = setTimeout(f, ms); this.timers.push(t); return t; }

  /** A JSON message from the browser, already read as text. */
  async message(text) {
    if (this.phase === 'over') return;
    const now = this.now();
    this.controls = this.controls.filter((t) => now - t < 1000);
    if (this.controls.push(now) > this.limits.controls) return this.end('misuse');
    let m;
    try { m = JSON.parse(text); } catch { return this.end('misuse'); }
    if (!isObject(m)) return this.end('misuse');
    if (m.type === 'stop') return this.end('stopped');
    if (m.type === 'start') return this.#start(m.mode);
    if (this.phase !== 'open') return this.end('misuse');
    if (m.type === 'type') return this.#type(m.text);
    if (m.type === 'cut') { if (this.#cut()) this.send({ type: 'state', state: 'listening' }); return; }
    if (m.type === 'talk') return this.#talk(m.on);
    if (m.type === 'heard') return this.#heard(m);
    return this.end('misuse');
  }

  async #start(mode) {
    const { limits, provider } = this, id = randomUUID();
    if (this.phase !== 'new' || !limits.modes.includes(mode)) return this.end('misuse');
    this.phase = 'opening';
    this.mode = mode;
    let got;
    this.reserved = provider.worstCase(mode, limits);
    const asked = (async () => this.ledger.reserve({ id, mode, visitor: this.visitor, cost: this.reserved }))();
    try { got = await this.#inTime(asked); } catch { // no ledger, no session. It may have heard us, or hear us later: whenever it does, it can forget it
      const forget = () => this.ledger.settle(id, 0);
      asked.then((late) => late.ok && forget(), forget).catch(() => {});
      return this.end('unavailable');
    }
    if (!got.ok) return this.end(got.reason);
    this.reservation = got.id;
    if (this.phase === 'over') return this.#settle(0); // the visitor left while we asked
    this.#after(limits.sessionMs[mode], () => this.end('time'));
    this.#after(limits.sessionMs[mode] - limits.windDownMs, () => { this.late = true; this.send({ type: 'ending', ms: limits.windDownMs }); });
    this.#after(limits.openMs, () => { if (this.phase === 'opening') this.end('slow'); });
    try {
      this.line = await provider.open({ mode, limits, on: (e) => this.#from(e) });
    } catch (e) { this.#settle(0); return this.#broke(e?.code, e?.until); }
    if (this.phase === 'over') { this.line.close(); this.#settle(this.#cost()); return; } // they left while it was opening
    this.phase = 'open';
    this.firstBy = this.now() + limits.firstMs[mode];
    this.#quiet();
    this.watch = setInterval(async () => {
      const closed = await this.#ledger('closed').catch(() => 'unavailable');
      if (closed) this.end(closed);
      else if (this.waiting() > limits.backlog) this.end('slow');
      else this.#affordable();
    }, limits.checkMs);
    this.send({ type: 'ready', mode, sessionMs: limits.sessionMs[mode], answers: limits.answers[mode] });
  }

  /** A provider that costs more than we reserved is cut off, whatever it says it is doing. */
  #affordable() {
    if (!this.line || this.line.cost() <= this.reserved) return true;
    this.end('budget');
    return false;
  }

  /** Something happened: the quiet clock starts again, once the sound already sent has had time to play. */
  #quiet() {
    clearTimeout(this.quiet);
    if (!this.asked && this.held === null) { this.quiet = this.#after(Math.max(0, this.firstBy - this.now()), () => this.end('quiet')); return; } // a tap asks nothing, so it buys no time
    const c = this.current, playing = c && !c.cut && !c.over ? Math.max(0, (c.samples / this.limits.soundRate) * 1000 - (this.now() - c.began)) : 0;
    this.quiet = this.#after(this.limits.quietMs[this.mode] + playing, () => this.end('quiet'));
  }

  /** The only place an answer is asked for. False when there may be no more. */
  #ask() {
    if (this.late) { this.end('time'); return false; }
    if (this.asked >= this.limits.answers[this.mode]) { this.end('answers'); return false; }
    this.asked++;
    this.#quiet();
    this.send({ type: 'state', state: 'thinking' });
    return true;
  }

  #type(text) {
    if (typeof text !== 'string' || !text.trim() || [...text].length > this.limits.typedCharacters) return this.end('misuse');
    if (this.held !== null) return this.end('misuse');
    this.#cut(); // typing over an answer stops it
    if (this.#ask()) this.line.type(text.trim());
  }

  /** The button went down or up. Down stops the answer; up asks the question, unless it was only a tap. */
  #talk(on) {
    if (typeof on !== 'boolean' || this.mode !== 'voice') return this.end('misuse');
    if (on === (this.held !== null)) return; // already so
    if (on) {
      this.#cut();
      this.held = this.now();
      this.#quiet();
      this.hold = this.#after(this.limits.holdMs, () => this.#talk(false));
      this.line.talk(true);
      this.send({ type: 'state', state: 'listening' });
      return;
    }
    clearTimeout(this.hold);
    const ms = this.now() - this.held, question = ms >= this.limits.tapMs;
    this.held = null;
    this.heldMs += ms;
    if (question && !this.#ask()) return;
    this.line.talk(false, question);
    if (!question) { this.#quiet(); this.send({ type: 'state', state: 'idle' }); }
  }

  /** Microphone sound: whole samples, only while the button is held, and no faster than a microphone makes them. */
  sound(bytes) {
    if (this.phase === 'over') return;
    if (this.phase !== 'open' || this.mode !== 'voice' || !bytes.length || bytes.length % 2) return this.end('misuse');
    const now = this.now();
    this.sounds = this.sounds.filter((t) => now - t < 1000);
    if (this.sounds.push(now) > this.limits.sounds) return this.end('misuse');
    if (this.held === null) return; // the last of it, after the button came up
    this.micSamples += bytes.length / 2;
    const { soundRate, soundAhead } = this.limits;
    if (this.micSamples / soundRate > (this.heldMs + this.now() - this.held) / 1000 + soundAhead) return this.end('misuse');
    this.line.sound(bytes);
  }

  #heard({ n, ms, done }) {
    const c = [this.current, this.cutting].find((x) => x?.n === n);
    if (!Number.isSafeInteger(n) || !Number.isFinite(ms) || ms < 0) return this.end('misuse');
    if (!c || c.over) return; // an older one: too late to matter
    const most = (c.samples / this.limits.soundRate) * 1000, heard = Math.min(ms, most); // nobody hears more than was sent
    if (c.cut) this.line.cut(c.id, heard);
    else if (done !== true || !c.sent) return;
    c.over = true;
    if (!c.cut) { this.#quiet(); this.send({ type: 'state', state: 'idle' }); }
  }

  /** Stops the answer being said, if the visitor can still be hearing one. */
  #cut() {
    const c = this.current;
    if (!c || c.cut || c.over) return false;
    c.cut = true;
    this.cutting = c; // the browser will still say how much of it was heard
    this.send({ type: 'cut', n: c.n });
    return true;
  }

  /** Everything a provider tells us, in one vocabulary. */
  #from(e) {
    if (this.phase === 'over' || !this.#affordable()) return;
    const { limits } = this, c = this.current, same = c && c.id === e.id;
    switch (e.type) {
      case 'transcript': this.send({ type: 'you', text: String(e.text).slice(0, 2000) }); break;
      case 'state': if (this.held === null) this.send({ type: 'state', state: String(e.state) }); break;
      case 'say':
        if (this.n >= this.asked) { this.line.cut(e.id, 0); break; } // nobody asked
        this.n++;
        if (this.held !== null) { this.line.cut(e.id, 0); break; } // the next question has begun already
        this.#cut();
        this.current = { n: this.n, id: e.id, samples: 0, began: this.now(), cut: false, sent: false, over: false };
        this.#quiet();
        this.send({ type: 'say', n: this.n, timing: e.timing === true, ...(e.text && { text: String(e.text).slice(0, limits.answerCharacters * 2) }) });
        break;
      case 'sound': {
        if (!same || c.cut || c.sent) break; // late sound for an answer that was cut goes nowhere
        const room = (limits.answerMs / 1000) * limits.soundRate - c.samples, samples = Math.min(room, e.pcm.length >> 1);
        if (samples <= 0) { this.#said(c); this.line.cut(c.id, limits.answerMs); break; } // long enough: stop paying for more
        c.samples += samples;
        const head = Buffer.alloc(4);
        head.writeUInt32LE(c.n);
        this.sendSound(Buffer.concat([head, e.pcm.subarray(0, samples * 2)]));
        this.#quiet();
        if (this.waiting() > limits.backlog) this.end('slow');
        break;
      }
      case 'help': this.send({ type: 'help', text: String(e.text).slice(0, limits.answerCharacters * 2) }); break;
      case 'cues': if (same && !c.cut) this.send({ type: 'cues', n: c.n, cues: e.cues }); break;
      case 'said': if (same && !c.cut) this.#said(c); break;
      case 'billed': this.billed = Math.min(this.asked, this.billed + 1); break; // cost() now holds all of one more answer
      case 'declined': this.send({ type: 'declined' }); this.send({ type: 'state', state: 'idle' }); break; // this question only
      case 'broke': this.#broke(e.code, e.until); break;
      default: // a new kind of event from a provider is not the visitor's problem
    }
  }

  #said(c) {
    if (c.sent) return;
    c.sent = true;
    this.send({ type: 'said', n: c.n });
  }

  /**
   * money: the balance is empty, or a budget is spent. key: ours was refused. Either closes the service for everybody, so an
   * adapter must be sure. When it knows the moment the budget is whole again (`until`, within a day), the service rests till then.
   */
  async #broke(code, until) {
    if (code === 'busy') return this.end('busy'); // the provider has no room now, which is nobody's fault
    const rest = code === 'money' ? Math.min(86_400_000, Math.ceil(until - Date.now())) : 0, why = rest > 0 ? 'resting' : 'provider';
    if (code === 'money' || code === 'key') await this.#ledger('shut', rest > 0 ? rest : undefined, why).catch(() => {});
    this.end(why);
  }

  async #settle(cost) {
    if (!this.reservation) return;
    const id = this.reservation;
    this.reservation = null;
    await this.#ledger('settle', id, cost).catch(() => {}); // it keeps the worst case then
  }

  /** The only way out, whatever happened. Safe to call twice. */
  end(reason) {
    if (this.phase === 'over') return;
    this.phase = 'over';
    this.timers.forEach(clearTimeout);
    clearInterval(this.watch);
    try { this.line?.close(); } catch { /* it had already gone */ }
    this.send({ type: 'bye', reason });
    this.cost = this.#cost();
    if (this.line) this.#settle(this.cost); // still opening: #start settles it
    this.onEnd(reason);
  }
}
