import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { descriptionOf, drawsLetter, kindOf, packageHtml } from './gallery/package.mjs';
import { edges, pixels } from './gallery/edges.mjs';
import { mouthsFor } from './gallery/mouths.mjs';

const words = JSON.parse(readFileSync(new URL('./gallery/words.json', import.meta.url), 'utf8'));
const CC0 = 'CC0-1.0';
const entry = (more = {}) => ({
  slug: 'moods', name: 'Moods', author: 'Ada', format: '2d', capabilities: ['generative', 'talks'], states: ['idle', 'error'], moods: ['glad'], minPx: 24,
  preview: { seed: 'scout', base: 'moods/', still: { idle: 'idle.png', error: 'error.png', glad: 'glad.png' }, loop: {} }, ...more,
});
const step = (more = {}) => ({ by: [{ name: 'Ada' }], license: CC0, ...more });
const page = { kind: 'generative', seed: 'scout', talks: true, samples: [{ name: 'robin', picture: '/x.svg' }], files: [{ name: 'avatar.json', href: '/packages/moods/avatar.json', size: '1 kB' }], source: 'https://example.com/moods', sharp: (s) => `/packages/moods/${s}.png` };
const html = ({ p = {}, steps = [step()], note, own = CC0, extra = {} } = {}) => {
  const it = entry(p);
  return packageHtml(it, { license: { art: own, ...extra }, origin: { steps, note } }, [it, entry({ slug: 'disc', name: 'Disc' })], words, { ...page });
};
const story = (options) => { const h = html(options); return h.slice(h.indexOf('id="details"'), h.indexOf('</section>', h.indexOf('id="details"'))); };
const EVIL = `<img src=x onerror=alert(1)> "'&`;

test('what a package holds decides its kind of page', () => {
  assert.equal(kindOf(entry(), {}), 'generative');
  assert.equal(kindOf(entry({ capabilities: ['walks'], format: '3d' }), {}), 'body');
  assert.equal(kindOf(entry({ capabilities: ['walks'] }), { body: { atlas: {} } }), 'sprite');
  assert.equal(kindOf(entry({ capabilities: [], preview: { still: {}, loop: { idle: 'i.webp' } } }), {}), 'character');
  assert.equal(kindOf(entry({ capabilities: [] }), {}), 'set');
});

test('a package with its samples in a named folder says which element it needs', () => {
  const of = (needs) => packageHtml(entry(), { license: { art: 'CC0-1.0' }, origin: { steps: [{ by: [{ name: 'A' }], license: 'CC0-1.0' }] } }, [entry()], words, { ...page, needs });
  assert.ok(of('0.1.2').includes('to your site first. <span class="older">Already using <span>as-avatar.js</span>? This avatar needs version 0.1.2 or newer.</span></p>'));
  assert.ok(!of(null).includes('or newer'));
});

test('a style that writes a letter shows its samples without names, and asks for none', () => {
  const text = (name) => ({ components: { mouth: { variants: { default: { elements: [{ type: 'text', value: { type: 'variable', name } }] } } } } });
  assert.ok(drawsLetter(text('initial'), {}));
  assert.ok(!drawsLetter(text('initial'), { initial: 'name' }), "the name's own letter needs no hiding");
  assert.ok(!drawsLetter(text('fontFamily'), {}));
  assert.ok(!drawsLetter({}, {}));
  const it = entry({ capabilities: ['generative'], summary: 'One style.' });
  const h = packageHtml(it, { license: { art: CC0 }, origin: { steps: [step()] } }, [it, entry({ slug: 'disc', name: 'Disc' })], words, { ...page, talks: false, letter: true });
  assert.doesNotMatch(h, /id="name"|<span>robin<\/span>/);
  assert.ok(!h.includes(words.capabilities.generative.means) && !h.includes(words.package.others));
  assert.match(h, /id="shuffle"/);
  assert.match(h, /data-name="robin" aria-pressed="false" aria-label="Face 1"/);
  assert.ok(h.indexOf('One style.') < h.indexOf(words.package.letter) && h.indexOf(words.package.letter) < h.indexOf('<dl>'));
  assert.match(html(), /id="name"/);
});

test('a name with quotes or tags in it stays a name in the code people copy', () => {
  const text = (h) => h.replace(/<[^>]*>/g, '').replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
  for (const seed of [`x" onload="alert(1)`, `x'));alert(1);(('`, '</script><b>', 'a\\', 'a\nb']) {
    const it = entry(), h = packageHtml(it, { license: { art: CC0 }, origin: { steps: [step()] } }, [it, entry({ slug: 'disc', name: 'Disc' })], words, { ...page, seed });
    const part = (id) => text(h.slice(h.indexOf(`id="${id}"`), h.indexOf('</pre>', h.indexOf(`id="${id}"`))));
    const attribute = part('code').match(/name="([^"]*)" state=/)[1].replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&amp;', '&');
    assert.equal(attribute, seed);
    const string = part('code-any').match(/encode\((.*)\)\);/)[1];
    assert.equal(new Function(`return ${string}`)(), seed);
    assert.ok(!string.includes('<'));
  }
});

test('the code people copy writes the same initial as the site', () => {
  const text = (h) => h.replace(/<[^>]*>/g, '').replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
  const { initials } = JSON.parse(readFileSync(new URL('../conformance/initials.json', import.meta.url), 'utf8'));
  const own = { a: { type: 'variable', name: 'initial' }, b: { type: 'variable', name: 'fontFamily' } };
  for (const { name, initial } of initials) {
    const it = entry(), h = packageHtml(it, { license: { art: CC0 }, origin: { steps: [step()] } }, [it, entry({ slug: 'disc', name: 'Disc' })], words, { ...page, seed: name, initial: true });
    const at = h.indexOf('id="code-any"'), copied = text(h.slice(h.indexOf('<code>', at), h.indexOf('</code>', at)));
    const lines = copied.slice(copied.indexOf('const name'), copied.indexOf('const bytes')).replace(/await get\([^)]*\)/, 'definition');
    const { style, given } = new Function('definition', 'Style', `${lines}\nreturn { style, given: name };`)(own, class { constructor(d) { Object.assign(this, d); } });
    assert.equal(given, name);
    assert.deepEqual({ ...style }, { a: initial, b: own.b }, JSON.stringify(name));
    assert.match(copied, /encode\(name\)/);
  }
  assert.doesNotMatch(html(), /NFKC/, 'other packages keep the short version');
});

test('the tag\'s limits are told for avatars that walk or turn, and for no others', () => {
  const at = words.package.flat.split('{')[0], line = (p) => html({ p }).match(new RegExp(`${at}([^<]*)`))?.[1];
  assert.equal(line({ capabilities: ['walks'] }), 'walk.');
  assert.equal(line({ capabilities: ['talks'], format: '3d' }), 'turn.');
  assert.equal(line({ capabilities: ['walks'], format: '3d' }), 'walk or turn.');
  assert.equal(line({}), undefined);
});

test('buttons that need the loaded avatar are off until its script turns them on', () => {
  for (const kind of ['sprite', 'body']) {
    const it = entry({ capabilities: ['walks'] }), waves = true;
    const buttons = packageHtml(it, { license: { art: CC0 }, origin: { steps: [step()] } }, [it], words, { ...page, kind, waves, talks: false, sharp: () => '/x.png' }).match(/<button[^>]*data-do=[^>]*>/g);
    assert.equal(buttons.length, 3, kind);
    for (const b of buttons) assert.match(b, / disabled>$/);
  }
  assert.match(readFileSync(new URL('gallery/package.css', import.meta.url), 'utf8'), /\[data-do\]:disabled \{[^}]*opacity/, 'and they look off');
});

test('a walking sprite offers a wave only if it has one', () => {
  const it = entry({ capabilities: ['walks'] }), of = (waves) => packageHtml(it, { license: { art: CC0 }, origin: { steps: [step()] } }, [it], words, { ...page, kind: 'sprite', waves, talks: false, sharp: () => '/x.png' });
  assert.match(of(true), /data-do="wave"[\s\S]*Space<\/kbd> waves/);
  assert.doesNotMatch(of(false), /data-do="wave"|waves/);
  assert.match(of(false), /Shift<\/kbd> runs\.</);
});

test('a 3D stage takes the keys, says which, and has a slider of its own for turning', () => {
  for (const kind of ['body', 'toy']) {
    const it = entry({ name: 'Bot', capabilities: ['walks', 'talks'], format: '3d' });
    const h = packageHtml(it, { license: { art: CC0 }, origin: { steps: [step()] } }, [it], words, { ...page, kind });
    assert.match(h, /<canvas tabindex="0" role="application" aria-label="Walk Bot around" aria-describedby="keys">/, kind);
    assert.match(h, /<label class="spin"><span>Turn Bot<\/span><input type="range" id="spin" min="-180" max="180" step="15" value="0" disabled><\/label>/, kind);
    const keys = h.match(/id="keys">(.*?)<\/p>/)[1].replace(/<[^>]*>/g, '');
    assert.match(keys, /W A S D or the arrow keys walk, Q E turn/);
    assert.equal(keys.includes('Space'), kind === 'body', 'only where Space does something');
    assert.doesNotMatch(h, /role="slider"/);
  }
});

test('the order is title, stage, controls, facts', () => {
  const h = html(), at = ['<h1>', 'id="stage"', 'class="toy"', 'class="id"', 'class="strip"', 'class="quiet"', 'id="details"'].map((s) => h.indexOf(s));
  assert.ok(at.every((v, i) => v > (at[i - 1] ?? -1)), at.join());
});

test('a package\'s words are only ever text', () => {
  const h = html({ p: { name: EVIL, author: EVIL, summary: EVIL }, note: EVIL, steps: [step({ by: [{ name: EVIL, url: 'https://example.com/' }], title: EVIL, url: 'https://example.com/"onclick="x', changes: EVIL })] });
  assert.ok(!h.includes('<img src=x'));
  assert.ok(!h.includes('"onclick='));
  assert.doesNotMatch(h, /<(script|style)|\son\w+="|\sstyle="/);
  assert.equal(JSON.parse(h.match(/data-page="([^"]*)"/)[1].replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&amp;', '&')).title, EVIL);
});

test('its links go to https only, and a name shows where its link really goes', () => {
  for (const url of ['javascript:alert(1)', 'http://example.com/', '//example.com/', 'data:text/html,x', 'https://good.example@bad.example/', 'https://', ' https://example.com/', 7, null]) {
    assert.doesNotMatch(story({ steps: [step({ by: [{ name: 'Ada', url }], title: 'T', url, licenseUrl: url })] }).replace('href="/voice/sources/"', ''), /href/, String(url));
  }
  const s = story({ steps: [step({ by: [{ name: 'good.example', url: 'https://bad.example/x' }], title: 'Set', url: 'https://art.example/', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' })] });
  assert.match(s, />good\.example<\/a> <small class="host">bad\.example</);
  assert.match(s, />Set<\/a> <small class="host">art\.example</);
  assert.doesNotMatch(s, /host">creativecommons/);
  assert.match(story({ steps: [step({ licenseUrl: 'https://bad.example/' })] }), /host">bad\.example/);
});

test('an address inside a note or a change stays plain text', () => {
  const s = story({ note: 'See https://example.com/a. Then stop.', steps: [step({ changes: 'From https://example.com/b' })] });
  assert.match(s, /<p>See https:\/\/example\.com\/a\. Then stop\.<\/p>/);
  assert.doesNotMatch(s, /href="https:\/\/example/);
});

test('null reads "not known"; a field left out has no line; no license is not known', () => {
  const unknown = (s) => s.split('class="unknown"').length - 1;
  assert.equal(unknown(story({ steps: [step()] })), 0);
  assert.equal(unknown(story({ steps: [step({ title: null, changes: null })] })), 2);
  assert.doesNotMatch(story({ steps: [step()] }), new RegExp(`${words.package.source}:|${words.package.changed}:`));
  assert.equal(unknown(story({ steps: [step({ license: undefined })] })), 1);
  assert.ok(html({ steps: [step({ license: null })] }).includes(words.rights.unknown.replaceAll("'", '&#39;')));
  assert.match(html({ p: { author: undefined } }), /<dt>Author<\/dt><dd><span class="unknown">/);
});

test('a long story: every step, in order, each with its people', () => {
  const steps = Array.from({ length: 12 }, (_, i) => step({ by: [{ name: `P${i}a` }, { name: `P${i}b` }], changes: `One ${i}.\n\nTwo ${i}.` }));
  const s = story({ steps });
  assert.equal(s.split('<li>').length - 1, 12);
  assert.ok(steps.every((_, i) => s.includes(`P${i}a and P${i}b`) && s.includes(`<p>One ${i}.</p><p>Two ${i}.</p>`)));
});

test('credit is asked for by name, and a trademark is mentioned', () => {
  const by = (name) => step({ by: [{ name }], license: 'CC-BY-4.0' });
  assert.match(html({ own: 'CC-BY-4.0', steps: [by('Bo'), by('Cy')] }), /Credit Bo and Cy\./);
  assert.ok(html({ extra: { marks: 'x' } }).includes(words.rights.marks.slice(0, 12)));
  assert.match(descriptionOf(entry(), { license: { art: CC0 } }, words), /Moods/);
});

// ---------- the colour a picture ends in ----------

const png = (size, paint) => {
  const chunk = (name, body) => { const b = Buffer.alloc(body.length + 12); b.writeUInt32BE(body.length); b.write(name, 4, 'latin1'); body.copy(b, 8); return b; };
  const head = Buffer.alloc(13); head.writeUInt32BE(size); head.writeUInt32BE(size, 4); head[8] = 8; head[9] = 6;
  const rows = Buffer.concat(Array.from({ length: size }, (_, y) => Buffer.from([0, ...Array.from({ length: size }, (_, x) => paint(x, y)).flat()])));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
};
test('a flat ground is found; a frame, a clear ground and a file that is no PNG are not', () => {
  const red = [255, 0, 0, 255];
  assert.deepEqual(edges(png(96, () => red)), { colour: '#ff0000', open: true });
  assert.deepEqual(edges(png(96, (x, y) => (y > 80 ? [0, 0, 0, 255] : red))), { colour: '#ff0000', open: false });
  assert.equal(edges(png(96, () => [0, 0, 0, 0])).colour, null);
  assert.deepEqual(edges(Buffer.from('not a picture')), { colour: null, open: false });
  assert.equal(pixels(Buffer.alloc(40)), null);
});

// ---------- mouths ----------

test('mouth shapes use the style\'s own mouths, or its open and shut ones', () => {
  const definition = { components: { mouth: { variants: { line: {}, big: {}, oh: {} } } } }, renderer = { expressionParts: ['mouth'], talkFrames: { open: ['big'], closed: ['line'] } };
  const face = { set: 'shapes-6', mouths: { closed: '<g id="mouth-line-1">', open: '<g id="mouth-big-1">', round: '<g id="mouth-oh-1">', teeth: '<g id="mouth-gone-1">', pucker: '<g id="mouth-gone-1">' } };
  assert.deepEqual(mouthsFor(face, renderer, definition), { set: 'shapes-6', part: 'mouth', map: { closed: 'line', open: 'big', round: 'oh', teeth: 'big', pucker: 'oh' } });
  assert.deepEqual(mouthsFor({ set: 'shapes-6', mouths: { closed: '', open: '' } }, renderer, definition), { set: 'open-close', part: 'mouth', map: { closed: 'line', open: 'big' } });
  assert.equal(mouthsFor(face, { expressionParts: ['eyes'] }, definition), null);
  assert.equal(mouthsFor(face, { ...renderer, talkFrames: { open: ['none'], closed: ['line'] } }, definition), null);
});
