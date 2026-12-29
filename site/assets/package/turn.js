// Turns a 3D body: drag, or the arrow keys and Home. It stays where you leave it.
/** turnTo(angle) gets radians, 0 facing you; sweep is how many half turns a drag across the whole stage makes. */
export function turning(canvas, sweep, turnTo) {
  let angle = 0;
  let from = null;
  const set = (a) => {
    angle = Math.atan2(Math.sin(a), Math.cos(a));
    canvas.setAttribute('aria-valuenow', String(Math.round((angle * 180) / Math.PI)));
    turnTo(angle);
  };
  canvas.addEventListener('pointerdown', (e) => { from = [e.clientX, angle]; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => { if (from) set(from[1] + ((e.clientX - from[0]) / canvas.clientWidth) * Math.PI * sweep); });
  for (const end of ['pointerup', 'pointercancel']) canvas.addEventListener(end, () => { from = null; });
  canvas.addEventListener('keydown', (e) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!by && e.key !== 'Home') return;
    e.preventDefault();
    set(by ? angle + (by * Math.PI) / 12 : 0);
  });
}
