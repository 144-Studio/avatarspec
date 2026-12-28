// Theme: follows the system unless the reader picks light or dark. Loaded as a classic script in <head>
// so a stored choice applies before the first paint (no inline script: the CSP forbids it).
(() => {
  const KEY = 'avatarspec-theme';
  const ORDER = ['system', 'light', 'dark'];
  const root = document.documentElement;
  const read = () => { try { return localStorage.getItem(KEY) || 'system'; } catch { return 'system'; } };
  const apply = (mode) => {
    if (mode === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', mode);
  };
  apply(read());
  // On a phone the row of tabs scrolls sideways. It opens on the current one: only the row moves, never the page.
  // (site/styles/more.css asks for the same, but not every browser knows how.)
  const showTab = () => {
    const row = document.querySelector('.tabs');
    const tab = row?.querySelector('[aria-current="page"]');
    if (!tab) return;
    const over = tab.getBoundingClientRect().right + 96 - row.getBoundingClientRect().right; // 96: some of the next one shows too
    if (over > 0) row.scrollLeft += over;
  };
  window.addEventListener('load', showTab); // again, once the fonts have settled its width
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
    const btn = document.querySelector('.theme');
    if (!btn) return;
    const label = btn.querySelector('.theme-label');
    const show = (mode) => { btn.setAttribute('aria-label', `Theme: ${mode}. Change theme`); label.textContent = mode; };
    show(read());
    btn.hidden = false;
    btn.addEventListener('click', () => {
      const next = ORDER[(ORDER.indexOf(read()) + 1) % ORDER.length];
      try { localStorage.setItem(KEY, next); } catch { /* private mode: this page only */ }
      apply(next);
      show(next);
    });
  });
})();
