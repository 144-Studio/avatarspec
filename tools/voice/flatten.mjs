// Flattens an SVG from a face file into its shapes, in the order they are painted, so that a face can be cut into
// layers. Each shape keeps the groups around it (their moves, clips and masks), which makes it a drawing on its own.
// Reads only the plain SVG the face builder writes. It is not a general XML parser.

const SHAPES = new Set(['path', 'circle', 'ellipse', 'rect', 'line', 'polygon', 'polyline', 'text', 'image']);
const TAG = /<!--[\s\S]*?-->|<(\/?)([\w:-]+)((?:\s+[\w:-]+\s*=\s*"[^"]*")*)\s*(\/?)>|([^<]+)/g;

export function parse(svg) {
  const top = { name: '#top', attrs: {}, children: [] }, stack = [top];
  for (const [whole, end, name, attrs, alone, text] of svg.matchAll(TAG)) {
    const here = stack.at(-1);
    if (text !== undefined) { if (here.name === 'text') here.children.push(text); continue; }
    if (!name) continue; // a comment
    if (end) { if (stack.pop().name !== name) throw new Error(`</${name}> closes something else: ${whole}`); continue; }
    const node = { name, attrs: Object.fromEntries([...attrs.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)].map((m) => [m[1], m[2]])), children: [] };
    if (/(?:^|\s)data-lid(?:\s|$|\/|>)/.test(whole)) node.lid = true;
    here.children.push(node);
    if (!alone) stack.push(node);
  }
  if (stack.length !== 1) throw new Error(`<${stack.at(-1).name}> is never closed`);
  return top.children.find((n) => n.name === 'svg');
}

const write = (node) => (typeof node === 'string' ? node : `<${node.name}${Object.entries(node.attrs).map(([k, v]) => ` ${k}="${v}"`).join('')}${node.children.length ? `>${node.children.map(write).join('')}</${node.name}>` : '/>'}`);

/** Shapes as one piece of drawing: neighbours in the same groups share them. */
export function together(shapes) {
  let open = [], svg = '';
  for (const { wraps, inner } of shapes) {
    let same = 0;
    while (same < open.length && same < wraps.length && open[same] === wraps[same]) same++;
    svg += '</g>'.repeat(open.length - same) + wraps.slice(same).join('') + inner;
    open = wraps;
  }
  return svg + '</g>'.repeat(open.length);
}

/**
 * The shapes of a drawing, back to front: { svg, wraps, inner, name, attrs, parts, lid }.
 * `svg` is the shape (`inner`) inside its groups (`wraps`); `parts` are the components it belongs to, outermost first; `lid` is true if it blinks.
 */
export function flatten(source) {
  // The face files mark what blinks with a bare attribute; the parser above wants every attribute to have a value.
  const root = parse(source.replaceAll(' data-lid', ' data-lid=""')), ids = new Map(), out = [];
  const index = (n) => { if (typeof n === 'string') return; if (n.attrs.id) ids.set(n.attrs.id, n); n.children.forEach(index); };
  index(root);
  const leaf = (inner, wraps, rest) => out.push({ svg: together([{ wraps, inner }]), wraps, inner, ...rest });
  const visit = (n, wraps, parts, lid) => {
    if (typeof n === 'string' || ['defs', 'clipPath', 'mask', 'metadata', 'style', 'title'].includes(n.name)) return;
    const { id, href, 'data-dicebear-component': part, 'data-lid': blinks, ...attrs } = n.attrs;
    const inside = part ? [...parts, part] : parts, blinking = lid || blinks !== undefined;
    if (SHAPES.has(n.name)) {
      const kept = n.name === 'image' ? { ...attrs, href } : attrs;
      leaf(write({ name: n.name, attrs: kept, children: n.children }), wraps, { name: n.name, attrs: kept, parts: inside, lid: blinking });
      return;
    }
    if (n.name === 'use') {
      const { x, y, width, height, ...rest } = attrs, target = ids.get(href?.slice(1));
      if (!target) throw new Error(`<use> of ${href}, which is not there`);
      if (x || y) rest.transform = `${rest.transform ?? ''} translate(${x ?? 0} ${y ?? 0})`.trim();
      visit({ name: 'g', attrs: rest, children: [target] }, wraps, inside, blinking);
      return;
    }
    if (attrs.filter) { leaf(write(n), wraps, { name: 'g', attrs, parts: inside, lid: blinking }); return; } // a blur works on the whole group at once
    const keep = n.name === 'g' && Object.keys(attrs).length ? [...wraps, `<g${Object.entries(attrs).map(([k, v]) => ` ${k}="${v}"`).join('')}>`] : wraps;
    n.children.forEach((c) => visit(c, keep, inside, blinking));
  };
  root.children.forEach((c) => visit(c, [], [], false));
  /** The clips, masks and gradients a piece of drawing refers to, and whatever those refer to. */
  const needs = (svg) => {
    const found = new Map(), look = (text) => { for (const [, a, b] of text.matchAll(/url\(#([^)]+)\)|href="#([^"]+)"/g)) { const id = a ?? b; if (found.has(id) || !ids.has(id)) continue; const def = write(ids.get(id)); found.set(id, def); look(def); } };
    look(svg);
    return [...found.values()].join('');
  };
  const own = Object.fromEntries(['fill', 'stroke', 'shape-rendering'].filter((k) => root.attrs[k]).map((k) => [k, root.attrs[k]]));
  return { box: root.attrs.viewBox.split(/[ ,]+/).map(Number), own, shapes: out, needs };
}

/**
 * The separate outlines of a path, each starting from a point of its own: [{ d, box }]. An outline inside another one (a
 * hole) stays with it. Boxes are made from the points on and off the curve, so they can be a little too large.
 */
export function splitPath(d) {
  const N = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 }, cuts = [];
  let x = 0, y = 0, sx = 0, sy = 0, cut = null;
  for (const [, letter, rest] of d.matchAll(/([a-z])([^a-z]*)/gi)) {
    const k = letter.toLowerCase(), rel = k === letter, size = N[k], n = [];
    // The two flags of an arc can be written with nothing between them and the next number.
    const number = /\s*,?\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)/iy, flag = /\s*,?\s*([01])/y;
    for (let at = 0; ;) { const r = k === 'a' && [3, 4].includes(n.length % 7) ? flag : number; r.lastIndex = at; const m = r.exec(rest); if (!m) break; n.push(+m[1]); at = r.lastIndex; }
    const see = (a, b) => cut.points.push([a, b]);
    if (k === 'z') { cut.d += 'z'; x = sx; y = sy; continue; }
    for (let i = 0; i < n.length; i += size) {
      const p = n.slice(i, i + size);
      if (k === 'm' && i === 0) {
        x = rel ? x + p[0] : p[0]; y = rel ? y + p[1] : p[1]; sx = x; sy = y;
        cuts.push(cut = { d: `M${+x.toFixed(4)} ${+y.toFixed(4)}`, points: [[x, y]] });
        continue;
      }
      if (!cut.d || (cut.d.endsWith('z') && i === 0)) cut.d += `M${+x.toFixed(4)} ${+y.toFixed(4)}`;
      cut.d += `${k === 'm' ? (rel ? 'l' : 'L') : letter}${p.join(' ')}`;
      const ox = rel ? x : 0, oy = rel ? y : 0;
      if (k === 'h') x = ox + p[0]; else if (k === 'v') y = oy + p[0];
      else { if (k !== 'a') for (let j = 0; j < size - 2; j += 2) see(ox + p[j], oy + p[j + 1]); x = ox + p[size - 2]; y = oy + p[size - 1]; }
      see(x, y);
    }
  }
  const boxes = cuts.map(({ d: own, points }) => { const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]), l = Math.min(...xs), t = Math.min(...ys); return { d: own, box: [l, t, Math.max(...xs) - l, Math.max(...ys) - t] }; });
  const inside = (a, b) => a.box[0] >= b.box[0] && a.box[1] >= b.box[1] && a.box[0] + a.box[2] <= b.box[0] + b.box[2] && a.box[1] + a.box[3] <= b.box[1] + b.box[3];
  const out = [];
  for (const c of boxes) { const home = out.find((o) => inside(c, o)); if (home) home.d += c.d; else out.push(c); }
  return out;
}
