// Parts of a page that close. A link to an address inside a closed <details> opens it, in every browser.
const show = () => {
  let id;
  try { id = decodeURIComponent(location.hash.slice(1)); } catch { return; } // not text: no element has it
  const target = id && document.getElementById(id);
  if (!target) return;
  let opened = false;
  for (let part = target.closest('details'); part; part = part.parentElement.closest('details')) {
    if (!part.open) opened = part.open = true;
  }
  if (opened) target.scrollIntoView();
};
addEventListener('hashchange', show);
// Following the link you are already at changes no address, so nothing else would open the part again.
addEventListener('click', (e) => {
  const link = e.target.closest?.('a[href]');
  if (link?.hash && link.href === location.href) show();
});
show();

// The footer's groups: closed on a phone, always open on anything wider, where their names are only headings.
const phone = matchMedia('(max-width: 719.98px)');
const footer = () => {
  for (const group of document.querySelectorAll('.foot-col')) {
    group.open = !phone.matches;
    group.firstElementChild.tabIndex = phone.matches ? 0 : -1;
    group.dataset.ready = '';
  }
};
phone.addEventListener('change', footer);
footer();
