// Builds the talking 2D faces in demo/voice/faces/ from the sample packages.
//   node tools/voice/build-faces.mjs [--blockbuddies <the blockbuddies npm package>] [face ...]
// Without --blockbuddies the Block Buddies faces are left as they are.
// A face file is one drawing cut where the mouth changes: pre + mouth + post is a complete SVG. The eyes carry a
// ` data-lid` mark; swapping it for a style attribute holding `lid` closes them, the way the style itself blinks.
// Needs `npm ci --ignore-scripts` in packages/tools/convert. Afterwards run split-faces.mjs, which cuts them into parts that
// can look around: a face built here has none, and stays flat until then.

import { createRequire } from 'node:module';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DISC, MOUTHS, shapesOf, TOON } from './mouths.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const packages = join(root, 'packages'), out = join(root, 'demo/voice/faces');
const req = createRequire(join(packages, 'tools/convert/package.json'));
const { Avatar, Style } = await import(pathToFileURL(req.resolve('@dicebear/core')));
const NAMES = ['scout', 'nova', 'echo', 'moss', 'pip', 'quill', 'juniper', 'atlas'];

/** Open Peeps draws a whole expression as one path; keep everything but its first outline, the mouth. */
function withoutMouth(variant) {
  const [first, ...rest] = structuredClone(variant.elements);
  const [, x, y, tail] = first.attributes.d.match(/^M([\d.]+) ([\d.]+)[^mM]*m(-?[\d.]+ ?-?[\d.]+.*)$/s) ?? [];
  if (!tail) throw new Error('open-peeps: the drawing changed');
  const [, dx, dy, more] = tail.match(/^(-?[\d.]+) ?(-?[\d.]+)(.*)$/s);
  first.attributes.d = `M${+x + +dx} ${+y + +dy}${more}`;
  return [first, ...rest];
}

const setOf = (mouths) => (mouths.bite ? 'shapes-7' : 'shapes-6');

export function buildFace(style, seed) {
  const dir = join(packages, `${style}-states`);
  const def = JSON.parse(readFileSync(join(dir, `${style}-states.definition.json`), 'utf8'));
  const { renderer, display, name } = JSON.parse(readFileSync(join(dir, 'avatar.json'), 'utf8'));
  const part = def.components.mouth ? 'mouth' : 'expression', variants = def.components[part].variants, spec = MOUTHS[style];
  const use = {}, shapes = spec.simple ? ['closed', 'open.0', 'open.1', 'open.2'] : shapesOf(spec);
  const drawn = (shape) => { const [s, step] = shape.split('.'); return step ? spec[s][step] : spec[s]; };
  for (const shape of shapes) {
    const m = drawn(shape);
    if (typeof m === 'string') { if (!variants[m]) throw new Error(`${style}: no mouth ${m}`); use[shape] = m; continue; }
    let elements = m;
    if (m.scale) {
      const [sx, sy] = m.scale, [x, y] = m.about, own = Object.values(variants)[0];
      elements = [{ name: 'g', type: 'element', attributes: { transform: `translate(${x} ${y}) scale(${sx} ${sy}) translate(${-x} ${-y})` }, children: structuredClone(own.elements) }];
    } else if (spec.base) elements = [...withoutMouth(variants[spec.base]), ...m];
    use[shape] = `speech${shape.replace('.', '')}`;
    variants[use[shape]] = { elements, weight: 0 };
  }
  const { idle, speaking } = renderer.expressions, still = (o) => Object.fromEntries(Object.entries(o ?? {}).filter(([k]) => !/Animation$/.test(k)));
  const model = new Style(def);
  let lid = null;
  const draw = (state, extra = {}) => {
    const svg = new Avatar(model, { seed, ...renderer.options, ...still(state), ...extra }).toString().replace(/<metadata[\s\S]*?<\/metadata>/, '');
    if (/@keyframes/.test(svg)) lid = /scaleY/.test(svg) ? 'transform-box:fill-box;transform-origin:50% 50%;transform:scaleY(.1)' : 'opacity:0';
    const id = svg.match(/id="clip-([0-9a-f]{8})"/)?.[1]; // ids follow the options; keep them the same across shapes
    return (id ? svg.replaceAll(id, 'a5a5a5a5') : svg).replace(/<style>[\s\S]*?<\/style>/, '').replace(/ class="dba-[^"]*"/g, ' data-lid');
  };
  const blinks = def.components.eyes ? { blinkAnimation: true } : {};
  const cut = (list) => {
    let a = 0, b = 0;
    const same = (f) => list.every((s) => f(s) === f(list[0]));
    while (same((s) => s[a])) a++;
    while (b < Math.min(...list.map((s) => s.length)) - a && same((s) => s[s.length - 1 - b])) b++;
    a = list[0].lastIndexOf('<', a); // whole tags only
    const tail = list[0].slice(list[0].length - b), at = tail.indexOf('<');
    b = tail.length - at;
    return { pre: list[0].slice(0, a), post: tail.slice(at), mouths: list.map((s) => s.slice(a, s.length - b)) };
  };
  const main = cut(shapes.map((s) => draw(speaking, { ...blinks, [`${part}Variant`]: use[s] })));
  const own = shapesOf(spec).filter((s) => spec[s] && [spec[s]].flat().every((m) => typeof m === 'string'));
  const rest = draw(idle), listening = draw(renderer.expressions.listening ?? idle);
  return {
    format: 'avatarspec-face/0.1-draft', style, name: (name ?? style).replace(/ \(DiceBear\)| with states/g, ''), agent: seed, minPx: display?.minPx ?? 0, set: spec.simple ? 'open-close' : setOf(spec), own,
    creator: def.meta?.creator?.name ?? null, licence: 'CC0-1.0', rest, listening, pre: main.pre, post: main.post,
    mouths: spec.simple ? { closed: main.mouths[0], open: main.mouths.slice(1) } : Object.fromEntries(shapes.map((s, i) => [s, main.mouths[i]])),
    lid,
  };
}

const read = (path) => readFileSync(join(packages, path), 'utf8');
const LID = 'transform-box:fill-box;transform-origin:50% 50%;transform:scaleY(.1)';
const face = (o) => ({ format: 'avatarspec-face/0.1-draft', minPx: 0, set: 'shapes-6', own: [], licence: 'CC0-1.0', lid: null, ...o });

/** The Disc: its own drawing, with the mouth swapped. */
export function buildDisc() {
  const rest = read('minimal-l0/disc-idle.svg').trim(), at = rest.lastIndexOf('<path');
  const pre = rest.slice(0, at).replace(/<circle cx="(42|74)"/g, '<circle data-lid cx="$1"');
  return face({ style: 'minimal-l0', name: 'Disc', agent: 'disc', creator: 'Avatar Spec', rest, listening: read('minimal-l0/disc-listening.svg').trim(), pre, post: '</svg>', mouths: DISC, lid: LID });
}

/** The sprite: its idle frame, the painted mouth covered in the sprite's own skin colour, and a drawn one on top. */
export function buildToon() {
  const svg = (file, more = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><image width="256" height="256" href="data:image/png;base64,${readFileSync(join(packages, 'toon-adventurer', file)).toString('base64')}"/>${more}`;
  const pre = svg('l0/idle.png', TOON.cover);
  return face({ style: 'toon-adventurer', name: 'Toon Adventurer', agent: 'toon', minPx: 48, creator: 'Kenney', set: setOf(TOON.mouths), rest: svg('l0/idle.png') + '</svg>', listening: svg('l0/listening.png') + '</svg>', pre, post: `<g opacity="0" data-lid>${TOON.lids}</g></svg>`, mouths: TOON.mouths, lid: 'opacity:1' });
}

/** A Block Buddy: the published still, with the seven shapes its own package draws, at three loudness steps. */
export async function buildBuddy(name, src) {
  const [{ genome }, { mouthPlace }, { mouthParams, mouthPath }] = await Promise.all(['genome', 'render', 'mouth'].map((f) => import(pathToFileURL(join(src, 'src', `${f}.js`)))));
  const id = JSON.parse(read(`blockbuddies/${name}/avatar.json`)), place = mouthPlace(genome(id.id.split(':').pop()), 512);
  const svg = read(`blockbuddies/${name}/tile-speaking.svg`).trim().replace(/<\?xml[^>]*>\s*/, '').replace(/<title>.*?<\/title>/, '');
  const [still] = svg.match(/<path data-mouth="lips"[^>]*>/), at = svg.indexOf(still);
  const draw = (v, amp) => {
    const m = mouthPath(mouthParams(place.S, v, amp), place);
    return still.replace(/ d="[^"]*"/, ` d="${m.d}"`) + (m.hole ? `<path d="${m.hole}" fill="${place.open}"/>` : '');
  };
  if (draw('rest', 0) !== still) throw new Error(`${name}: this package draws a different mouth from the published still`);
  const loud = [0.5, 0.8, 1.15], mouths = { rest: still, mbp: draw('mbp', 1) };
  for (const v of ['fv', 'small', 'aa', 'ee', 'oo']) mouths[v] = loud.map((a) => draw(v, a));
  const rest = read(`blockbuddies/${name}/tile.svg`).trim().replace(/<\?xml[^>]*>\s*/, '');
  return face({ style: name, name: id.name, agent: name, creator: '144 Studio', set: 'blockbuddies-7', own: Object.keys(mouths), rest, listening: rest,
    pre: svg.slice(0, at).replaceAll('<rect data-eye', '<rect data-lid data-eye'), post: svg.slice(at + still.length), mouths, lid: LID });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), bb = args.indexOf('--blockbuddies'), src = bb < 0 ? null : args.splice(bb, 2)[1];
  const jobs = Object.fromEntries(Object.keys(MOUTHS).map((s, i) => [s, () => buildFace(s, NAMES[i % NAMES.length])]));
  jobs['minimal-l0'] = buildDisc;
  jobs['toon-adventurer'] = buildToon;
  if (src) for (const n of ['heavy-kakapo', 'gritty-sphinx', 'trench-trawler']) jobs[n] = () => buildBuddy(n, src);
  mkdirSync(out, { recursive: true });
  let bytes = 0;
  for (const name of args.length ? args : Object.keys(jobs)) {
    const f = await jobs[name](), text = JSON.stringify(f);
    bytes += text.length;
    writeFileSync(join(out, `${name}.json`), text + '\n');
    console.log(name.padEnd(20), `${(text.length / 1024).toFixed(0)} KB`, f.lid ? 'blinks' : 'no blink', 'own:', f.own.join(' '));
  }
  const index = readdirSync(out).filter((x) => x.endsWith('.json') && x !== 'index.json').map((x) => x.slice(0, -5)).sort();
  writeFileSync(join(out, 'index.json'), JSON.stringify(index) + '\n');
  console.log(`${index.length} faces, ${(bytes / 1024).toFixed(0)} KB built`);
}
