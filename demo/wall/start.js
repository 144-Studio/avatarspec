// Starts the wall. It imports nothing itself, so if one of the wall's scripts does not load, the page can still say so.
// The page runs it just before it shows the button, so no press is ever too early: the button says "Loading", and the
// talk begins as soon as it can. The sound is opened during the press itself, or some browsers would keep it off.

(() => {
  const $ = (selector) => document.querySelector(selector);
  let pressed = false, sound = null;
  const early = (e) => {
    const act = e.target.closest('#act');
    if (!act) return;
    pressed = true;
    act.firstElementChild.textContent = 'Loading';
    act.setAttribute('aria-disabled', 'true');
    try {
      sound ??= new AudioContext({ latencyHint: 'interactive' });
      sound.resume().catch(() => {});
    } catch { /* the player opens its own, and says so if it cannot */ }
  };
  document.addEventListener('click', early);

  const parsed = new Promise((r) => { if (document.readyState !== 'loading') r(); else document.addEventListener('readystatechange', r, { once: true }); });
  const load = () => import('./wall.js');
  parsed.then(load).catch(() => new Promise((r) => { setTimeout(r, 500); }).then(load)).then(async ({ loaded, begin }) => {
    await loaded;
    document.removeEventListener('click', early); // from here on the wall answers the button
    if (pressed) await begin(sound);
  }).catch((e) => {
    console.warn('the wall did not start:', e);
    document.removeEventListener('click', early);
    sound?.close().catch(() => {});
    const act = $('#act');
    $('#act-note').textContent = 'Part of this page didn’t load.';
    act.firstElementChild.textContent = 'Try again';
    act.removeAttribute('aria-disabled');
    act.addEventListener('click', () => location.reload()); // a browser may remember that a script failed until the page is loaded again
  });
})();
