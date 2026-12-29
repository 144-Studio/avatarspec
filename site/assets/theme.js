// Theme: follows the device until the reader uses the switch, then remembers. A classic script in <head>, so a stored choice applies before the first paint.
(() => {
  const KEY = 'avatarspec-theme', root = document.documentElement, device = matchMedia('(prefers-color-scheme: dark)');
  const read = () => { try { const v = localStorage.getItem(KEY); return v === 'light' || v === 'dark' ? v : null; } catch { return null; } };
  let choice = read();
  const dark = () => (choice ? choice === 'dark' : device.matches);
  if (choice) root.setAttribute('data-theme', choice);
  const showTab = () => { // on a phone the row of tabs opens on the current one
    const row = document.querySelector('.tabs'), tab = row?.querySelector('[aria-current="page"]');
    if (!tab) return;
    const over = tab.getBoundingClientRect().right + 96 - row.getBoundingClientRect().right;
    if (over > 0) row.scrollLeft += over;
  };
  addEventListener('load', showTab); // again, once the fonts have settled its width
  // A browser leaves a tab that is partly in view where it is. Reached with a keyboard, it comes into view whole, with 16px beside it.
  const showFocus = ({ target: tab }) => requestAnimationFrame(() => {
    const row = tab.closest('.tabs');
    if (!row || !tab.matches(':focus-visible')) return;
    const t = tab.getBoundingClientRect(), r = row.getBoundingClientRect();
    if (t.left < r.left + 16) row.scrollLeft -= r.left + 16 - t.left;
    else if (t.right > r.right - 16) row.scrollLeft += t.right + 16 - r.right;
  });
  document.addEventListener('DOMContentLoaded', () => {
    showTab();
    document.querySelector('.tabs')?.addEventListener('focusin', showFocus);
    const b = document.querySelector('.theme');
    if (!b) return;
    const show = () => b.setAttribute('aria-checked', String(dark()));
    show(); b.hidden = false;
    b.addEventListener('click', () => { choice = dark() ? 'light' : 'dark'; try { localStorage.setItem(KEY, choice); } catch { /* private mode: this page only */ } root.setAttribute('data-theme', choice); show(); });
    device.addEventListener('change', show);
    addEventListener('storage', (e) => { if (e.key === KEY) { choice = read(); if (choice) root.setAttribute('data-theme', choice); else root.removeAttribute('data-theme'); show(); } }); // another tab
  });
})();
