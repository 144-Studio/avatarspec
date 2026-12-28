// Starts the wall. It imports nothing itself, so if one of the wall's scripts does not load, the page can still say so.

import('./wall.js').catch(() => new Promise((r) => { setTimeout(r, 500); }).then(() => import('./wall.js'))).catch((e) => {
  console.warn('the wall did not start:', e);
  const act = document.querySelector('#act');
  document.querySelector('#act-note').textContent = 'Part of this page did not load.';
  act.firstElementChild.textContent = 'Try again';
  act.addEventListener('click', () => location.reload()); // a browser may remember that a script failed until the page is loaded again
});
