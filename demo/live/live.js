// A conversation that is happening now, performed by five bodies. The live service (live/) sends an answer as sound and
// mouth times; this page plays it, writes it down as voice.* messages, and draws every body from those, the way it
// draws a recording. Nothing is asked of the service, and no microphone opens, before the visitor presses something.

import '../../voice/as-talk.js';
import { dress } from '../voice/look.js';
import { blinksAt, Tracks } from '../../voice/face.js';
import { captionPages, cutShort } from '../../voice/live.js';
import { FORMAT, Performance } from '../../voice/performance.js';
import { quiet, silentHint, sounding } from '../../voice/sound.js';
import { makeBodies } from './bodies.js';
import { openMic } from './mic.js';
import { Player } from './player.js';

const AGENT = 'juno', $ = (id) => document.getElementById(id), still = matchMedia('(prefers-reduced-motion: reduce)');
const SERVICE = document.body.dataset.liveService;
const wall = $('wall'), talk = document.querySelector('as-talk'), go = $('go'), hold = $('hold'), question = $('question');
const put = (el, text) => { if (el.textContent !== text) el.textContent = text; };
// The line above the question. Where to get help, when the last question asked for it, stands there alone until the next one:
// nothing beside it may sound as if somebody in danger were turned away.
let help = '', message = '', offer = false, resting = false, asked = false;
let calm = false; // nobody smiles from the moment we say where to get help until an answer that doesn't need to
function status(text, recording = false) { message = text; offer = recording; tell(); }
function tell() {
  const rest = resting && !help, typing = $('ask').contains(document.activeElement);
  const said = help || message, news = said && said !== $('status').textContent;
  put($('status'), said);
  $('play').hidden = !offer || !!help || talk.playing || !talk.script; // no button before there is something to play
  question.disabled = go.disabled = rest; // nothing to ask today
  $('chips').hidden = rest || !!help;
  if (rest && typing) $('play').focus({ preventScroll: true });
  if (news && asked) $('status').scrollIntoView({ block: 'nearest' }); // never on opening: only after the visitor asked something
}
dress(talk);
talk.buttons.interrupt.hidden = talk.buttons.replay.hidden = talk.buttons.save.hidden = talk.buttons.captions.hidden = talk.captions.hidden = true; // this page has its own captions, always on

const GOODBYE = {
  budget: `The live demo has used its money for now. More comes free every four hours.`,
  resting: `The live demo is resting for today. It will be back tomorrow.`,
  busy: `Juno is busy with other visitors. Try again in a minute.`,
  visitor: `That was your last live talk for today.`,
  already: `Juno is already talking with others on your network. Try again in a minute.`,
  time: 'That’s all the time for this talk. Ask again to start another.', answers: 'That was the last answer in this talk. Ask again to start another.',
  slow: `That took too long. Try again.`,
  quiet: 'Juno stopped waiting. Ask again to start another talk.', stopped: '', left: '',
};
const CLOSED = 'The live demo is closed right now.'; // the switch, the provider, or no answer at all
const AGAIN = ['time', 'answers', 'quiet', 'stopped', 'left']; // it only ended: the visitor can go on. After any other end the recording is offered

/* ---------- what is being performed ---------- */

let live, tracks, zero;
function fresh() { live = new Performance({ type: 'performance', format: FORMAT }); tracks = new Tracks(live); zero = performance.now(); }
fresh();
const clock = () => Math.max(live.last, performance.now() - zero);
const add = (type, data) => { try { live.add({ at: clock(), type, agent: AGENT, data }); } catch (e) { console.warn(e); } };

let state = 'idle';
function show(next) { if (next === state) return; state = next; add('state.changed', { state }); }

/* ---------- the line to the service ---------- */

const player = { it: null, get now() { return this.it?.now ?? null; } }; // made inside the first press
let line = null, voices = false, microphone = null, askedAt = null, cutAt = null, session = 0;
const answers = new Map(); // number → { id, cues, started }
const send = (m) => line?.ws.readyState === WebSocket.OPEN && line.ws.send(JSON.stringify(m));

function connect(mode) {
  return new Promise((ok, no) => {
    const ws = new WebSocket(`${SERVICE.replace(/^http/, 'ws')}/talk`), mine = { ws, mode, left: null, reason: null };
    ws.binaryType = 'arraybuffer';
    line = mine;
    session++;
    answers.clear();
    ws.onopen = () => ws.send(JSON.stringify({ type: 'start', mode }));
    ws.onclose = () => { no(new Error(mine.reason ?? 'closed')); if (line === mine) over(mine.reason ?? 'closed'); };
    ws.onmessage = ({ data }) => {
      if (line !== mine) return;
      if (typeof data !== 'string') { player.it.push(new DataView(data).getUint32(0, true), new Int16Array(data, 4)); return; }
      const m = JSON.parse(data);
      if (m.type === 'bye') mine.reason = m.reason;
      if (m.type === 'ready') { mine.left = m.answers; ok(); }
      hear(m);
    };
  });
}

function hear(m) {
  if (m.type === 'state') show(m.state);
  else if (m.type === 'you') { add('voice.input', { speaking: false }); note('You', m.text); }
  else if (m.type === 'declined') { askedAt = null; quiet(player); calm = true; help = ''; status('Juno can’t answer that one. If you may be in danger, call your local emergency number or a crisis line. Otherwise, try something else.'); }
  else if (m.type === 'help') { calm = true; help = m.text; status(''); }
  else if (m.type === 'ending') status(`About ${Math.round(m.ms / 1000)} seconds left.`);
  else if (m.type === 'say') {
    calm = !!help;
    answers.set(m.n, { id: `${session}.${m.n}`, text: m.text, cues: [], started: false });
    player.it.start(m.n);
    if (!$('status').textContent) status(silentHint());
    put($('f-timing'), m.timing ? 'from the service' : 'our own listener');
    if (!m.timing) player.it.listen((cue) => { const n = player.now?.n; if (n) cues(n, [cue]); }).catch((e) => console.warn('no mouth times:', e));
  } else if (m.type === 'cues') cues(m.n, m.cues);
  else if (m.type === 'said') player.it.finish(m.n);
}

/** Mouth times wait until the first sound is heard: only then does the utterance exist. */
function cues(n, list) {
  const a = answers.get(n);
  if (!a) return;
  if (a.started) add('voice.cues', { utterance: a.id, cues: list }); else a.cues.push(...list);
}

/** Compares what the player says with what has been written down, and writes down the difference. */
function follow() {
  const p = player.now, a = p && answers.get(p.n);
  if (!a || !p.begun) return;
  if (!a.started) {
    a.started = true;
    add('voice.start', { utterance: a.id, ...(a.text && { text: a.text }) });
    if (a.cues.length) add('voice.cues', { utterance: a.id, cues: a.cues });
    if (askedAt) { last.firstMs = performance.now() - askedAt; last.firstN = (last.firstN ?? 0) + 1; put($('f-first'), `${((performance.now() - askedAt) / 1000).toFixed(2)} s`); askedAt = null; }
  }
  if (p.done) { // the last sound has been heard
    add('voice.end', { utterance: a.id, reason: 'completed', heard: p.ms });
    send({ type: 'heard', n: p.n, ms: p.ms, done: true });
    note('Juno', live.utterances.get(a.id).words.map((w) => w.word).join(' ') || a.text);
    player.it.drop();
    quiet(player);
    return;
  }
  const s = live.speech(AGENT, clock());
  if (s && (s.playing !== p.playing || Math.abs(s.position - p.ms) > 20)) add('voice.clock', { utterance: a.id, position: p.ms, playing: p.playing });
}

/** Stops the answer here, at once. The caller tells the service, and then sends what this returns. */
function hush() {
  const p = player.now, a = p && answers.get(p.n);
  if (!a) return null;
  cutAt = performance.now();
  const ms = player.it.cut();
  quiet(player);
  if (a.started) { add('voice.end', { utterance: a.id, reason: 'interrupted', heard: ms }); note('Juno', `${cutShort(live.caption(AGENT, clock()).words, ms).map((w) => w.word).join(' ')} (cut off)`); }
  return { type: 'heard', n: p.n, ms, done: false };
}
const cutIn = () => { const heard = hush(); if (!heard) return false; send({ type: 'cut' }); send(heard); show('listening'); return true; };

function over(reason) {
  const spoke = line?.mode === 'voice';
  hush();
  cutAt = null; // nobody pressed anything
  line = null;
  microphone?.stop();
  microphone = null;
  quiet(player);
  if (talk.playing) sounding(talk); // the recording was using the microphone's setting
  hold.hidden = true;
  hold.classList.remove('down');
  add('voice.input', { speaking: false });
  const closed = !(reason in GOODBYE) || ['budget', 'resting'].includes(reason);
  show(closed ? 'offline' : 'idle');
  resting = reason === 'resting';
  status(spoke && ['busy', 'visitor'].includes(reason) ? 'No more voice talks right now. Type to Juno instead: it still answers aloud.' : GOODBYE[reason] ?? CLOSED, !AGAIN.includes(reason));
  $('voice').hidden = !voices || closed;
  put($('f-left'), '–');
}

/* ---------- what the visitor can do ---------- */

function note(who, text) { if (!text) return; const p = document.createElement('p'); p.textContent = `${who}: ${text}`; $('log').append(p); }

let opening = null;
/** Joins the service if we are not joined yet. Must begin inside a press, so that sound may start. */
function join(mode) {
  if (line?.left !== null && line && line.ws.readyState === WebSocket.OPEN) return Promise.resolve();
  if (talk.playing) talk.pause();
  player.it ??= new Player();
  player.it.wake();
  status('');
  return (opening ??= connect(mode).finally(() => { opening = null; }));
}

async function ask(text) {
  text = text.trim();
  if (!text) { cutIn(); return; }
  question.value = '';
  asked = true;
  help = '';
  resting = false; // the service says so again if it still is
  status('');
  sounding(player); // an iPhone on silent plays it then. Said inside the press
  try { await join('text'); } catch { return; } // over() has said why
  const heard = hush();
  sounding(player); // stopping the last answer let go of it
  send({ type: 'type', text });
  if (heard) send(heard);
  askedAt = performance.now();
  line.left--;
  put($('f-left'), String(line.left));
  note('You', text);
}
$('ask').addEventListener('submit', (e) => { e.preventDefault(); if (!opening) ask(question.value); });
$('chips').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && !opening) ask(b.textContent); });

$('mic').addEventListener('click', async () => {
  if (opening) return;
  player.it ??= new Player();
  player.it.wake();
  try { microphone = await openMic((sound) => { if (hold.classList.contains('down') && line?.ws.readyState === WebSocket.OPEN) line.ws.send(sound); }); } catch (e) {
    status(e.name === 'NotAllowedError' ? 'Your browser didn’t allow the microphone. You can still type.' : 'No microphone was found. You can still type.');
    return;
  }
  if (line) { const old = line; line = null; hush(); const gone = new Promise((r) => { old.ws.addEventListener('close', r); }); old.ws.close(); await gone; await new Promise((r) => { setTimeout(r, 100); }); } // a typed talk: this one is another
  const mic = microphone;
  try { await join('voice'); } catch { mic.stop(); return; }
  $('voice').hidden = true;
  hold.hidden = false;
  hold.focus();
});

function down() {
  if (!microphone || hold.classList.contains('down')) return;
  hold.classList.add('down');
  microphone.on = true;
  const heard = hush();
  send({ type: 'talk', on: true });
  if (heard) send(heard);
  add('voice.input', { speaking: true });
  show('listening');
  hold.since = performance.now();
}
function up() {
  if (!hold.classList.contains('down')) return;
  hold.classList.remove('down');
  if (microphone) microphone.on = false;
  add('voice.input', { speaking: false });
  send({ type: 'talk', on: false });
  if (performance.now() - hold.since < 250 || !line) return; // a tap only stops the answer
  askedAt = performance.now();
  line.left--;
  put($('f-left'), String(line.left));
}
hold.addEventListener('pointerdown', (e) => { if (e.button) return; hold.setPointerCapture(e.pointerId); down(); });
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur']) hold.addEventListener(type, up);
hold.addEventListener('contextmenu', (e) => e.preventDefault());
hold.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) down(); } });
hold.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); up(); } });
addEventListener('visibilitychange', () => { if (document.hidden) up(); });
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { cutIn(); return; }
  if (e.key !== ' ' || e.target.closest?.('input, button, a, summary, as-talk') || !player.now) return;
  e.preventDefault();
  cutIn();
});
addEventListener('pagehide', () => line?.ws.close());

const figures = [...wall.querySelectorAll('figure')];
wall.addEventListener('click', (e) => {
  const f = e.target.closest('figure');
  if (!f) return;
  if (f.classList.contains('big')) { if (!e.target.closest('button')) cutIn(); return; }
  for (const x of figures) { x.classList.toggle('big', x === f); x.querySelector('button').setAttribute('aria-pressed', String(x === f)); }
});
talk.addEventListener('change', () => {
  tell();
  if (!talk.playing) return;
  if (player.now) cutIn(); // one voice at a time
  if (wall.getBoundingClientRect().top < 0) wall.scrollIntoView({ block: 'start', behavior: still.matches ? 'auto' : 'smooth' });
});
$('play').addEventListener('click', () => { talk.play(); talk.buttons.play.focus({ preventScroll: true }); });
$('told').addEventListener('toggle', async (e) => { const pre = e.target.querySelector('pre'); if (!pre.textContent) pre.textContent = await (await fetch(new URL('juno.txt', import.meta.url))).text(); });

/* ---------- drawing ---------- */

const { bodies, faces, ready, all } = makeBodies(wall);
const tiles = Object.fromEntries(['toy', 'line', 'buddy', 'drawn', 'pixels'].map((n) => [n, wall.querySelector(`.${n} .body`)]));
const gazes = Object.fromEntries(Object.keys(tiles).map((n) => [n, { x: 0, y: 0 }]));
let target = null, before = performance.now(), last = {};
addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') target = [e.clientX, e.clientY]; }, { passive: true });
document.documentElement.addEventListener('pointerleave', () => { target = null; });

function look(now, straight) {
  const ease = 1 - Math.exp(-Math.min(100, now - before) / 80);
  before = now;
  for (const [name, g] of Object.entries(gazes)) {
    let x = 0, y = 0;
    if (straight || still.matches) { g.x = g.y = 0; continue; }
    if (state === 'thinking') { x = 0.7; y = -0.8; } // up and away, all five the same
    else if (target) { const r = tiles[name].getBoundingClientRect(); x = Math.tanh((target[0] - r.left - r.width / 2) / 220); y = Math.tanh((target[1] - r.top - r.height / 2) / 180); }
    g.x += (x - g.x) * ease;
    g.y += (y - g.y) * ease;
  }
}

function frame() {
  requestAnimationFrame(frame);
  if (player.it) follow();
  const now = performance.now(), recorded = talk.playing && talk.live, source = recorded ? talk.live : live, t = recorded ? talk.now : clock();
  const s = source.at(AGENT, t), offline = state === 'offline' && !recorded, startled = !recorded && (state === 'listening' || s.userSpeaking);
  look(now, startled);
  const c = source.caption(AGENT, t), said = c.cut ? cutShort(c.words, s.ended.heard) : s.talking ? c.words.slice(0, c.now + 1) : c.words;
  const with_ = { tracks: recorded ? talk.tracks : tracks, words: said, reduced: still.matches, wide: startled ? 1 : 0, blink: offline || (!startled && !still.matches && blinksAt(AGENT, now)), calm: calm && !recorded };
  const moving = {};
  for (const [name, draw] of bodies) moving[name] = draw(s, t, { ...with_, gaze: gazes[name] });
  if (cutAt !== null && !Object.values(moving).some(Boolean)) { put($('f-shut'), `${Math.round(performance.now() - cutAt)} ms`); last.shutMs = performance.now() - cutAt; last.shutN = (last.shutN ?? 0) + 1; cutAt = null; }
  wall.classList.toggle('offline', offline);
  $('caption').hidden = offline && !help; // nothing to caption, and the reason fits on a phone's first screen
  const speaking = !!player.now?.begun, shown = recorded ? (s.talking ? 'speaking' : 'listening') : speaking && calm ? 'speaking' : speaking && !['offline', 'thinking'].includes(state) ? (state === 'idle' ? 'speaking' : state) : state;
  put($('state'), shown);
  put($('f-state'), shown);
  put($('f-shape'), s.viseme);
  put($('caption'), !recorded && state === 'thinking' ? '…' : captionPages(said, 74).at(-1)?.map(([w]) => w.word).join(' ') ?? '');
  put(go, speaking && !question.value.trim() ? 'Cut in' : 'Ask');
  go.hidden = !hold.hidden && !question.value.trim(); // the big button does both when there is a microphone
  last = { ...last, calm: with_.calm, state: shown, talking: s.talking, playing: s.playing, position: s.position, viseme: s.viseme, moving, costMs: performance.now() - now };
}

/** Is it open? Asked once, so that the page can say no before anybody types. */
async function check() {
  try {
    const res = await fetch(`${SERVICE}/status`, { mode: 'cors', credentials: 'omit', signal: AbortSignal.timeout(8000) }), s = await res.json();
    voices = s.modes.includes('voice') && !!navigator.mediaDevices?.getUserMedia;
    for (const el of document.querySelectorAll('.who-answers')) el.textContent = s.provider;
    if (!s.open) { show('offline'); resting = s.resting === true; status(resting ? GOODBYE.resting : CLOSED, true); return; }
    $('voice').hidden = !voices;
  } catch { show('offline'); status(CLOSED, true); }
}
ready.then(() => { frame(); check(); });

/** For the checks. */
window.live = { player, talk, faces, ready: all, get last() { return last; }, get performance() { return live; }, get line() { return line; } };
