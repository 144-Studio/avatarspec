// Captions: who is talking and what they say, each word lit as it is spoken, and cut where the speaker was cut off.
// What happens without words is said too, for people who cannot see it; that part is read out, not shown over speech.

const LONG = 34; // characters in one phrase
const STARTS = /^(and|but|if|it|that|because|when|who|which|so|or|i|i'm|i've|we|you)$/i;
// Whose words they are, at a glance: each name in its owner's colour.
const INK = { nova: '#8fb4ff', moss: '#ffd35c', scout: '#b9ea6a', juniper: '#ff9d86', echo: '#c9b8ff', quill: '#f2e3c4' };
const names = (show) => Object.fromEntries(Object.entries(show.header.cast || {}).map(([id, c]) => [id, c.name]));

/** `cuts` gives the shots in use, so that no words stay up over a picture of somebody else; `ink` recolours names. */
export function createCaptions(box, scene, show, { cuts = () => [], ink = INK } = {}) {
  const who = names(show);
  const all = [...show.voice.utterances.values()];
  let line = '';
  let lit = null;
  let note = '';
  let shown = true;
  let words = [];
  const dash = document.createElement('span');
  dash.className = 'said';

  /** The line to show at t: whoever talks, or for a moment whoever just did, but never past the next cut. */
  const until = (u) => Math.min(u.end.at + 600, (cuts().find((c) => c.at * 1000 > u.end.at - 150)?.at ?? Infinity) * 1000);
  const current = (ms) => all.filter((u) => u.start <= ms && (!u.end || ms < Math.max(until(u), u.end.at))).pop() || null;

  // One short phrase at a time, broken where the speaker breaks: after a stop, at a pause, or before a word that starts
  // a new thought. Of a line that was cut off, only what was said is ever shown.
  function pages(u) {
    const said = u.end?.reason === 'interrupted' ? u.words.filter((w) => w.t < u.end.heard) : u.words;
    const size = (list) => list.reduce((n, w) => n + w.word.length + 1, 0);
    const split = (list) => {
      if (size(list) <= LONG) return [list];
      let best = null;
      for (let i = 2; i < list.length - 1; i += 1) { const off = Math.abs(size(list.slice(0, i)) / size(list) - 0.5) + (STARTS.test(list[i].word) ? 0 : 0.3); if (!best || off < best.off) best = { off, i }; }
      return best ? [...split(list.slice(0, best.i)), ...split(list.slice(best.i))] : [list];
    };
    const parts = [];
    for (const [i, w] of said.entries()) { if (!i || /[.!?,]$/.test(said[i - 1].word)) parts.push([]); parts.at(-1).push(w); }
    const list = [];
    for (const p of parts.flatMap(split)) {
      const last = list.at(-1);
      const near = last && p[0].t - last.at(-1).t < 620;
      if (near && size(last) + size(p) <= LONG && /[.!?,]$/.test(last.at(-1).word)) last.push(...p); else list.push([...p]);
    }
    return list.length ? list : [[]];
  }
  const cache = new Map();

  return {
    get shown() { return shown; },
    set shown(on) { shown = on; box.hidden = !on; },
    at(time) {
      const ms = time * 1000;
      const said = show.events.filter((e) => e.type === 'scene.note' && e.at <= ms).pop()?.data.text || '';
      if (said !== note) { note = said; scene.textContent = said; }
      const u = current(ms);
      if (!u) { if (line) { line = ''; box.replaceChildren(); } return; }
      if (!cache.has(u.id)) cache.set(u.id, pages(u));
      const { words: heard, now, cut } = show.voice.caption(u.agent, ms);
      const at = now < 0 ? (ms < u.start + 300 ? 0 : heard.length - 1) : now;
      const list = cache.get(u.id);
      let first = 0;
      let page = 0;
      while (page < list.length - 1 && at >= first + list[page].length) { first += list[page].length; page += 1; }
      const key = `${u.id} ${page} ${cut}`;
      if (key !== line) {
        line = key;
        lit = null;
        const name = document.createElement('b');
        name.textContent = who[u.agent] || u.agent;
        name.style.color = ink[u.agent] || '';
        words = list[page].filter((_, i) => !cut || first + i < heard.length).map((w) => Object.assign(document.createElement('span'), { textContent: w.word }));
        box.replaceChildren(name, ' ', ...words.flatMap((w, i) => (i ? [' ', w] : [w])), dash);
        dash.textContent = '';
        box.dataset.agent = u.agent;
      }
      // The dash comes with the last word they got out, which is when the other one cuts in.
      if (u.end?.reason === 'interrupted' && page === list.length - 1 && at === first + list[page].length - 1) dash.textContent = '\u2014';
      const upto = now < 0 && ms < u.start + 300 ? -1 : at; // before the first word none is lit, after the last all are
      if (upto !== lit) { lit = upto; words.forEach((w, n) => w.classList.toggle('said', first + n <= upto)); }
    },
  };
}
