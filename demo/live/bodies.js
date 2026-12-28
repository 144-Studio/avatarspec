// The five bodies from the Wall (demo/wall/wall.js), for a conversation that is happening now. Each is a function that
// draws one moment: draw(s, t, { tracks, words, reduced, gaze, wide, blink, calm }), and says whether its mouth is open.
// calm: it doesn't smile, because somebody may be in danger. Every body uses a face it already has.

import { captionPages } from '../../voice/live.js';
import { Face } from '../../voice/face.js';
import { SETS } from '../../voice/mouth.js';

/** A face file with its eyes taken out, so that the page can draw them, and its mouth shut while it listens. */
const EYES = new Set(['eye', 'white', 'pupil', 'lid']);
const blind = (data) => {
  const { turn } = data, { sil } = SETS[data.set], looks = Object.fromEntries(Object.entries(turn.looks).map(([k, l]) => [k, l.filter((p) => !EYES.has(turn.parts[p].kind))]));
  looks.listening = looks[sil] ?? looks[`${sil}.0`];
  return { ...data, lid: undefined, turn: { ...turn, looks } };
};
const faces = {}; // for the checks
async function load(name, change = (d) => d) {
  const res = await fetch(new URL(`../voice/faces/${name}.json`, import.meta.url), { mode: 'same-origin' });
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  const f = new Face(blind(change(await res.json())), 'juno');
  await f.ready;
  return (faces[name] = f);
}
const open = (f) => !['idle', 'listening', f.closed].includes(f.now.split(' ')[0]);

function textLine(figure) {
  const eyes = figure.querySelector('.eyes i'), words = figure.querySelector('.words'), MOUTH = { closed: '-', teeth: '=', open: 'o', wide: 'O', round: 'o', pucker: '.' };
  const set = (el, text) => { if (el.textContent !== text) el.textContent = text; };
  return (s, t, { tracks, words: said, reduced, gaze, wide, blink, calm }) => {
    const shape = s.talking && s.playing ? tracks.shape('shapes-6', s.utterance, s.position).shape : 'closed', eye = blink ? '-' : wide ? 'O' : '•';
    set(eyes, `${eye}${s.talking ? MOUTH[shape] : wide ? '_' : calm ? '-' : '‿'}${eye}`);
    eyes.style.transform = reduced ? '' : `translate(${(gaze.x * 0.35).toFixed(2)}ch, ${(gaze.y * 0.12).toFixed(3)}em)`;
    set(words, captionPages(said, 50).at(-1)?.map(([w]) => w.word).join(' ') ?? '');
    return shape !== 'closed';
  };
}

const eyeImage = (art) => { const img = new Image(); img.alt = ''; img.className = 'eye'; img.draggable = false; img.src = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-10 -10 20 20" width="256" height="256">${art}</svg>`)}`; return img; };

/** What a face is given: when it must not smile, its shut mouth at rest; or, if all its mouths smile, its resting face, which has none. */
const posed = (s, calm, smiles) => (!calm ? s : smiles ? { ...s, talking: false, ended: null, userSpeaking: false, state: 'idle' } : { ...s, state: 'listening' });

async function drawn(body, name, { at, art, wideArt = art, grow = 1, reach, smiles = false }) {
  const f = await load(name);
  const pairs = at.map(([x, y]) => [art, wideArt].map((a) => { const img = eyeImage(a); img.style.left = `${x - 10}%`; img.style.top = `${y - 10}%`; f.element.append(img); return img; }));
  await Promise.all(pairs.flat().map((i) => i.decode()));
  body.append(f.element);
  return (s, t, { tracks, reduced, gaze, wide, blink, calm }) => {
    f.draw(posed(s, calm, smiles), tracks, t, { reduced });
    const size = wide ? grow : 1, move = `translate(${(gaze.x * reach[0] * 5).toFixed(1)}%, ${(gaze.y * reach[1] * 5).toFixed(1)}%) scale(${size}, ${blink ? 0.1 : size})`;
    for (const [normal, big] of pairs) {
      normal.style.visibility = wide ? 'hidden' : 'visible';
      big.style.visibility = wide ? 'visible' : 'hidden';
      normal.style.transform = big.style.transform = move;
    }
    return open(f);
  };
}

async function sprite(canvas) {
  const DOWN = 'M0 0v1h3v1h1V1H3V0z', ROW = 100 / 16; // at rest the corner of its mouth turns up here, not down
  const f = await load('pixel-art', (d) => ({ ...d, turn: { ...d.turn, parts: d.turn.parts.map((p) => (p.art.includes(DOWN) ? { ...p, box: [p.box[0], p.box[1] - ROW, p.box[2], p.box[3] + ROW], art: p.art.replace(DOWN, 'M0 0h3v1H0zM3-1h1v1H3z') } : p)) } }));
  const c = canvas.getContext('2d'), PX = canvas.width / 16, big = new OffscreenCanvas(canvas.width, canvas.height), step = (v) => (v < -0.33 ? -1 : v > 0.33 ? 1 : 0);
  const dot = (colour, x, y, w = 1, h = 1) => { c.fillStyle = colour; c.fillRect(x * PX, y * PX, w * PX, h * PX); };
  let before = '';
  return (s, t, { tracks, reduced, gaze, wide, blink, calm }) => {
    f.draw(posed(s, calm), tracks, t, { reduced });
    const hop = reduced || !open(f) ? 0 : 1, x = step(gaze.x), y = gaze.y > 0.2 ? 1 : 0, key = [f.now, hop, x, y, wide, blink].join();
    if (key === before) return open(f);
    before = key;
    f.paint(big);
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.drawImage(big, 0, -hop * PX);
    dot('#ffc425', 2, 15, 12);
    for (const left of [4, 9]) {
      if (blink) { dot('#603a14', left, 6 - hop, 3); continue; }
      dot('#ffffff', left, (wide ? 4 : 5) - hop, 3, wide ? 4 : 2);
      dot('#3b2a22', left + 1 + x, (wide ? 5 : 5 + y) - hop, 1, wide ? 2 : 1);
    }
    return open(f);
  };
}

/** Fills the five figures inside `root`. The 3D one is heavy, so it joins later and a picture stands in. */
export function makeBodies(root) {
  const bodies = new Map([['line', textLine(root.querySelector('.line'))]]), body = (n) => root.querySelector(`.${n} .body`);
  const add = (name, making) => making.then((draw) => { bodies.set(name, draw); });
  const ready = Promise.all([
    add('buddy', drawn(body('buddy'), 'gritty-sphinx', { smiles: true, at: [[54.67, 33.33], [78.67, 33.33]], art: '<circle r="7.5" fill="#1d1721"/>', grow: 1.22, reach: [3.4, 3] })),
    add('drawn', drawn(body('drawn'), 'bears', {
      at: [[38, 44.1], [61.2, 43.1]], reach: [1.7, 1.3],
      art: '<circle r="3.9" fill="#fff"/><circle r="3.2" fill="#2b201d"/><circle cx="-1.1" cy="-1.2" r="1.1" fill="#fff"/>',
      wideArt: '<circle r="5" fill="#fff"/><circle r="3.3" fill="#2b201d"/><circle cx="-1.1" cy="-1.2" r="1.1" fill="#fff"/>',
    })),
    add('pixels', sprite(root.querySelector('.pixels canvas'))),
  ]);
  const toy = ready.then(() => import('../wall/toy.js')).then(({ createToy }) => createToy(root.querySelector('.toy canvas'), new URL('../wall/understudy-stack.vrm', import.meta.url))).then((draw) => {
    bodies.set('toy', (s, t, how) => draw(s, t, { ...how, plain: how.calm }));
    requestAnimationFrame(() => requestAnimationFrame(() => root.querySelector('.toy').classList.add('ready')));
  }).catch((e) => { console.warn('the 3D character stays a picture:', e); });
  return { bodies, faces, ready, all: Promise.all([ready, toy]) };
}
