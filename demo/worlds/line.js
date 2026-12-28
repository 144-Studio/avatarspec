// The line between two worlds. A viewer pulls it with a finger, a mouse or the arrow keys; until somebody does, the
// scene moves it on its own.

import { smooth } from './runtime/math.js';

/**
 * moves: [{ at, to, for }], in seconds of the scene; `to` is how much of the picture the first world keeps, 0 to 1, or a
 * function that says so at that moment, for a line that rests on somebody.
 */
export function createLine(handle, moves, { names, change }) {
  const box = handle.parentElement;
  let value = 1;
  let held = false; // somebody has taken it: from then on it is theirs
  let grab = null;

  const EDGE = 26; // the middle of the handle comes no closer to the side, so all of it, 22 each way, stays inside
  const shown = () => Math.min(Math.max(value * box.clientWidth, EDGE), box.clientWidth - EDGE);

  function put(v) {
    value = Math.min(Math.max(v, 0), 1);
    handle.style.transform = `translateX(${shown() - 22}px)`;
    handle.dataset.at = value >= 1 ? 'end' : value <= 0 ? 'start' : 'between';
    const share = Math.round((1 - value) * 100);
    if (Number(handle.getAttribute('aria-valuenow')) !== share || !handle.hasAttribute('aria-valuetext')) {
      handle.setAttribute('aria-valuenow', String(share));
      handle.setAttribute('aria-valuetext', share === 0 ? names[0] : share === 100 ? names[1] : `${share}% ${names[1]}`);
    }
    change(value);
  }
  const at = (e) => e.clientX - box.getBoundingClientRect().left;
  handle.addEventListener('pointerdown', (e) => { handle.setPointerCapture(e.pointerId); grab = at(e) - shown(); held = true; e.preventDefault(); handle.focus({ preventScroll: true }); });
  handle.addEventListener('pointermove', (e) => {
    if (grab === null) return;
    const w = box.clientWidth;
    const x = at(e) - grab;
    const near = EDGE + w * 0.015; // as far as the handle goes, and a little before
    put(x > w - near ? 1 : x < near ? 0 : x / w);
  });
  for (const type of ['pointerup', 'pointercancel']) handle.addEventListener(type, () => { grab = null; });
  handle.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 0.2 : 0.05;
    const to = { ArrowLeft: value - step, ArrowDown: value + step, ArrowRight: value + step, ArrowUp: value - step, PageUp: value - 0.25, PageDown: value + 0.25, Home: 1, End: 0 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    held = true;
    put(Math.round(to * 100) / 100);
  });
  new ResizeObserver(() => put(value)).observe(box);

  return {
    get value() { return value; },
    get held() { return held; },
    /** Where the scene wants the line at t. With reduced motion it is there at once. */
    follow(t, calm) {
      if (held) return;
      let v = 1;
      for (const m of moves) { if (t < m.at) break; v += ((typeof m.to === 'function' ? m.to() : m.to) - v) * (calm ? 1 : smooth((t - m.at) / m.for)); }
      handle.classList.toggle('ask', moves.length > 0 && t > moves[0].at - 2.2 && t < moves[0].at);
      if (v !== value) put(v);
    },
    put,
    release() { held = false; },
  };
}
