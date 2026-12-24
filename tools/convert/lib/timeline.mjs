// Evaluates the CSS keyframe animations that the DiceBear 11 core emits for a definition's
// `animations`, so a converter can bake an animated SVG into still frames without a browser.
//
// The core writes one wrapper per animated track, outermost first:
//   <g class="dba-<hash>-<n>"> … </g>
// and one rule per wrapper inside a single <style> element:
//   .dba-…{[transform-box:fill-box;transform-origin:X% Y%;]animation:<dur>s <easing> <delay>s <iterations> <direction> <fill> <keyframes>}
//   @keyframes dbk-…{0%{transform:scaleY(1)}…}
// Each keyframes block animates exactly one track: translateX/Y (px), rotate (deg), scaleX/Y, or opacity.

const REST = { translateX: 0, translateY: 0, rotate: 0, scaleX: 1, scaleY: 1, opacity: 1 };

const KEYWORDS = {
  linear: [0, 0, 1, 1],
  ease: [0.25, 0.1, 0.25, 1],
  'ease-in': [0.42, 0, 1, 1],
  'ease-out': [0, 0, 0.58, 1],
  'ease-in-out': [0.42, 0, 0.58, 1],
};

function parseEasing(css) {
  css = css.trim();
  if (css === 'step-end') return { step: 'end' };
  if (css === 'step-start') return { step: 'start' };
  if (KEYWORDS[css]) return { bezier: KEYWORDS[css] };
  const m = css.match(/^cubic-bezier\(([^)]+)\)$/);
  if (m) return { bezier: m[1].split(',').map(Number) };
  throw new Error(`unsupported easing: ${css}`);
}

function bezierY([x1, y1, x2, y2], x) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const cx = (t) => 3 * (1 - t) * (1 - t) * t * x1 + 3 * (1 - t) * t * t * x2 + t * t * t;
  const cy = (t) => 3 * (1 - t) * (1 - t) * t * y1 + 3 * (1 - t) * t * t * y2 + t * t * t;
  let lo = 0, hi = 1, t = x;
  for (let i = 0; i < 60; i++) {
    t = (lo + hi) / 2;
    if (cx(t) < x) lo = t; else hi = t;
  }
  return cy(t);
}

function ease(e, p) {
  if (e.step === 'end') return p < 1 ? 0 : 1;
  if (e.step === 'start') return p > 0 ? 1 : 0;
  return bezierY(e.bezier, p);
}

function parseDecl(decl) {
  const out = {};
  for (const part of decl.split(';')) {
    const i = part.indexOf(':');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

function parseKeyframes(body) {
  const frames = [];
  let track;
  for (const m of body.matchAll(/([\d.]+)%\{([^}]*)\}/g)) {
    const d = parseDecl(m[2]);
    let value;
    if (d.transform) {
      const t = d.transform.match(/^(translateX|translateY|rotate|scaleX|scaleY)\(([-\d.e]+)(px|deg)?\)$/);
      if (!t) throw new Error(`unsupported keyframe transform: ${d.transform}`);
      track = t[1];
      value = Number(t[2]);
    } else if (d.opacity !== undefined) {
      track = 'opacity';
      value = Number(d.opacity);
    } else throw new Error(`unsupported keyframe: ${m[2]}`);
    frames.push({ at: Number(m[1]), value, easing: d['animation-timing-function'] });
  }
  return { track, frames };
}

/** Parses the core's <style> element into wrapper class → animation. */
export function parseAnimations(svg) {
  const style = svg.match(/<style>([\s\S]*?)<\/style>/);
  if (!style) return new Map();
  const css = style[1].replace(/^@media \(prefers-reduced-motion:no-preference\)\{([\s\S]*)\}$/, '$1');
  const keyframes = new Map();
  for (const m of css.matchAll(/@keyframes ([\w-]+)\{((?:[\d.]+%\{[^}]*\})+)\}/g)) keyframes.set(m[1], parseKeyframes(m[2]));
  const out = new Map();
  for (const m of css.matchAll(/\.(dba-[\w-]+)\{([^}]*)\}/g)) {
    const d = parseDecl(m[2]);
    const a = d.animation.split(/\s+/);
    if (a.length !== 7) throw new Error(`unexpected animation shorthand: ${d.animation}`);
    const [dur, easing, delay, iterations, direction, fill, name] = a;
    const kf = keyframes.get(name);
    if (!kf) throw new Error(`missing keyframes ${name}`);
    const origin = (d['transform-origin'] || '50% 50%').split(/\s+/).map((v) => Number(v.replace('%', '')) / 100);
    out.set(m[1], {
      className: m[1],
      duration: Number(dur.replace('s', '')),
      easing: parseEasing(easing),
      delay: Number(delay.replace('s', '')),
      iterations: iterations === 'infinite' ? Infinity : Number(iterations),
      direction,
      fill,
      track: kf.track,
      frames: kf.frames.map((f) => ({ ...f, easing: f.easing ? parseEasing(f.easing) : undefined })),
      fillBox: d['transform-box'] === 'fill-box',
      origin,
    });
  }
  return out;
}

/** The track value at a progress `pct` (0–100) through one iteration. */
export function valueAt(anim, pct) {
  const f = anim.frames;
  if (pct <= f[0].at) return f[0].value;
  for (let i = 0; i < f.length - 1; i++) {
    const a = f[i], b = f[i + 1];
    if (pct <= b.at) {
      const p = b.at === a.at ? 1 : (pct - a.at) / (b.at - a.at);
      return a.value + (b.value - a.value) * ease(a.easing || anim.easing, p);
    }
  }
  return f[f.length - 1].value;
}

export const restOf = (track) => REST[track];
export const isRest = (track, v) => Math.abs(v - REST[track]) < 1e-9;

/**
 * The value at playback time u (seconds into the cycle, delay ignored), honouring direction.
 */
export function valueAtTime(anim, u) {
  const P = anim.duration;
  const k = Math.floor(u / P + 1e-9);
  let local = (u - k * P) / P;
  if (local < 0) local = 0;
  const reversed = (anim.direction === 'reverse') || (anim.direction === 'alternate' && k % 2 === 1) || (anim.direction === 'alternate-reverse' && k % 2 === 0);
  if (reversed) local = 1 - local;
  return valueAt(anim, local * 100);
}

/**
 * Maps loop time t (0 ≤ t < S) to playback time for a seamless loop of S seconds:
 * a timeline whose period divides S plays from its start; a longer one shows the last S seconds
 * of its cycle, so its non-rest part (a blink) lands at the end of the loop and the loop's frame 0
 * is a rest point of the cycle. Anything else cannot loop seamlessly and is refused.
 */
export function loopMapper(anim, S) {
  const P = anim.duration * (anim.direction.startsWith('alternate') ? 2 : 1);
  if (P <= S + 1e-9) {
    const n = S / P;
    if (Math.abs(n - Math.round(n)) > 1e-6) throw new Error(`${anim.className}: period ${P}s does not divide the ${S}s loop`);
    return (t) => t;
  }
  const shift = P - S;
  if (!isRest(anim.track, valueAtTime(anim, shift))) throw new Error(`${anim.className}: not at rest ${S}s before the end of its ${P}s cycle`);
  return (t) => t + shift;
}

/** Finds the end index of the element that starts at `start` (a '<g' tag), matching nested <g>. */
function matchG(svg, start) {
  const re = /<g\b[^>]*>|<\/g>/g;
  re.lastIndex = start;
  let depth = 0, m;
  while ((m = re.exec(svg))) {
    if (m[0] === '</g>') { depth--; if (depth === 0) return { openEnd: svg.indexOf('>', start) + 1, closeStart: m.index, end: m.index + 4 }; }
    else depth++;
  }
  throw new Error('unbalanced <g>');
}

/** Lists animated wrappers with their inner markup. */
export function wrappers(svg) {
  const out = [];
  for (const m of svg.matchAll(/<g class="(dba-[\w-]+)"([^>]*)>/g)) {
    const r = matchG(svg, m.index);
    out.push({ className: m[1], attrs: m[2], start: m.index, ...r, inner: svg.slice(r.openEnd, r.closeStart) });
  }
  return out;
}

/** Removes every animated wrapper tag, keeping its content. */
export function unwrapAll(markup) {
  let s = markup;
  for (;;) {
    const m = s.match(/<g class="dba-[\w-]+"[^>]*>/);
    if (!m) return s;
    const r = matchG(s, m.index);
    s = s.slice(0, m.index) + s.slice(r.openEnd, r.closeStart) + s.slice(r.end);
  }
}

export const stripStyle = (svg) => svg.replace(/<style>[\s\S]*?<\/style>/g, '');

/**
 * Builds a still frame: the <style> removed and each wrapper replaced by a static transform
 * (or removed when at rest). `values` maps class → track value; `boxes` maps class → fill-box.
 */
export function frameSvg(svg, anims, values, boxes) {
  let s = stripStyle(svg);
  for (;;) {
    const m = s.match(/<g class="(dba-[\w-]+)"([^>]*)>/);
    if (!m) return s;
    const r = matchG(s, m.index);
    const a = anims.get(m[1]);
    const v = values.get(m[1]);
    const inner = s.slice(r.openEnd, r.closeStart);
    let open = null;
    if (!isRest(a.track, v)) {
      const n = (x) => +x.toFixed(4);
      const box = boxes.get(m[1]);
      const ox = box ? n(box.x + box.width * a.origin[0]) : 0, oy = box ? n(box.y + box.height * a.origin[1]) : 0;
      switch (a.track) {
        case 'translateX': open = `<g transform="translate(${n(v)} 0)">`; break;
        case 'translateY': open = `<g transform="translate(0 ${n(v)})">`; break;
        case 'rotate': open = `<g transform="translate(${ox} ${oy}) rotate(${n(v)}) translate(${-ox} ${-oy})">`; break;
        case 'scaleX': open = `<g transform="translate(${ox} ${oy}) scale(${n(v)} 1) translate(${-ox} ${-oy})">`; break;
        case 'scaleY': open = `<g transform="translate(${ox} ${oy}) scale(1 ${n(v)}) translate(${-ox} ${-oy})">`; break;
        case 'opacity': open = `<g opacity="${n(v)}">`; break;
      }
    } else if (/opacity=/.test(m[2])) open = `<g${m[2]}>`; // resting opacity the core moved onto the wrapper
    s = s.slice(0, m.index) + (open ? open + inner + '</g>' : inner) + s.slice(r.end);
  }
}
