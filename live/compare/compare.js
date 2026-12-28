// The same page, once for each service, in one frame. Both are ours and on one address, so this may read its numbers.
const $ = (id) => document.getElementById(id), frame = $('page');
const services = await (await fetch('services.json')).json();
const QUESTIONS = ['What are you?', 'How do your lips know what to do?', 'Say Peter, Bob and Mum met Pam at the pub.', 'Say something long, so I can cut in.', 'What is the weather like today?'];
const middle = (list) => list.toSorted((a, b) => a - b)[Math.floor(list.length / 2)];
const seen = services.map(() => ({ first: [], shut: [], timing: '–' }));
let now = -1;

const tabs = services.map((s, i) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = s.name; b.onclick = () => open(i); $('tabs').append(b); return b; });
for (const q of QUESTIONS) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = q;
  b.onclick = () => { const d = frame.contentDocument; d.getElementById('question').value = q; d.getElementById('ask').requestSubmit(); };
  $('questions').append(b);
}
const rows = services.map((s, i) => {
  const tr = document.createElement('tr'), cells = Array.from({ length: 7 }, () => tr.insertCell()), marks = document.createElement('select'), key = `marks ${s.name}`;
  marks.setAttribute('aria-label', `Your marks for ${s.name}`);
  for (const m of ['–', '1', '2', '3', '4', '5']) marks.add(new Option(m));
  marks.value = localStorage.getItem(key) ?? '–';
  marks.onchange = () => localStorage.setItem(key, marks.value);
  cells[0].textContent = s.name;
  cells[6].append(marks);
  $('rows').append(tr);
  return cells;
});

function open(i) {
  if (i === now) return;
  now = i;
  frame.src = `/${services[i].path}/`;
  tabs.forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
}

let before = {};
setInterval(async () => {
  const live = frame.contentWindow?.location.pathname === `/${services[now].path}/` ? frame.contentWindow.live : null; // just after a switch the old page is still there
  if (live) {
    const { firstMs, firstN, shutMs, shutN } = live.last, s = seen[now];
    if (before.page !== live) before = { page: live };
    if (firstN && firstN !== before.first) { before.first = firstN; s.first.push(firstMs); }
    if (shutN && shutN !== before.shut) { before.shut = shutN; s.shut.push(shutMs); }
    const timing = frame.contentDocument.getElementById('f-timing').textContent;
    if (timing !== '–') s.timing = timing; // a fresh page doesn't know yet
  }
  const spent = await (await fetch('costs.json', { cache: 'no-store' })).json();
  rows.forEach((c, i) => {
    const s = seen[i], cost = spent[services[i].name];
    c[1].textContent = s.first.length ? `${(middle(s.first) / 1000).toFixed(2)} s (${s.first.length})` : '–';
    c[2].textContent = s.shut.length ? `${Math.round(middle(s.shut))} ms (${s.shut.length})` : '–';
    c[3].textContent = s.timing;
    c[4].textContent = cost?.answers ?? 0;
    c[5].textContent = `$${((cost?.cost ?? 0) / 1e6).toFixed(4)}`;
  });
}, 500);
open(0);
window.compare = { seen, open };
