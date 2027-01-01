// One way to steer a character in every demo: WASD, the arrow keys, and a stick for thumbs.
// Keys count only while `target`, or something in it, has the focus, so the page keeps its own keys everywhere else.
// Nothing here moves anything: it says which way the person is pointing, and the demo decides what that means.

// By place on the keyboard (`code`), so the four keys sit together on every layout.
const WAYS = {
  KeyW: [0, -1], ArrowUp: [0, -1],
  KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
};
const DEAD = 0.18; // of the stick's reach: a resting thumb doesn't move anything
const FULL = 0.95; // pushed this far, the stick runs

/** Which way the held keys point: { x, y }, right and down positive, never longer than 1. */
export function direction(held, axes = 'xy') {
  const any = (axis, sign) => [...held].some((code) => WAYS[code]?.[axis] === sign) ? 1 : 0; // W and the up arrow together are one key
  const x = any(0, 1) - any(0, -1);
  const y = axes === 'x' ? 0 : any(1, 1) - any(1, -1);
  const n = Math.hypot(x, y) || 1;
  return { x: x / n, y: y / n };
}

/** Where a thumb at dx, dy px from the middle of a stick with this reach points, and whether it runs. */
export function thumb(dx, dy, reach) {
  const far = Math.hypot(dx, dy) / reach;
  if (!(far > DEAD)) return { x: 0, y: 0, run: false };
  const k = Math.min(1, far) / Math.hypot(dx, dy);
  return { x: dx * k, y: dy * k, run: far >= FULL };
}

/** True where a key belongs to the thing that has the focus: a field being typed in, a list, a slider. */
export const typing = (el) => Boolean(el?.isContentEditable || el?.closest?.('input, textarea, select, [role="slider"], [role="textbox"]'));

/**
 * Listens for steering.
 * @param {HTMLElement} target what must have the focus; give it a tabindex
 * @param {object} options
 * @param {(way: { x: number, y: number, run: boolean }) => void} options.onchange called when the direction changes, and
 *   with 0, 0 when the person lets go, leaves, or switches away. x is right, y is down; together never longer than 1
 * @param {'xy' | 'x'} [options.axes] 'x' leaves up, down, W and S to the page
 * @param {Record<string, () => void>} [options.actions] other keys by `code`, such as { Space: jump }: once per press
 * @param {HTMLElement} [options.stick] an empty element to turn into a stick (steer.css)
 * @returns {{ readonly way: { x: number, y: number, run: boolean }, release(): void, destroy(): void }}
 */
export function steer(target, { onchange, axes = 'xy', actions = {}, stick = null }) {
  const off = new AbortController();
  const on = (el, type, fn, more) => el.addEventListener(type, fn, { signal: off.signal, ...more });
  const held = new Set();
  const mine = (code) => Object.hasOwn(WAYS, code) && (axes !== 'x' || WAYS[code][0] !== 0);
  let shift = false;
  let push = null; // what the stick says, while a thumb is on it
  let way = { x: 0, y: 0, run: false };

  function update() {
    const next = push ?? { ...direction(held, axes), run: shift };
    if (!next.x && !next.y) next.run = false;
    if (next.x === way.x && next.y === way.y && next.run === way.run) return;
    way = next;
    onchange(way);
  }
  function release() {
    held.clear();
    shift = false;
    push = null;
    knob(0, 0);
    update();
  }

  on(target, 'keydown', (e) => {
    // With Ctrl, Alt or Cmd a key is a shortcut, and a Mac never says that a key held with Cmd came up.
    if (e.ctrlKey || e.altKey || e.metaKey) { release(); return; }
    if (e.isComposing || (e.target !== target && typing(e.target))) return;
    shift = e.shiftKey;
    if (mine(e.code)) {
      e.preventDefault();
      held.add(e.code);
    } else if (Object.hasOwn(actions, e.code) && (e.target === target || !e.target.closest('button, a'))) {
      e.preventDefault();
      if (!e.repeat) actions[e.code]();
    }
    update();
  });
  // Anywhere on the page: a key that comes up after the focus moved must not stay held.
  on(document, 'keyup', (e) => { shift = e.shiftKey; held.delete(e.code); update(); });
  on(target, 'focusout', (e) => { if (!target.contains(e.relatedTarget) && !push) release(); });
  on(window, 'blur', release);
  on(document, 'visibilitychange', () => { if (document.hidden) release(); });

  function knob(x, y) {
    stick?.style.setProperty('--x', x.toFixed(3));
    stick?.style.setProperty('--y', y.toFixed(3));
  }
  if (stick) {
    stick.classList.add('stick');
    stick.setAttribute('aria-hidden', 'true'); // for thumbs only; the keys do the same
    let finger = null;
    const move = (e) => {
      const r = stick.getBoundingClientRect();
      push = thumb(e.clientX - r.left - r.width / 2, axes === 'x' ? 0 : e.clientY - r.top - r.height / 2, r.width / 2);
      knob(push.x, push.y);
      update();
    };
    const lift = (e) => { if (e.pointerId === finger) { finger = null; push = null; knob(0, 0); update(); } };
    on(stick, 'pointerdown', (e) => {
      if (e.button || finger !== null) return;
      e.preventDefault();
      finger = e.pointerId;
      stick.setPointerCapture(finger);
      move(e);
    });
    on(stick, 'pointermove', (e) => { if (e.pointerId === finger) move(e); });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) on(stick, type, lift);
    on(stick, 'contextmenu', (e) => e.preventDefault()); // a long press
  }

  return { get way() { return way; }, release, destroy() { release(); off.abort(); } };
}
