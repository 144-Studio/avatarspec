// One drawn character. It looks where you point if its package has a face made of parts.
import { Face } from '/voice/face.js';
import { Look, glanceAt } from '/voice/turn.js';
import { middle, pointing } from '/gallery/voice/pointer.js';
import { $, all, calm, data, getJson, say, spoken, states, talks } from './page.js';

const who = $('who');
const img = who.querySelector('img');
const resting = { talking: false, state: 'idle' };
const look = new Look();
let mode = 'idle';
let saying = false;
let turn = 0;

// At rest it is made of parts, so it can look around; every other state is the package's own picture or loop.
let face = null;
const made = data.face ? getJson(data.face).then(async (file) => {
  const f = new Face(file, data.slug);
  await f.ready;
  face = f;
  face.element.hidden = mode !== 'idle';
  who.append(face.element);
  requestAnimationFrame(loop);
}) : Promise.resolve(); // pictures alone: nothing to turn, and no button that talks
made.catch((e) => console.error('face:', e)); // the picture stays, and the button says what happened

function see(now) {
  const to = calm.matches ? null : pointing(now);
  const [x, y, w] = middle(who);
  const at = to && [(to[0] - x) / (w * 0.75), (to[1] - y) / (w * 0.75)].map((v) => Math.max(-1, Math.min(1, v)));
  look.at(now, calm.matches ? null : at ?? glanceAt(data.slug, now));
  face.look = look;
}
function loop(now) {
  requestAnimationFrame(loop);
  if (saying || mode !== 'idle' || document.hidden) return;
  see(now);
  face.draw(resting, null, now, { reduced: calm.matches });
}

async function show(s) {
  turn += 1;
  const me = turn;
  const next = new Image();
  next.src = calm.matches || s === 'idle' ? data.stills[s] : data.loops[s] ?? data.stills[s];
  const ok = await next.decode().then(() => true, () => false);
  if (me !== turn) return;
  say(ok ? '' : data.say.cannotDraw);
  if (!ok) return;
  mode = s;
  img.src = next.src;
  img.alt = `${data.title}, ${spoken(s)}`;
  if (face) face.element.hidden = s !== 'idle';
  for (const i of all('.sizes img')) i.src = data.stills[s];
}
const mark = states(show);
calm.addEventListener('change', () => show(mode));

talks({
  start: async () => {
    await made;
    turn += 1;
    saying = true;
    mode = 'speaking';
    mark(mode);
    face.element.hidden = false;
  },
  frame: (s, tracks, t) => { see(performance.now()); face.draw(s, tracks, t, { reduced: calm.matches }); },
  end: () => { saying = false; mark('idle'); show('idle'); },
});
