// Content, path and budget checks from SPEC.md §7.1, §7.4 and §8.4.
import { resolve, sep } from 'node:path';

const SMIL = ['animate', 'animatemotion', 'animatetransform', 'animatecolor', 'set', 'discard', 'mpath'];
const FORBIDDEN = ['script', 'foreignobject', 'iframe', 'object', 'embed', ...SMIL];

/** The §7.4 SVG content rule over an SVG string. Returns a list of problems. */
export function svgProblems(svg) {
  const p = [];
  for (const m of svg.matchAll(/<\s*([A-Za-z][\w:-]*)/g)) {
    const name = m[1].toLowerCase().replace(/^svg:/, '');
    if (FORBIDDEN.includes(name)) p.push(`<${m[1]}> element`);
  }
  for (const m of svg.matchAll(/\s(on[a-z]+)\s*=/gi)) p.push(`event handler ${m[1]}`);
  for (const m of svg.matchAll(/\s((?:xlink:)?href)\s*=\s*"([^"]*)"/gi)) if (!m[2].startsWith('#')) p.push(`external ${m[1]}="${m[2].slice(0, 40)}"`);
  for (const m of svg.matchAll(/url\(\s*(['"]?)([^)'"]*)\1\s*\)/gi)) if (!m[2].startsWith('#')) p.push(`non-fragment url(${m[2].slice(0, 40)})`);
  if (/@import/i.test(svg)) p.push('CSS @import');
  if (/<!ENTITY/i.test(svg)) p.push('entity declaration');
  return [...new Set(p)];
}

/** The same rule over every SVG fragment of a DiceBear definition (elements, attributes, text). */
export function definitionProblems(def) {
  const p = [];
  const walkEl = (e, where) => {
    if (!e || typeof e !== 'object') return;
    if (e.type === 'element') {
      const name = String(e.name || '').toLowerCase();
      if (FORBIDDEN.includes(name)) p.push(`${where}: <${e.name}> element`);
      for (const [k, v] of Object.entries(e.attributes || {})) {
        if (/^on/i.test(k)) p.push(`${where}: event handler ${k}`);
        const s = typeof v === 'string' ? v : '';
        if (/^(xlink:)?href$/i.test(k) && !s.startsWith('#')) p.push(`${where}: external ${k}`);
        for (const m of s.matchAll(/url\(\s*(['"]?)([^)'"]*)\1\s*\)/gi)) if (!m[2].startsWith('#')) p.push(`${where}: non-fragment url() in ${k}`);
        if (/@import/i.test(s)) p.push(`${where}: @import in ${k}`);
      }
    }
    if (e.type === 'text' && typeof e.value === 'string' && /@import|url\(\s*['"]?(?!#)/i.test(e.value)) p.push(`${where}: text with @import or url()`);
    (e.children || []).forEach((c, i) => walkEl(c, `${where}.children[${i}]`));
  };
  (def.canvas?.elements || []).forEach((e, i) => walkEl(e, `canvas[${i}]`));
  for (const [c, comp] of Object.entries(def.components || {}))
    for (const [v, variant] of Object.entries(comp.variants || {})) (variant.elements || []).forEach((e, i) => walkEl(e, `${c}.${v}[${i}]`));
  return p;
}

const SAFE = /^(?!\/)(?!(?:.*\/)?\.\.?(?:\/|$))[^\s:\\%]+$/;

/** §7.1: relative, no scheme/colon/backslash/%, no leading slash, no . or .. segment, resolves inside root. */
export function pathProblem(root, p) {
  if (typeof p !== 'string' || !SAFE.test(p)) return `unsafe path ${JSON.stringify(p)}`;
  const abs = resolve(root, p);
  if (abs !== resolve(root) && !abs.startsWith(resolve(root) + sep)) return `path escapes root: ${p}`;
  return null;
}

/** Every relative path a manifest names. */
export function manifestPaths(m) {
  const out = [];
  const files = (map) => { for (const v of Object.values(map || {})) out.push(...(Array.isArray(v) ? v : [v])); };
  if (m.renderer) for (const k of ['definition', 'descriptor', 'entry']) if (m.renderer[k]) out.push(m.renderer[k]);
  for (const set of Object.values(m.assets || {})) {
    files(set.files);
    if (set.small) files(set.small.files);
    const sizes = set.sizes?.['image/png'];
    if (sizes) for (const v of Object.values(set.files || {})) for (const f of Array.isArray(v) ? v : [v]) if (f.endsWith('.svg')) for (const s of sizes) out.push(f.replace(/\.svg$/, `-${s}.png`));
  }
  out.push(...Object.keys(m.integrity || {}));
  return [...new Set(out)];
}

// §8.4, in bytes. KB is read as 1,000 bytes and KiB as 1,024, as the table writes them.
export const BUDGET = {
  stillSmall: 20_000, // ≤ 64 px
  stillLarge: 100_000, // 512 px
  svg: 128_000,
  l0Set: 512_000,
  loop: 512 * 1024,
  loopSeconds: 5,
  l1Package: 2_000_000,
  l1Clips: 8,
};
