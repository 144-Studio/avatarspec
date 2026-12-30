// Which SVGs `build` and `preview` accept. They hand the picture to another program, so this is stricter than the
// specification's own rule: everything in the picture must be readable here first.
import { BUDGET, isTag, kb, rasterFacts, readRefs, svgProblems, svgTags } from '../../conformance/rules.mjs';

const XINCLUDE = 'http://www.w3.org/2001/xinclude';
const EMBEDDED = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/; // with its spaces and line breaks taken out

/** Why this SVG file, as bytes, can't be handed to a converter; empty when it can. */
export function pictureProblems(bytes) {
  if (bytes.length > BUDGET.svg) return [`is ${kb(bytes.length)}, over ${kb(BUDGET.svg)}`];
  const text = bytes.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(bytes)) return ['contains bytes that are not UTF-8 text'];
  const problems = svgProblems(text);
  if (/<!DOCTYPE/i.test(text)) problems.push('contains a DOCTYPE');
  if (readRefs(text).toLowerCase().includes(XINCLUDE)) problems.push('contains an element that includes another file');
  for (const { name, attrs } of svgTags(text)) {
    if (/^(?:.*:)?(?:include|fallback)$/i.test(name)) problems.push('contains an element that includes another file');
    for (const [, value] of attrs) {
      const read = readRefs(value).replace(/[\s\p{Cc}]/gu, '');
      if (!/^data:/i.test(read)) continue;
      const [, kind, data] = EMBEDDED.exec(read) ?? [];
      const facts = kind ? rasterFacts(Buffer.from(data, 'base64')) : null;
      if (!facts || facts.kind !== kind || facts.animated) problems.push('contains an embedded picture that is not a plain PNG or JPEG');
      else if (Math.max(facts.width, facts.height) > BUDGET.side) problems.push(`contains an embedded picture over ${BUDGET.side} px`);
    }
  }
  if (!problems.length && !isSquare(text)) problems.push('is not square');
  return [...new Set(problems)];
}

/** Whether the outer <svg> has a square canvas: its viewBox, or its width and height when it has none. */
function isSquare(text) {
  const root = text.split('<').slice(1).some(isTag) ? svgTags(text).next().value : null;
  if (!root || !/^(?:.*:)?svg$/.test(root.name)) return false;
  const attrs = Object.fromEntries(root.attrs);
  const size = (v) => Number(/^\s*([\d.]+)(?:px)?\s*$/.exec(v ?? '')?.[1] ?? NaN);
  const box = attrs.viewBox?.trim().split(/[\s,]+/).map(Number);
  const [w, h] = box ? [box[2], box[3]] : [size(attrs.width), size(attrs.height)];
  // A width and height that disagree with a square viewBox would add empty space, so they must be square too.
  const same = (a, b) => a > 0 && Math.abs(a - b) <= a * 0.001;
  return same(w, h) && (!box || attrs.width === undefined || attrs.height === undefined || attrs.width.trim() === attrs.height.trim());
}
