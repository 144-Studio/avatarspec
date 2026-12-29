// "Use it": the tabs, the code filled in with what is on the stage, and Copy.
import { $, data } from './page.js';
import { html, js } from './quote.js';

const root = document.querySelector('.use');
const now = { name: data.seed, mode: 'idle' };
const known = (name) => !data.samples || data.samples.includes(name); // the tag draws only the package's sample names today

function fill() {
  const mood = data.moods.includes(now.mode) ? now.mode : null;
  const state = mood ? 'idle' : now.mode;
  const to = {
    'html-name': html(now.name), 'html-mode': `state="${state}"${mood ? ` mood="${mood}"` : ''}`,
    'js-mode': `state: ${js(state)}${mood ? `, mood: ${js(mood)}` : ''}`, 'js-name': js(now.name), 'js-key': `[${js(now.mode)}]`,
  };
  for (const e of root.querySelectorAll('[data-fill]')) e.textContent = to[e.dataset.fill];
  const only = $('only');
  if (!only) return;
  only.hidden = known(now.name);
  $('only-name').textContent = now.name;
}
document.addEventListener('stage', (e) => { Object.assign(now, e.detail); fill(); });

const tabs = [...root.querySelectorAll('[role="tab"]')];
function open(tab) {
  for (const t of tabs) {
    const on = t === tab;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    $(t.getAttribute('aria-controls')).hidden = !on;
  }
}
for (const [i, t] of tabs.entries()) {
  t.addEventListener('click', () => open(t));
  t.addEventListener('keydown', (e) => {
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1 + tabs.length, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    open(tabs[to % tabs.length]);
    tabs[to % tabs.length].focus();
  });
}
open(tabs[0]);

for (const b of root.querySelectorAll('[data-copy]')) b.addEventListener('click', async () => {
  const ok = await navigator.clipboard.writeText($(b.dataset.copy).textContent).then(() => true, () => false);
  b.textContent = ok ? data.say.copied : data.say.select;
  setTimeout(() => { b.textContent = data.say.copy; }, 1600);
});
