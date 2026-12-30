// `preview` makes one page, and one picture, that show every state at several sizes on light and dark. It runs nothing
// from the avatar: each picture is a background image with its bytes once in the page, and the page's policy allows no scripts.
import { createHash } from 'node:crypto';
import { schema } from '../../conformance/manifest-schema.mjs';
import { READ_LIMIT, extOf, isObj, rasterFacts, safePath, siblingWith } from '../../conformance/rules.mjs';
import { CannotCheck, MANIFEST_LIMIT, openFolder, parseManifest, readTree } from './check.mjs';
import { ConvertError, OutOfTime, findConverter, startConverter } from './converter.mjs';
import { temporaryFolder, writeInto } from './disk.mjs';
import { pictureProblems } from './picture.mjs';
import { clean } from './text.mjs';

const COLUMNS = [['128', [[128]]], ['64', [[64]]], ['circle', [[64, 'round']]], ['badge', [[64, 'badge'], [24, 'badge']]], ['24', [[24]]], ['16', [[16]]]];
const SIZES = [...new Set(COLUMNS.flatMap(([, views]) => views.map(([px]) => px)))];
// The badge apps draw over a picture, as in component/as-avatar.js: the same places, sizes and colors.
const BADGES = { 'needs-you': '?', error: '!', offline: 'z' };
const badgeSize = (px) => Math.max(12, Math.round(px * 0.36));
const GROUNDS = [['light', '#FFFFFF'], ['dark', '#16181D']];
const MAX_ROWS = 40, PICTURE_LIMIT = 1_000_000, ALL_LIMIT = 5_000_000; // bytes of one picture, and of all of them
const esc = (s) => clean(s, 80).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const dataAddress = (kind, bytes) => `data:image/${kind};base64,${bytes.toString('base64')}`;

/**
 * One state's pictures, smallest first, each { kind, width, size, read }: its SVG, or the PNGs that the sizes shown here
 * need. Or { why } when there is nothing to show.
 */
function picturesOf(path, files, root) {
  if (!safePath(root, path) || !files.has(path)) return { why: 'the file is missing' };
  let why = 'there is no SVG or PNG to show';
  const vector = files.get(siblingWith(path, '.svg'));
  if (vector) {
    const bytes = vector.size > PICTURE_LIMIT ? null : vector.read();
    const problems = bytes ? pictureProblems(bytes) : ['is too large'];
    if (!problems.length) return { pictures: [{ kind: 'svg+xml', width: Infinity, size: bytes.length, read: () => bytes }] };
    why = `the SVG ${problems[0]}`;
  }
  const byWidth = new Map();
  for (const p of new Set([path, siblingWith(path, '.png'), ...[32, 64, 128, 256, 512].map((n) => siblingWith(path, `-${n}.png`))])) {
    const f = files.get(p);
    if (!f || extOf(p) !== '.png' || f.size > Math.min(PICTURE_LIMIT, READ_LIMIT)) continue;
    const facts = rasterFacts(f.head());
    if (facts?.kind === 'png' && !facts.animated && !byWidth.has(facts.width) && Math.max(facts.width, facts.height) <= 2048) byWidth.set(facts.width, { kind: 'png', width: facts.width, size: f.size, read: f.read });
  }
  const pictures = [...byWidth.values()].sort((a, b) => a.width - b.width);
  if (!pictures.length) return { why };
  const used = new Set(SIZES.flatMap((px) => [pick(pictures, px), pick(pictures, px * 2)]));
  return { pictures: pictures.filter((_, k) => used.has(k)) };
}
/** The one an app would take: the smallest that is big enough, else the largest. */
const pick = (pictures, px) => { const k = pictures.findIndex((p) => p.width >= px); return k < 0 ? pictures.length - 1 : k; };

/** The pictures in one column for a state: none in the badge column when apps draw no badge for it. */
const viewsFor = (views, r) => (r.why ? [] : views.filter(([, how]) => how !== 'badge' || Object.hasOwn(BADGES, r.state)));

function asPage(name, rows) {
  const style = `body{margin:24px;font:14px/1.4 system-ui,sans-serif;color:#1F2A37;background:#fff}h1{font-size:20px}table{border-collapse:collapse}th{padding:4px 8px;font-weight:600}tbody th{text-align:left;padding-right:16px;min-width:80px}td{padding:8px;text-align:center;white-space:nowrap}.light{background:#fff}.dark{background:#16181d}.at{position:relative;display:inline-block;vertical-align:middle;margin:0 6px}.pic{display:block;background-position:center;background-size:contain;background-repeat:no-repeat}.round{border-radius:50%;background-color:#8883}`
    + '.badge{position:absolute;right:-8%;bottom:-8%;box-sizing:border-box;display:grid;place-items:center;border-radius:50%;border:1px solid #fff;background:#c4320a;color:#fff;line-height:1;font-weight:700}.dark .badge{border-color:#16181d}.error{border-radius:22%}.offline{background:#6b7280;font-style:italic}'
    + SIZES.map((px) => { const b = badgeSize(px); return `.s${px}{width:${px}px;height:${px}px}.b${px}{width:${b}px;height:${b}px;border-width:${Math.max(1, b / 10)}px;font-size:${b * 0.66}px}`; }).join('')
    + rows.map((r, i) => (r.pictures ?? []).map((p, k) => `.p${i}-${k}{background-image:url(${dataAddress(p.kind, p.read())})}`).join('')).join('');
  const policy = `default-src 'none'; img-src data:; style-src 'sha256-${createHash('sha256').update(style).digest('base64')}'; base-uri 'none'; form-action 'none'`;
  // Twice the size, because many screens have two pixels for each one.
  const view = (r, i, [px, how]) => `<span class="at"><span class="pic p${i}-${pick(r.pictures, px * 2)} s${px}${how === 'round' ? ' round' : ''}" role="img" aria-label="${esc(r.state)}, ${px} px${how === 'round' ? ', in a circle' : how ? ', with an app’s badge' : ''}"></span>${how === 'badge' ? `<span class="badge b${px} ${r.state}" aria-hidden="true">${BADGES[r.state]}</span>` : ''}</span>`;
  const cells = (r, i) => GROUNDS.map(([ground]) => COLUMNS.map(([, views]) => `<td class="${ground}">${viewsFor(views, r).map((v) => view(r, i, v)).join('')}</td>`).join('')).join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="viewport" content="width=device-width"><title>${esc(name)}: every state</title><style>${style}</style></head>
<body><h1>${esc(name)}: every state</h1>
<table><thead><tr><td></td>${GROUNDS.map(() => COLUMNS.map(([label]) => `<th scope="col">${label}</th>`).join('')).join('')}</tr></thead>
<tbody>${rows.map((r, i) => `<tr><th scope="row">${esc(r.state)}${r.why ? `<br>Not shown: ${esc(r.why)}` : ''}</th>${cells(r, i)}</tr>`).join('\n')}</tbody></table></body></html>
`;
}

/** The same as one PNG, for whoever can open a picture but not a page. */
function asSheet(rows, tool) {
  const label = 110, gap = 14, height = 144, top = 32;
  const widths = COLUMNS.map(([, views]) => views.reduce((n, [px]) => n + px + gap, gap));
  const wide = widths.reduce((a, b) => a + b, 0);
  const body = [];
  const text = (x, y, words, size = 14, more = 'fill="#1F2A37"') => body.push(`<text x="${x}" y="${y}" font-family="sans-serif" font-size="${size}" ${more}>${esc(words)}</text>`);
  rows.forEach((r, i) => {
    const drawn = new Map(); // an SVG is drawn at each size, as a browser would
    const svg = r.pictures?.[0].kind === 'svg+xml' ? r.pictures[0].read() : null;
    const at = (px) => drawn.get(px) ?? drawn.set(px, dataAddress('png', tool.toPng(svg, px))).get(px);
    if (!svg) (r.pictures ?? []).forEach((p, k) => body.push(`<defs><image id="p${i}-${k}" width="128" height="128" href="${dataAddress(p.kind, p.read())}"/></defs>`));
    const y = top + i * height;
    text(12, y + height / 2 + 5, r.state);
    GROUNDS.forEach(([, ground], g) => {
      let left = label + g * wide;
      body.push(`<rect x="${left}" y="${y}" width="${wide}" height="${height}" fill="${ground}"/>`);
      COLUMNS.forEach(([, views], c) => {
        let x = left;
        for (const [px, how] of viewsFor(views, r)) {
          x += gap;
          const up = y + (height - px) / 2, id = `c${i}-${g}`;
          if (how === 'round') body.push(`<clipPath id="${id}"><circle cx="${x + px / 2}" cy="${up + px / 2}" r="${px / 2}"/></clipPath><circle cx="${x + px / 2}" cy="${up + px / 2}" r="${px / 2}" fill="#888888" fill-opacity="0.2"/>`);
          const picture = svg ? `<image x="${x}" y="${up}" width="${px}" height="${px}" href="${at(px)}"/>` : `<use href="#p${i}-${pick(r.pictures, px)}" transform="translate(${x} ${up}) scale(${px / 128})"/>`;
          body.push(how === 'round' ? `<g clip-path="url(#${id})">${picture}</g>` : picture);
          if (how === 'badge') {
            const b = badgeSize(px), line = Math.max(1, b / 10), bx = x + px * 1.08 - b, by = up + px * 1.08 - b, off = r.state === 'offline';
            body.push(`<rect x="${bx + line / 2}" y="${by + line / 2}" width="${b - line}" height="${b - line}" rx="${r.state === 'error' ? b * 0.22 - line / 2 : (b - line) / 2}" fill="${off ? '#6b7280' : '#c4320a'}" stroke="${ground}" stroke-width="${line}"/>`);
            text(bx + b / 2, by + b / 2 + b * 0.24, BADGES[r.state], b * 0.66, `fill="#FFFFFF" font-weight="700" text-anchor="middle"${off ? ' font-style="italic"' : ''}`);
          }
          x += px;
        }
        left += widths[c];
      });
    });
  });
  GROUNDS.forEach((_, g) => { let left = label + g * wide; COLUMNS.forEach(([words], c) => { text(left + widths[c] / 2, 21, words, 13, 'fill="#1F2A37" text-anchor="middle"'); left += widths[c]; }); });
  const w = label + GROUNDS.length * wide, h = top + rows.length * height;
  return tool.toPng(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#FFFFFF"/>${body.join('')}</svg>`), w, h);
}

/** Writes the preview to a new temporary folder. Returns { page, sheet, hidden, notes }, with the two files' paths. */
export function previewFolder(folder, { converter } = {}) {
  const root = openFolder(folder);
  const { files } = readTree(root);
  const file = files.get('avatar.json');
  const m = file && file.size <= MANIFEST_LIMIT ? parseManifest(file.read().toString('utf8')).value : null;
  const named = isObj(m) && isObj(m.assets) && isObj(m.assets.L0) && isObj(m.assets.L0.files) ? m.assets.L0.files : null;
  if (!named) throw new CannotCheck('There is no avatar.json with assets.L0.files here, so there is nothing to show.', 'Run check on this folder. It says what to fix.');
  const order = [...schema.$defs.coreState.enum, ...Object.keys(named).filter((k) => !schema.$defs.coreState.enum.includes(k))];
  let total = 0;
  const rows = order.slice(0, MAX_ROWS).map((state) => {
    const path = Object.prototype.hasOwnProperty.call(named, state) ? [named[state]].flat()[0] : null;
    const r = path === null ? { why: 'avatar.json has no picture for it' } : picturesOf(path, files, root);
    const size = (r.pictures ?? []).reduce((n, p) => n + p.size, 0);
    if (total + size > ALL_LIMIT) return { state, why: 'with this picture, the page would pass 5 MB' };
    total += size;
    return { state, ...r };
  });
  const notes = [];
  if (order.length > MAX_ROWS) notes.push(`Only the first ${MAX_ROWS} pictures are shown.`);
  if (Array.isArray(m.levels) && m.levels.some((l) => l !== 'L0')) notes.push('This shows the still pictures only, not movement or a body.');

  const out = temporaryFolder('avatar-preview-');
  writeInto(out, 'preview.html', Buffer.from(asPage(typeof m.name === 'string' ? m.name : 'Avatar', rows)));
  const found = converter ? null : findConverter(root);
  let sheet = false;
  const tool = converter ?? (found ? startConverter(found) : null);
  if (!tool) notes.push('preview.png needs rsvg-convert, so only the page was made.');
  else {
    try { writeInto(out, 'preview.png', asSheet(rows, tool)); sheet = true; } catch (e) {
      if (!(e instanceof ConvertError)) throw e;
      notes.push(`preview.png wasn’t made: ${e instanceof OutOfTime ? 'the drawing' : 'a picture'} ${e.message}. Use the page.`);
    } finally { tool.close(); }
  }
  return { folder: out, files: ['preview.html', ...(sheet ? ['preview.png'] : [])], hidden: rows.filter((r) => r.why).map((r) => r.state), notes };
}
