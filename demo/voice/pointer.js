// Where the person is pointing: the mouse, or on a touch screen the last tap. Faces look at it, and a few seconds after it
// stops they go back to looking around on their own.

const WAIT = 4000;
let at = null, since = 0;
const note = (e) => { at = [e.clientX, e.clientY]; since = performance.now(); };
addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') note(e); }, { passive: true });
addEventListener('pointerdown', note, { passive: true });
document.documentElement.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') at = null; });

/** [x, y] in the window, or null when nobody is pointing at anything. */
export const pointing = (now) => (at && now - since < WAIT ? at : null);
/** The middle of an element in the window. */
export const middle = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r.width]; };
