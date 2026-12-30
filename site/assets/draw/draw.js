// Draws a generative package's avatar for any name, here in the browser, from the package's own files (SPEC.md §7.3).
// The home page, the package pages and the renderer page all use this one file.
//
//   const bears = drawer('bears-states');
//   warmOn(controls, bears);                               // nothing downloads until someone reaches the controls
//   img.src = await bears.picture('Ada', 'thinking');      // rejects if this name cannot be drawn
//
// The name stays in the browser. When a call rejects, the page must say so, and must not leave another name's face
// under the name that was asked for.

const LIBRARY = './dicebear-core-11.2.1.js';
const calm = matchMedia('(prefers-reduced-motion: reduce)');

/** Runs `make` once and keeps its result. A failure is not kept, so the next call tries again. */
const once = (make) => { let p = null; return () => (p ??= make().catch((e) => { p = null; throw e; })); };

let tries = 0;
// A browser may remember that a script failed to load, so a second try asks for a new address.
const library = once(() => import(tries++ ? `${LIBRARY}?try=${tries}` : LIBRARY));

const LETTER = /(?!\p{Default_Ignorable_Code_Point})[\p{Lu}\p{Ll}\p{Lt}\p{Lo}\p{Nd}]/u;
/** The initial of a name: one letter or digit, as a capital, or "-" for a name that has neither (SPEC.md §7.10). */
export function initialOf(name) {
  const first = String(name ?? '').normalize('NFKC').match(LETTER)?.[0];
  if (!first) return '-';
  return /\p{Script=Georgian}/u.test(first) ? first : String.fromCodePoint(first.toUpperCase().codePointAt(0));
}

const hashes = new Map();
/** sha256 of the name exactly as given, in hex: what the packages' own sample folders are named after. */
export async function seedOf(name) {
  if (typeof name !== 'string' || !name.trim()) throw new Error('draw: no name');
  if (!hashes.has(name)) {
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(name)));
    if (hashes.size > 500) hashes.clear();
    hashes.set(name, Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(''));
  }
  return hashes.get(name);
}

async function json(url, integrity) {
  const r = await fetch(url, integrity ? { integrity } : {});
  if (!r.ok) throw new Error(`draw: ${url} answered ${r.status}`);
  return r.json();
}

const toUrl = (svg) => `data:image/svg+xml,${encodeURIComponent(svg)}`;

/** The same picture without the marks DiceBear works out from the seed and puts in its ids. */
function unmarked(svg) {
  const marks = new Set(Array.from(svg.matchAll(/\bid="clip-([0-9a-f]{8})"|\bdb[ak]-([0-9a-f]{8})-\d/g), (m) => m[1] ?? m[2]));
  let out = svg, n = 0;
  for (const mark of marks) out = out.replaceAll(mark, `x${n++}`);
  return out;
}

/** One package, by its folder name on this site. */
export function drawer(id) {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) throw new Error('draw: not a package folder');
  const base = `/packages/${id}/`;

  const ready = once(async () => {
    const [{ Avatar, Style }, { style, renderer }] = await Promise.all([library(), (async () => {
      const { seed, renderer, integrity } = await json(`${base}avatar.json`);
      if (renderer?.type !== 'dicebear-definition/3' || renderer.core !== '11') throw new Error(`draw: ${id} is not a package this can draw`);
      if (seed?.input !== 'name' || seed.derive !== 'sha256' || Object.keys(seed).length !== 2) throw new Error(`draw: ${id} makes its seed another way`);
      if (!/^[a-z0-9-]+\.definition\.json$/.test(renderer.definition) || !integrity?.[renderer.definition]) throw new Error(`draw: ${id} has no checked definition`);
      return { renderer, style: await json(base + renderer.definition, integrity[renderer.definition]) };
    })()]);
    const own = new Map();
    /** The style that draws this name: the same for every name, unless the package writes the name's initial. */
    const styleOf = (name) => {
      const letter = renderer.initial === 'name' ? initialOf(name) : null;
      if (!own.has(letter)) {
        if (own.size > 100) own.clear();
        own.set(letter, new Style(letter === null ? style : JSON.parse(JSON.stringify(style), (k, v) => (v?.type === 'variable' && v.name === 'initial' ? letter : v))));
      }
      return own.get(letter);
    };
    return { Avatar, renderer, styleOf };
  });

  /**
   * The SVG text of `name` in `state`. Show it only as an image, never as part of the page.
   *   still        no blinking or talking movement; when left out, follows the reader's reduced motion setting
   *   transparent  no background colour
   *   parts        a drawing to use for a part, such as { mouth: 'open' }: only parts the package's states change
   */
  async function draw(name, state = 'idle', { still = calm.matches, transparent = false, parts = {} } = {}) {
    const { Avatar, renderer, styleOf } = await ready(), style = styleOf(name);
    if (!Object.hasOwn(renderer.expressions, state)) throw new Error(`draw: ${id} has no such state`);
    const options = { ...renderer.options, ...renderer.expressions[state] };
    if (still) for (const key of Object.keys(options)) if (key.endsWith('Animation')) delete options[key];
    if (transparent) options.backgroundColor = ['#ffffff00'];
    for (const [part, variant] of Object.entries(parts)) {
      if (!renderer.expressionParts.includes(part) || !style.components().get(part)?.variants().has(variant)) throw new Error(`draw: ${id} has no such part`);
      options[`${part}Variant`] = [variant];
    }
    return new Avatar(style, { ...options, seed: await seedOf(name) }).toString();
  }

  return {
    id,
    /** Downloads what drawing needs. Safe to call again. */
    ready: async () => { await ready(); },
    draw,
    /** An address for an <img>, once the browser has shown it can display the picture. */
    async picture(name, state, options) {
      const src = toUrl(await draw(name, state, options)), img = new Image();
      img.src = src;
      await img.decode();
      return src;
    },
    /** A still SVG file to keep. It holds neither the name nor anything worked out from it, apart from the drawing itself. */
    file: async (name, state, options) => new Blob([unmarked(await draw(name, state, { ...options, still: true }))], { type: 'image/svg+xml' }),
  };
}

/** Gets the drawers ready when someone hovers over, taps or tabs into `element`. A download that fails is tried again the next time. */
export function warmOn(element, ...drawers) {
  const events = ['pointerenter', 'pointerdown', 'focusin'];
  const stop = () => { for (const e of events) element.removeEventListener(e, warm); };
  let busy = false;
  async function warm() {
    if (busy) return;
    busy = true;
    try { await Promise.all(drawers.map((d) => d.ready())); stop(); } catch { /* drawing rejects, and the page says so then */ }
    busy = false;
  }
  for (const e of events) element.addEventListener(e, warm);
  return stop;
}
