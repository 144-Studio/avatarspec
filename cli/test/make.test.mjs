// new, build and preview: eight SVGs become an avatar that conforms, and nothing is written where it shouldn't be.
// A stand-in draws the PNGs, so these run without rsvg-convert. The last test uses the real one where there is one.
import assert from 'node:assert/strict';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { checkFolder } from '../src/check.mjs';
import { ConvertError, findConverter, isOldConverter, startConverter } from '../src/converter.mjs';
import { writeInto } from '../src/disk.mjs';
import { run } from '../src/main.mjs';
import { buildFolder, newFolder } from '../src/make.mjs';
import { pictureProblems } from '../src/picture.mjs';
import { previewFolder } from '../src/preview.mjs';

let box, made = 0;
before(() => { box = realpathSync(mkdtempSync(join(tmpdir(), 'avatar-make-'))); });
after(() => rmSync(box, { recursive: true, force: true }));
const place = () => join(box, `a${++made}`);

function png(width, height) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), n = Buffer.alloc(4), c = Buffer.alloc(4);
    n.writeUInt32BE(data.length); c.writeUInt32BE(crc32(body));
    return Buffer.concat([n, body, c]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.alloc((width + 1) * height))), chunk('IEND', Buffer.alloc(0))]);
}
const calls = [];
const converter = { old: false, toPng: (svg, w, h = w) => { calls.push([svg, w, h]); return png(w, h); }, close() {} };
const S = 'xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"';
const list = (dir) => readdirSync(dir).sort();
const snapshot = (dir) => Object.fromEntries(list(dir).map((f) => [f, readFileSync(join(dir, f), 'base64')]));

test('new, then build: conforms with no warnings, and building again writes nothing', () => {
  const dir = place();
  assert.equal(newFolder(dir).files.length, 9);
  assert.equal(checkFolder(dir).conforms, true);
  const r = buildFolder(dir, { converter });
  assert.equal(r.made.length, 25);
  assert.equal(r.made.at(-1), 'avatar.json');
  assert.deepEqual([r.result.errors, r.result.warnings], [[], []]);
  assert.match(r.notes.join(), /license/);
  assert.deepEqual(buildFolder(dir, { converter }).made, []);
  assert.ok(list(dir).every((f) => !f.endsWith('.tmp')));
});
test('two new avatars have different ids, and a name from the folder', () => {
  const read = (d) => JSON.parse(readFileSync(join(d, 'avatar.json'), 'utf8'));
  const a = place(), b = join(box, 'little-robot');
  newFolder(a); newFolder(b);
  assert.notEqual(read(a).id, read(b).id);
  assert.equal(read(b).name, 'Little robot');
});
test('eight SVGs and no avatar.json: build starts one', () => {
  const from = place(), dir = place();
  newFolder(from);
  cpSync(from, dir, { recursive: true });
  rmSync(join(dir, 'avatar.json'));
  const r = buildFolder(dir, { converter });
  assert.ok(r.started && r.result.conforms && r.result.warnings.length === 0);
});
test('build keeps what the maker wrote, keeps their sizes, and adds 64 and 512', () => {
  const dir = place();
  newFolder(dir);
  const m = JSON.parse(readFileSync(join(dir, 'avatar.json'), 'utf8'));
  Object.assign(m, { name: 'Pip', summary: 'Mine', license: { code: 'MIT', art: 'CC0-1.0' } });
  m.assets.L0.sizes = { 'image/png': [32] };
  m.integrity = { 'gone.png': 'sha256-AA==' };
  writeFileSync(join(dir, 'avatar.json'), JSON.stringify(m));
  const r = buildFolder(dir, { converter });
  const now = JSON.parse(readFileSync(join(dir, 'avatar.json'), 'utf8'));
  assert.deepEqual([now.name, now.summary, now.license, now.id], ['Pip', 'Mine', m.license, m.id]);
  assert.deepEqual(now.assets.L0.sizes['image/png'], [32, 64, 512]);
  assert.ok(!('gone.png' in now.integrity) && r.result.conforms && r.notes.length === 0);
});

test('new refuses a name that is taken, by a link too', () => {
  const dir = place(), link = place();
  mkdirSync(dir);
  symlinkSync(join(box, 'not-there'), link);
  for (const d of [dir, link]) assert.throws(() => newFolder(d), /already there/);
  assert.ok(!existsSync(join(box, 'not-there')));
  assert.equal(run(['new', join(box, 'no', 'where')]).code, 2);
});
test('build never writes through a link', () => {
  const dir = place(), own = join(box, 'own-file.txt');
  newFolder(dir);
  writeFileSync(own, 'mine');
  symlinkSync(own, join(dir, 'idle-64.png'));
  assert.throws(() => buildFolder(dir, { converter }), /symbolic link/);
  assert.equal(readFileSync(own, 'utf8'), 'mine');
  // Even the function that writes replaces a link, and never the file it points to.
  writeInto(dir, 'idle-64.png', Buffer.from('new'));
  assert.equal(readFileSync(own, 'utf8'), 'mine');
  assert.ok(lstatSync(join(dir, 'idle-64.png')).isFile());
  const outside = place();
  mkdirSync(outside);
  symlinkSync(outside, join(dir, 'pictures'));
  assert.throws(() => writeInto(dir, 'pictures/a.png', Buffer.from('x')), /not a real folder/);
  for (const p of ['../a.png', '/tmp/a.png', 'a/../../b.png', '']) assert.throws(() => writeInto(dir, p, Buffer.from('x')), /not a safe path/, p);
  assert.deepEqual(list(outside), []);
});
test('build changes nothing when a picture or avatar.json can’t be used', () => {
  const cases = [
    [(d) => writeFileSync(join(d, 'error.svg'), `<svg ${S}><script/></svg>`), /<script>/],
    [(d) => writeFileSync(join(d, 'error.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 32"/>'), /square/],
    [(d) => rmSync(join(d, 'error.svg')), /isn’t in this folder/],
  ];
  for (const [change, words] of cases) {
    const dir = place();
    newFolder(dir);
    change(dir);
    const was = snapshot(dir);
    assert.match(buildFolder(dir, { converter }).refused[0].problem, words);
    assert.deepEqual(snapshot(dir), was);
  }
  const dir = place();
  newFolder(dir);
  const was = snapshot(dir);
  const failing = { ...converter, toPng() { throw new ConvertError('can’t be drawn by rsvg-convert'); } };
  assert.match(buildFolder(dir, { converter: failing }).refused[0].problem, /can’t be drawn/);
  assert.deepEqual(snapshot(dir), was);
  for (const text of ['{', '[]', '{"assets":{"L0":5}}', '{"kind":"generator","assets":{"L0":{"files":{}}}}']) {
    writeFileSync(join(dir, 'avatar.json'), text);
    assert.throws(() => buildFolder(dir, { converter }), /Nothing was changed/, text);
    assert.equal(readFileSync(join(dir, 'avatar.json'), 'utf8'), text);
  }
});

test('pictures a converter may open: only what can be read here first', () => {
  const b64 = (kind, bytes) => `data:image/${kind};base64,${Buffer.from(bytes).toString('base64')}`;
  const inner = `<svg ${S}><rect width="64" height="64"/></svg>`;
  const ok = [inner, `<svg ${S}><image href="${b64('png', png(8, 8))}"/></svg>`, `<svg ${S}><use href="#a"/></svg>`, '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"/>', `<?xml version="1.0" encoding="UTF-8"?>\n<svg ${S}/>`];
  for (const s of ok) assert.deepEqual(pictureProblems(Buffer.from(s)), [], s.slice(0, 90));
  const X = 'xmlns:xi="http://www.w3.org/2001/XInclude"';
  const bad = [
    `<svg ${S}><image href="${b64('svg+xml', inner)}"/></svg>`,
    `<svg ${S} xmlns:xlink="http://www.w3.org/1999/xlink"><image xlink:href="${b64('svg+xml', inner)}"/></svg>`,
    `<svg ${S}><image href="&#100;ata:image/svg+xml;base64,${Buffer.from(inner).toString('base64')}"/></svg>`,
    `<svg ${S}><image href="data:image/svg+xml,%3Csvg/%3E"/></svg>`,
    `<svg ${S}><image href="${b64('png', inner)}"/></svg>`, // the name says PNG, the bytes don't
    `<svg ${S}><image href="${b64('gif', 'GIF89a')}"/></svg>`,
    `<svg ${S}><image href="${b64('png', png(4000, 1))}"/></svg>`,
    `<svg ${S} ${X}><xi:include href="${b64('svg+xml', inner)}"/></svg>`,
    `<svg ${S} xmlns:q="http://www.w3.org/2001/XI&#110;clude"><q:other href="#a"/></svg>`,
    `<svg ${S}><include href="#a"/></svg>`,
    `<!DOCTYPE svg [<!ENTITY c "red">]><svg ${S}/>`,
    `<!DOCTYPE svg PUBLIC "a" "b"><svg ${S}/>`,
    `<svg ${S}><image href="https://example.com/a.png"/></svg>`,
    `<svg ${S}><image href="other.svg"/></svg>`,
    `<svg ${S}>${' '.repeat(130_000)}</svg>`,
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="20"/>',
    '<svg xmlns="http://www.w3.org/2000/svg"/>', 'hello', '',
  ];
  for (const s of bad) assert.notDeepEqual(pictureProblems(Buffer.from(s)), [], s.slice(0, 120));
  assert.notDeepEqual(pictureProblems(Buffer.from(`<svg ${S}/>`, 'utf16le')), []);
  assert.notDeepEqual(pictureProblems(Buffer.concat([Buffer.from(`<svg ${S}>`), Buffer.from([0xff]), Buffer.from('</svg>')])), []);
});
test('a picture made to be slow to read is still read quickly', () => {
  const start = performance.now();
  for (const c of [' ', 'A', '&#32;', '\t']) pictureProblems(Buffer.from(`<svg ${S}><image href="data:image/png;base64,${c.repeat(Math.floor(120_000 / c.length))}!"/></svg>`));
  assert.ok(performance.now() - start < 2000);
});
test('the converter gets exactly the bytes that were checked', () => {
  const dir = place();
  newFolder(dir);
  calls.length = 0;
  buildFolder(dir, { converter });
  assert.equal(calls.length, 24);
  assert.ok(calls.filter(([svg]) => svg.equals(readFileSync(join(dir, 'idle.svg')))).length === 3);
});

test('preview: one page with no scripts, outside the avatar’s folder, which stays as it was', () => {
  const dir = place();
  newFolder(dir);
  const m = JSON.parse(readFileSync(join(dir, 'avatar.json'), 'utf8'));
  m.name = '</title><script>alert(1)</script>';
  m.assets.L0.files['"><img src=x onerror=alert(1)>'] = 'idle.svg';
  writeFileSync(join(dir, 'avatar.json'), JSON.stringify(m));
  writeFileSync(join(dir, 'error.svg'), `<svg ${S}><script>alert(1)</script></svg>`);
  rmSync(join(dir, 'offline.svg'));
  const was = snapshot(dir);
  const r = previewFolder(dir, { converter });
  try {
    assert.ok(!r.folder.startsWith(dir));
    assert.deepEqual(snapshot(dir), was);
    assert.deepEqual(r.files, ['preview.html', 'preview.png']);
    assert.deepEqual(r.hidden, ['error', 'offline']);
    const page = readFileSync(join(r.folder, 'preview.html'), 'utf8');
    assert.doesNotMatch(page, /<script|<img src=x|javascript:|\sstyle="|https?:/i);
    assert.match(page, /default-src 'none'; img-src data:; style-src 'sha256-/);
    assert.equal([...page.matchAll(/class="badge /g)].length, 4); // needs-you at two sizes, on light and on dark
    const pictures = [...page.matchAll(/url\(([^)]*)\)/g)].map(([, address]) => address);
    assert.equal(pictures.length, 7); // each once: six states, and the made-up one
    for (const address of pictures) assert.match(address, /^data:image\/(svg\+xml|png);base64,[\w+/=]+$/);
    assert.ok(!page.includes(Buffer.from('<script>alert(1)').toString('base64').slice(0, 16)));
  } finally { rmSync(r.folder, { recursive: true, force: true }); }
});

test('preview: at most 5 MB of pictures, each once in the page, and the rest are named', () => {
  const dir = place();
  newFolder(dir);
  const m = JSON.parse(readFileSync(join(dir, 'avatar.json'), 'utf8'));
  for (const s of Object.keys(m.assets.L0.files)) {
    m.assets.L0.files[s] = `${s}.png`;
    rmSync(join(dir, `${s}.svg`));
    writeFileSync(join(dir, `${s}.png`), Buffer.concat([png(512, 512), Buffer.alloc(900_000)]));
  }
  writeFileSync(join(dir, 'avatar.json'), JSON.stringify(m));
  const r = previewFolder(dir, { converter });
  try {
    assert.deepEqual(r.hidden, ['needs-you', 'error', 'offline']);
    assert.ok(lstatSync(join(r.folder, 'preview.html')).size < 7_000_000);
    assert.ok(calls.at(-1)[0].length < 7_000_000);
  } finally { rmSync(r.folder, { recursive: true, force: true }); }
});
test('preview: PNGs are shown from the smallest one that is big enough, as an app does', () => {
  const dir = place();
  newFolder(dir);
  buildFolder(dir, { converter });
  const m = JSON.parse(readFileSync(join(dir, 'avatar.json'), 'utf8'));
  for (const s of Object.keys(m.assets.L0.files)) {
    m.assets.L0.files[s] = `${s}.png`;
    rmSync(join(dir, `${s}.svg`));
    cpSync(join(dir, `${s}-512.png`), join(dir, `${s}.png`));
  }
  writeFileSync(join(dir, 'avatar.json'), JSON.stringify(m));
  const r = previewFolder(dir, { converter });
  try {
    const sheet = calls.at(-1)[0].toString(), page = readFileSync(join(r.folder, 'preview.html'), 'utf8');
    const at = (px) => `base64,${png(px, px).toString('base64')}`;
    for (const [k, px] of [64, 128, 512].entries()) { assert.ok(sheet.includes(`id="p0-${k}" width="128" height="128" href="data:image/png;${at(px)}"`)); assert.ok(page.includes(`.p0-${k}{background-image:url(data:image/png;${at(px)})`)); }
    assert.match(sheet, /href="#p0-0" transform="[^"]*scale\(0\.125\)/); // 16 px, from 64
    assert.match(sheet, /href="#p0-1" transform="[^"]*scale\(1\)/); // 128 px, from 128
    assert.match(page, /p0-0 s16"/);
    assert.match(page, /p0-2 s128"/);
  } finally { rmSync(r.folder, { recursive: true, force: true }); }
});
test('one time limit for a whole run: build changes nothing, and preview keeps the page and says why', () => {
  const dir = place(), bin = place();
  newFolder(dir);
  mkdirSync(bin);
  writeFileSync(join(bin, 'slow'), '#!/bin/sh\n[ "$1" = --version ] || exec sleep 5\n', { mode: 0o755 });
  const was = snapshot(dir), start = Date.now();
  assert.throws(() => buildFolder(dir, { converter: startConverter(join(bin, 'slow'), 400) }), /took longer than 2 minutes in all\. Nothing was changed/);
  assert.deepEqual(snapshot(dir), was);
  const r = previewFolder(dir, { converter: startConverter(join(bin, 'slow'), 400) });
  assert.deepEqual(r.files, ['preview.html']);
  assert.match(r.notes.join(), /preview\.png wasn’t made: the drawing took longer/);
  assert.ok(Date.now() - start < 4000);
  rmSync(r.folder, { recursive: true, force: true });
});

test('the converter is found by its full path, and never in the avatar’s folder', () => {
  const dir = place(), bin = place();
  for (const d of [dir, bin]) { mkdirSync(d); writeFileSync(join(d, 'rsvg-convert'), '#!/bin/sh\n', { mode: 0o755 }); }
  assert.equal(findConverter(dir, `${dir}:.:relative:${bin}`), join(bin, 'rsvg-convert'));
  assert.equal(findConverter(dir, `${dir}:.`), null);
  const linked = place();
  mkdirSync(linked);
  symlinkSync(join(dir, 'rsvg-convert'), join(linked, 'rsvg-convert'));
  assert.equal(findConverter(dir, linked), null);
});
test('which converter versions get a note', () => {
  for (const v of ['2.62.3', '2.57.4', '2.58.0', '2.50.7', '2.63.1']) assert.equal(isOldConverter(`rsvg-convert version ${v}`), true, v);
  for (const v of ['2.62.4', '2.57.5', '2.60.3', '2.63.2', '2.64.0', '3.0.0', 'x']) assert.equal(isOldConverter(`rsvg-convert version ${v}`), false, v);
});

test('the commands: exit codes and --json', () => {
  const dir = place();
  assert.equal(run(['new', dir]).code, 0);
  assert.equal(run(['new', dir]).code, 2);
  writeFileSync(join(dir, 'idle.svg'), `<svg ${S}><script/></svg>`);
  const r = run(['build', dir, '--json']);
  assert.equal(r.code, 1);
  assert.equal(JSON.parse(r.out).errors[0].id, 'picture');
  assert.match(run(['build', dir]).out, /Nothing was changed/);
  assert.match(run(['bild', dir]).err, /Did you mean "build"/);
  assert.equal(run(['preview', join(box, 'nowhere')]).code, 2);
  assert.match(run(['build']).err, /avatar\.mjs build <folder>/);
});

const real = findConverter(box);
test('with the real rsvg-convert', { skip: real ? false : 'rsvg-convert is not on this computer' }, () => {
  const dir = place();
  newFolder(dir);
  const r = buildFolder(dir);
  assert.deepEqual([r.result.errors, r.result.warnings], [[], []]);
  const tool = startConverter(real);
  try {
    assert.deepEqual(tool.toPng(readFileSync(join(dir, 'idle.svg')), 64), readFileSync(join(dir, 'idle-64.png')));
    assert.throws(() => tool.toPng(Buffer.from('hello'), 64), ConvertError);
  } finally { tool.close(); }
});
