// Keeps one mind connected to the bridge for as long as the world runs, and hands its moves over from act.sh, so an
// agent that can only run commands does not start a program, or open a connection, for every move.
//
//   node tools/worlds/mind.mjs nova        start one for each mind, and leave it running
//   sh tools/worlds/act.sh nova ...        see that file
//
// It joins with the first move, and that move is answered once everybody is there and the clock has started.
// A move arrives as a small file, .temp/minds/nova/<n>.ask: verb, target, words, a line each. The answer goes beside it.

import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const id = process.argv[2];
if (!/^[a-z0-9_-]{1,40}$/.test(id || '')) throw new Error('name a mind, such as nova');
const temp = fileURLToPath(new URL('../../.temp/', import.meta.url));
const card = JSON.parse(readFileSync(join(temp, 'bridge.json'), 'utf8'));
const dir = join(temp, 'minds', id);
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true, mode: 0o700 });

const headers = { Authorization: `Bearer ${card.keys[id]}`, 'Content-Type': 'application/json' };
const named = (target) => { const [kind, who] = target.split(':'); return kind === 'agent' ? (who === id ? 'you' : who) : `the ${who}`; };
const scene = ({ self, others }) => `you are ${self.at ? `at ${named(self.at)}` : 'between places'}${self.holding ? ', holding it' : ''}; ${others.map((o) => `${o.agent} ${o.metres} m away${o.at ? ` at ${named(o.at)}` : ''}${o.holding ? ', holding it' : ''}${o.walking ? ', walking' : ''}${o.looking === `agent:${id}` ? ', looking at you' : ''}`).join('; ')}`;
const OVER = ['done', 'failed', 'refused', 'cancelled'];

/** News as somebody standing there would tell it. */
function words(m, asked) {
  if (m.type === 'act.offer') return `you can now: ${m.data.map((o) => `${o.verb}${o.target ? ` ${o.target}` : ''}`).join(', ')}`;
  if (m.type === 'act.percept') {
    const { kind, agent, came, name, toward, object, text, cut } = m.data;
    if (kind === 'heard') return `${agent} said: ${JSON.stringify(text)}${cut ? ' (cut off)' : ''}`;
    if (kind === 'event') return `the ${object} is ${name}`;
    if (kind === 'near') return came ? `${agent} is walking over to you` : `${agent} is close to you`;
    return kind === 'left' ? `${agent} is no longer close` : `${agent} made a gesture: ${name}${toward ? `, looking at ${named(toward)}` : ''}`;
  }
  if (m.type === 'act.result' && OVER.includes(m.data.status) && asked.has(m.data.id)) return `your ${asked.get(m.data.id)}: ${m.data.status}${m.data.reason ? ` (${m.data.reason})` : ''}`;
  return null;
}

const news = []; // told on the next answer
const asked = new Map(); // move -> how to call it
const open = new Set(); // moves waiting for an answer
let here = null;
let now = 0;
let closed = false;
let opened = false;

function reply(move) {
  open.delete(move);
  const lines = [...news.splice(0), ...(here ? [`[${now} s] now: ${scene(here)}`] : []), ...(closed ? ['The world has closed.'] : [])];
  writeFileSync(join(dir, `${move.n}.tmp`), `${lines.join('\n')}\n`);
  renameSync(join(dir, `${move.n}.tmp`), join(dir, `${move.n}.answer`));
}

function take({ time, here: scene, message }) {
  now = time;
  here = scene;
  if (!message) return;
  if (message.type === 'world.open') { opened = true; news.push('The world is open.'); for (const move of open) { move.until += Date.now() - move.from; if (!move.verb) reply(move); } return; }
  const text = words(message, asked);
  if (text) news.push(`[${message.time} s] ${text}`);
  const heard = message.type === 'act.percept' && ['heard', 'event'].includes(message.data.kind);
  for (const move of open) {
    if (message.type === 'act.result' && message.data.id === move.id && move.wait && message.data.status === 'running') { news.push(`[${message.time} s] you hold on, and wait; you can talk meanwhile`); setTimeout(() => { if (open.has(move)) reply(move); }, 700); } else if (message.type === 'act.result' && message.data.id === move.id && OVER.includes(message.data.status)) {
      if (move.verb === 'say' && message.data.status !== 'refused') { move.said = true; move.until = Date.now() + 5000; } else reply(move); // after speaking, wait a moment for an answer
    } else if (heard && (!move.verb || move.said)) reply(move);
  }
}

async function start(n) {
  const [verb, target, ...rest] = readFileSync(join(dir, `${n}.ask`), 'utf8').trimEnd().split('\n');
  rmSync(join(dir, `${n}.ask`));
  const text = rest.join(' ').trim();
  const move = { n, from: Date.now(), wait: verb === 'use' && text === 'wait', id: `m${n}`, verb: verb === 'listen' ? '' : verb, until: Date.now() + (verb === 'listen' ? 7000 : 16000) };
  open.add(move);
  if (!move.verb) { if (news.some((l) => / said: | is wound$/.test(l))) reply(move); return; }
  asked.set(move.id, [verb, target].filter(Boolean).join(' '));
  const args = { ...(verb === 'say' ? { text } : {}), ...(move.wait ? { wait: 12 } : {}) };
  const res = await fetch(`${card.url}/mind/${id}`, { method: 'POST', headers, body: JSON.stringify({ id: move.id, verb, ...(target ? { target } : {}), args }) }).catch(() => null);
  if (!res?.ok) { news.push(res ? (await res.json()).error : 'nobody answered'); reply(move); }
}

console.log(`${id} is ready`);
while (!readdirSync(dir).some((f) => f.endsWith('.ask'))) await new Promise((ok) => { setTimeout(ok, 40); });
const stream = await fetch(`${card.url}/mind/${id}/stream`, { headers });
if (!stream.ok) throw new Error((await stream.json()).error);
console.log(`${id} is connected`);
const timer = setInterval(() => {
  for (const f of readdirSync(dir)) if (f.endsWith('.ask')) start(f.slice(0, -4));
  for (const move of open) if (opened && Date.now() > move.until) reply(move);
}, 40);
let rest = '';
try {
  for await (const part of stream.body.pipeThrough(new TextDecoderStream())) {
    const lines = (rest + part).split('\n');
    rest = lines.pop();
    for (const l of lines) if (l) take(JSON.parse(l));
  }
} catch { /* the bridge went away: the same as closing */ }
closed = true;
for (const move of open) reply(move);
clearInterval(timer);
setTimeout(() => { rmSync(dir, { recursive: true, force: true }); }, 1500); // whoever is reading an answer can finish
