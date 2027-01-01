// Draws the game on one canvas: the sky, the level, the character from its package's sheet, and over it what the host
// adds for the agent's state (a label and the standard badge, SPEC.md §8.2). Everything but the character is drawn
// here with plain rectangles, so the page loads no art besides the package.
//
// One art pixel is always a whole number of screen pixels, so the pixels stay square at every size.

import { badgeFor } from '../../component/as-avatar.js';
import { BODY, TILE, tileAt } from './game.js';

export const VIEW_H = 11 * TILE; // art px: the whole height of the level shows
const FRAME = 48; // art px: a frame of the character, on the sheet at 4 sheet px to 1 (tools/platformer/draw.mjs)
const FEET = 46; // art px from the top of a frame to the ground line

const INK = '#23213a';
const SKY = ['#8fd3ee', '#a9def2', '#c6ebf6', '#e1f5f9'];
const CLOUDS = [[40, 18], [210, 34], [420, 14], [640, 40], [880, 22], [1100, 36], [1340, 16], [1560, 30]];
const BADGE = { attention: '#2a50b8', error: '#c2362b', offline: '#5d5f66' };
const STATE_WORDS = { 'needs-you': 'needs you' };

export function createView(canvas) {
  const ctx = canvas.getContext('2d');
  let k = 1; // screen px per art px
  let vw = 320; // art px across
  let dpr = 1;
  let camera = 0;
  let font = 'system-ui, sans-serif';

  function resize() {
    // The room inside the box's padding: on a phone the box keeps a strip at the bottom for the thumb buttons.
    const style = getComputedStyle(canvas.parentElement);
    const outer = canvas.parentElement.getBoundingClientRect();
    const box = {
      width: outer.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
      height: outer.height - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom),
    };
    if (!(box.width > 0) || !(box.height > 0)) return;
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    k = Math.max(1, Math.floor((box.height * dpr) / VIEW_H));
    while (k > 1 && (box.width * dpr) / k < 12 * TILE) k -= 1; // never fewer than 12 tiles across
    vw = Math.max(1, Math.floor((box.width * dpr) / k));
    canvas.width = vw * k;
    canvas.height = VIEW_H * k;
    canvas.style.width = `${canvas.width / dpr}px`;
    canvas.style.height = `${canvas.height / dpr}px`;
    font = getComputedStyle(canvas).fontFamily || font;
  }

  const rect = (x, y, w, h, colour) => { ctx.fillStyle = colour; ctx.fillRect(x, y, w, h); };

  function backdrop() {
    const band = VIEW_H / SKY.length;
    SKY.forEach((colour, i) => rect(0, Math.floor(i * band), vw, Math.ceil(band), colour));
    for (const [x, y] of CLOUDS) {
      const cx = Math.round(x - camera * 0.2);
      if (cx < -40 || cx > vw) continue;
      rect(cx + 6, y, 18, 4, '#ffffff'); rect(cx, y + 4, 32, 6, '#ffffff'); rect(cx + 2, y + 10, 28, 2, '#dff1f8');
    }
    // Two rows of hills, in steps of 4 px, moving slower than the ground. Whole numbers only, so they never shimmer.
    const hill = (x, period, height) => { const t = ((x % period) + period) % period; return Math.floor((height * Math.min(t, period - t) * 2) / period); };
    for (const [speed, period, height, base, colour] of [[0.35, 176, 34, 100, '#a8dcc0'], [0.6, 112, 26, 118, '#86c9a4']]) {
      const offset = Math.floor(camera * speed);
      for (let x = -(offset % 4); x < vw; x += 4) {
        const wx = x + offset;
        const top = base - hill(wx, period, height) - hill(wx + 40, period * 2 + 8, height / 2);
        rect(x, top, 4, VIEW_H - top, colour);
      }
    }
  }

  function tile(level, c, r, world, tick, reduced) {
    const t = tileAt(level, c, r);
    const x = c * TILE - camera;
    const y = r * TILE;
    if (t === '#') {
      rect(x, y, TILE, TILE, '#a9734b');
      for (const [dx, dy] of [[3, 9], [11, 6], [7, 13]]) rect(x + ((dx + c * 5) % 14), y + ((dy + r * 3) % 12) + 3, 2, 1, '#8c5d3b');
      if (tileAt(level, c, r - 1) !== '#') {
        rect(x, y, TILE, 5, '#74c365'); rect(x, y, TILE, 1, '#a4e48f'); rect(x, y + 5, TILE, 1, '#4c9a4a');
        for (let dx = (c % 2) * 2; dx < TILE; dx += 4) rect(x + dx, y + 6, 1, 1, '#4c9a4a');
      }
    } else if (t === 'B') {
      rect(x, y, TILE, TILE, '#cdbfa9');
      rect(x, y, TILE, 1, '#eee5d6'); rect(x, y, 1, TILE, '#eee5d6');
      rect(x, y + TILE - 1, TILE, 1, '#9a8d7a'); rect(x + TILE - 1, y, 1, TILE, '#9a8d7a');
      rect(x + 3, y + 3, 2, 2, '#9a8d7a'); rect(x + 11, y + 11, 2, 2, '#9a8d7a');
    } else if (t === '=') {
      rect(x, y, TILE, 5, '#c8955a'); rect(x, y, TILE, 1, '#e6bd86'); rect(x, y + 4, TILE, 1, '#8c6136');
      if (tileAt(level, c - 1, r) !== '=') rect(x + 1, y + 5, 2, 4, '#8c6136');
      if (tileAt(level, c + 1, r) !== '=') rect(x + TILE - 3, y + 5, 2, 4, '#8c6136');
      rect(x + TILE - 1, y + 1, 1, 3, '#8c6136');
    } else if (t === 'L') {
      const i = level.letters.findIndex((l) => l.c === c && l.r === r);
      if (world.got[i]) return;
      const bob = reduced ? 0 : [0, -1, -1, 0, 1, 1][Math.floor(tick / 10) % 6];
      const lx = x + 2;
      const ly = y + 4 + bob;
      rect(lx, ly, 12, 9, INK); rect(lx + 1, ly + 1, 10, 7, '#ffffff');
      for (let d = 0; d < 4; d++) { rect(lx + 1 + d, ly + 1 + d, 1, 1, '#b9bccb'); rect(lx + 10 - d, ly + 1 + d, 1, 1, '#b9bccb'); }
      rect(lx + 5, ly + 4, 2, 2, '#ff5d5d');
    } else if (t === 'M') {
      const up = world.delivered !== null;
      rect(x + 7, y + 6, 2, 10, INK);
      rect(x + 1, y - 6, 14, 12, INK); rect(x + 2, y - 5, 12, 10, '#4169d1'); rect(x + 2, y - 5, 12, 1, '#7d9bea');
      rect(x + 4, y - 1, 8, 1, INK);
      if (up) { rect(x + 14, y - 10, 1, 8, INK); rect(x + 15, y - 10, 4, 3, '#ff5d5d'); } else { rect(x + 15, y - 3, 4, 1, INK); rect(x + 15, y - 2, 4, 3, '#ff5d5d'); }
    }
  }

  // A rounded box of text in screen pixels, centred on cx with its bottom at `bottom`; returns nothing.
  function chip(text, cx, bottom, { fill = 'rgb(255 255 255 / 0.94)', colour = INK } = {}) {
    const size = Math.round(12 * dpr);
    ctx.font = `600 ${size}px ${font}`;
    const w = Math.ceil(ctx.measureText(text).width) + size;
    const h = Math.round(size * 1.7);
    const x = Math.round(Math.max(4 * dpr, Math.min(cx - w / 2, canvas.width - w - 4 * dpr)));
    const y = Math.round(Math.max(4 * dpr, bottom - h));
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, h / 2);
    ctx.fill();
    ctx.fillStyle = colour;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + w / 2, y + h / 2 + dpr);
  }

  /**
   * One picture of the game.
   * @param {object} scene { world, pkg, picture, state, reduced } where `picture` is from replay.js pictureFor()
   */
  function draw({ world, pkg, picture, state, reduced }) {
    const { level, player: p } = world;
    // The camera keeps the character near the middle. Under reduced motion it moves a screen at a time and stays put.
    const want = p.x - vw / 2;
    const page = Math.max(TILE, vw - 6 * TILE);
    const to = reduced ? Math.floor((p.x - 3 * TILE) / page) * page : want;
    camera = Math.round(Math.max(0, Math.min(to, level.width - vw)));

    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.imageSmoothingEnabled = false;
    backdrop();
    const first = Math.floor(camera / TILE);
    for (let r = 0; r < level.lines; r++) for (let c = first; c <= first + Math.ceil(vw / TILE); c++) tile(level, c, r, world, world.tick, reduced);

    const px = Math.round(p.x) - camera;
    const py = Math.round(p.y);
    if (p.onGround) { ctx.globalAlpha = 0.18; rect(px - 8, py, 16, 2, INK); ctx.globalAlpha = 1; }
    if (picture) {
      const f = picture.rect;
      ctx.save();
      ctx.translate(px - FRAME / 2, py - FEET);
      if (picture.flip) { ctx.translate(FRAME, 0); ctx.scale(-1, 1); }
      ctx.drawImage(pkg.bitmap, f.x, f.y, f.w, f.h, 0, 0, FRAME, FRAME);
      ctx.restore();
    }

    // What the host adds, in screen pixels so the words are sharp: the agent's state beside the body, whatever the
    // body is doing, and the attention badge at the bottom-right of its box.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const sx = px * k;
    const sy = py * k;
    if (state !== 'idle') chip(STATE_WORDS[state] ?? state, sx, sy - (FEET + 3) * k);
    const badge = badgeFor({ attention: 'approval' }, state);
    if (badge) {
      const r = Math.round(9 * dpr);
      const bx = sx + (BODY.w / 2 + 4) * k;
      const by = sy - 5 * k;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(bx, by, r + 2 * dpr, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = BADGE[badge.kind] ?? INK;
      ctx.beginPath(); ctx.arc(bx, by, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${Math.round(13 * dpr)}px ${font}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badge.glyph, bx, by + dpr);
    }
  }

  return { resize, draw };
}
