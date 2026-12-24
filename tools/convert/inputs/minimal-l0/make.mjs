// Writes the hand-drawn disc-face stills of the minimal L0 package (CC0 1.0).
// Each still is plain SVG: one disc, two eyes, a mouth and, for some states, a mark.
// Run: node tools/convert/inputs/minimal-l0/make.mjs   (then convert.mjs minimal-l0)
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const INK = '#2B2118', DISC = '#F2C14E', MUTED = '#D9D0C1', PAPER = '#FFFFFF', BLUSH = '#E8806A';
const line = (d, w = 5) => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const dot = (x, y, r = 6, fill = INK) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
const disc = (fill = DISC) => `<circle cx="58" cy="70" r="50" fill="${fill}" stroke="${INK}" stroke-width="4"/>`;
const eyes = (dx = 0, dy = 0, r = 6) => dot(42 + dx, 64 + dy, r) + dot(74 + dx, 64 + dy, r);
// Marks sit top right, outside the face. A speech balloon asks; a thought balloon thinks; a burst is trouble.
const speech = `<path d="M90 50 L84 62 L99 52 A22 22 0 1 0 90 50 Z" fill="${PAPER}" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>`;
const question = speech + line('M95 22 Q96 14 104 14 Q112 15 111 23 Q110 29 104 31 L104 35', 4.5) + dot(104, 42, 3);
const thought = `<circle cx="102" cy="28" r="21" fill="${PAPER}" stroke="${INK}" stroke-width="4"/><circle cx="88" cy="51" r="4.5" fill="${PAPER}" stroke="${INK}" stroke-width="3"/>` + dot(93, 28, 3.2) + dot(102, 28, 3.2) + dot(111, 28, 3.2);
const burstPts = Array.from({ length: 16 }, (_, i) => { const a = (i / 16) * 2 * Math.PI - Math.PI / 2, r = i % 2 ? 16 : 24; return `${(102 + r * Math.cos(a)).toFixed(1)} ${(28 + r * Math.sin(a)).toFixed(1)}`; });
const bang = `<path d="M${burstPts.join(' L')} Z" fill="${INK}" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>` + `<path d="M102 16 V32" stroke="${PAPER}" stroke-width="5" stroke-linecap="round"/>` + dot(102, 40, 3, PAPER);
const zzz = line('M86 28 H100 L86 42 H100', 4) + line('M104 10 H114 L104 20 H114', 3.5);

const STILLS = {
  idle: disc() + eyes() + line('M42 86 Q58 98 74 86'),
  listening: disc() + eyes(0, 0, 7.5) + line('M34 50 Q42 43 50 50', 4) + line('M66 50 Q74 43 82 50', 4) + line('M50 88 H66'),
  thinking: disc() + eyes(0, -5) + line('M30 51 L46 48', 4) + line('M48 90 Q58 86 68 90') + thought,
  working: disc() + line('M35 64 H49') + line('M67 64 H81') + line('M34 54 L50 57', 4) + line('M82 54 L66 57', 4) + line('M48 88 H68'),
  speaking: disc() + eyes() + `<ellipse cx="58" cy="88" rx="10" ry="8" fill="${INK}"/>`,
  'needs-you': disc() + eyes(0, 0, 7.5) + line('M34 50 Q42 44 50 50', 4) + line('M66 50 Q74 44 82 50', 4) + `<circle cx="58" cy="89" r="5" fill="none" stroke="${INK}" stroke-width="4.5"/>` + question,
  error: disc() + line('M36 58 L48 70 M48 58 L36 70') + line('M68 58 L80 70 M80 58 L68 70') + line('M40 90 Q44 84 48 90 T56 90 T64 90 T72 90', 4.5) + bang,
  offline: disc(MUTED) + line('M35 64 Q42 70 49 64') + line('M67 64 Q74 70 81 64') + line('M50 88 H66') + zzz,
  glad: disc() + line('M35 67 Q42 56 49 67') + line('M67 67 Q74 56 81 67') + `<path d="M40 82 Q58 104 76 82 Z" fill="${INK}" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>`,
  curious: disc() + dot(42, 64, 6) + dot(74, 63, 8.5) + line('M66 46 Q74 40 84 45', 4) + `<circle cx="60" cy="89" r="4.5" fill="none" stroke="${INK}" stroke-width="4"/>`,
  sheepish: disc() + `<ellipse cx="34" cy="80" rx="7" ry="4.5" fill="${BLUSH}"/><ellipse cx="82" cy="80" rx="7" ry="4.5" fill="${BLUSH}"/>` + eyes(-2, 6) + line('M44 90 Q50 86 56 90 T68 90', 4.5),
};

for (const [mode, body] of Object.entries(STILLS)) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><!-- Avatar Spec sample art: disc, ${mode}. CC0 1.0. -->${body}</svg>\n`;
  writeFileSync(join(HERE, `disc-${mode}.svg`), svg);
}
console.log(`wrote ${Object.keys(STILLS).length} stills`);
