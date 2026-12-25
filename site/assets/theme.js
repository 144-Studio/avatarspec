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
  document.addEventListener('DOMContentLoaded', () => {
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
