// What a hand or a key does to a 3D body on its stage, besides walking it with the keys (steer.js): a drag turns it, a tap
// sends it somewhere, Q and E turn it a little, and so does the slider for keyboards and screen readers.
const STEP = Math.PI / 12;
const DRAG = 6; // px: less is a tap

/**
 * @param {HTMLCanvasElement} canvas
 * @param {object} roamer from roam.js
 * @param {{ sweep: number, slider: HTMLInputElement, used: () => void, sent: () => void }} options sweep is how many half turns
 *   a drag across the whole stage makes; used() runs when somebody turns it, and sent() before it sets off to a tap
 * @returns {() => void} call it once a frame: the slider follows the body
 */
export function turning(canvas, roamer, { sweep, slider, used, sent }) {
  let from = null;
  const turn = (angle, smooth) => { roamer.turn(angle, smooth); used(); };
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button || from) return;
    from = { id: e.pointerId, x: e.clientX, y: e.clientY, angle: roamer.facing, turns: false };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (from?.id !== e.pointerId) return;
    if (!from.turns && Math.hypot(e.clientX - from.x, e.clientY - from.y) < DRAG) return;
    if (!from.turns) Object.assign(from, { turns: true, x: e.clientX, angle: roamer.facing });
    turn(from.angle + ((e.clientX - from.x) / canvas.clientWidth) * Math.PI * sweep);
  });
  canvas.addEventListener('pointerup', (e) => {
    if (from?.id !== e.pointerId) return;
    const tap = !from.turns;
    from = null;
    if (!tap) return;
    const box = canvas.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * 2 - 1, y = 1 - ((e.clientY - box.top) / box.height) * 2;
    if (roamer.covers(x, y)) return; // on the body itself: a click there only gives the stage the keys
    sent();
    roamer.go(x, y);
  });
  // The browser took the touch to scroll the page: that was no tap.
  for (const type of ['pointercancel', 'lostpointercapture']) canvas.addEventListener(type, (e) => { if (from?.id === e.pointerId) from = null; });
  canvas.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
    const by = { KeyQ: -STEP, KeyE: STEP }[e.code];
    if (!by && e.code !== 'Home') return;
    e.preventDefault();
    turn(by ? roamer.heading + by : 0, true);
  });
  slider.addEventListener('input', () => turn((slider.valueAsNumber * Math.PI) / 180, true));
  slider.disabled = false;
  return () => {
    const off = roamer.heading - (slider.valueAsNumber * Math.PI) / 180;
    if (Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) > STEP / 2 + 0.01) slider.value = String(Math.round((roamer.heading * 180) / Math.PI));
  };
}
