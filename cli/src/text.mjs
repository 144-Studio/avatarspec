// Text for people and agents. Anything that comes from an avatar goes through clean() or quote() before it is printed.

/** One line of at most `max` characters, with control, invisible and direction-changing characters spelled out. */
export function clean(text, max = 240) {
  const chars = [...String(text)];
  const short = chars.length > max ? `${chars.slice(0, max).join('')}…` : chars.join('');
  return short.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, (c) => `\\u{${c.codePointAt(0).toString(16)}}`);
}

/**
 * A name or value from an avatar, short and in quotes, so it can't be taken for the checker's own words. A quote or a
 * backslash in it gets a backslash before it, so nothing inside can end the quotes.
 */
export function quote(value, max = 60) {
  const chars = [...(typeof value === 'string' ? value : JSON.stringify(value) ?? String(value))];
  let safe = '', used = 0;
  for (const c of chars.slice(0, max)) {
    if (safe.length >= max * 2) break; // many characters that have to be spelled out
    safe += c === '"' || c === '\\' ? `\\${c}` : clean(c);
    used += 1;
  }
  return `"${safe}${used < chars.length ? '…' : ''}"`;
}

/** Up to `max` items as a list in words, then how many more there are. */
export function listed(items, max = 4) {
  const shown = items.slice(0, max);
  return items.length > max ? `${shown.join(', ')} and ${items.length - max} more` : shown.join(', ');
}

/** Names as words: "a", "a and b", "a, b and c". */
export const inWords = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names.join(''));

const plain = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** How many letters to add, remove or change to turn one word into another. */
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** The option a mistyped word most likely meant, or null. */
export function closest(word, options) {
  if (typeof word !== 'string' || word.length > 60) return null;
  const same = options.find((o) => plain(o) === plain(word));
  if (same) return same;
  const best = options.map((o) => [distance(plain(word), plain(o)), o]).sort((a, b) => a[0] - b[0])[0];
  return best && best[0] <= Math.min(2, Math.floor(plain(best[1]).length / 3)) ? best[1] : null;
}
