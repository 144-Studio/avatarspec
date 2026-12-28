/** Longer than this, a search result shows only the part around the first match: about four lines on a phone. */
export const LONGEST = 200;
const BEFORE = 60;

/** Where the words of a search first appear, split as the results list splits them to underline them. */
function firstMatch(text: string, query: string): number {
  const words = query.trim().split(/\s+/).filter(Boolean).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return words.length ? text.search(new RegExp(words.join('|'), 'i')) : -1;
}

/** A long text cut to the part around its first match, at spaces where it can, with "…" where something is left out. */
export function excerpt(text: string, query: string): string {
  if (text.length <= LONGEST) return text;
  const match = Math.max(0, firstMatch(text, query));
  let from = Math.max(0, Math.min(match - BEFORE, text.length - LONGEST));
  let to = Math.min(text.length, from + LONGEST);
  if (from > 0) {
    const space = text.indexOf(' ', from);
    from = space >= 0 && space < match ? space + 1 : from;
  }
  if (to < text.length) {
    const space = text.lastIndexOf(' ', to);
    to = space > match + BEFORE ? space : to;
  }
  // Never half of a character that takes two places, such as an emoji.
  if (/[\uDC00-\uDFFF]/.test(text[from] ?? '') && from > 0) from--;
  if (/[\uDC00-\uDFFF]/.test(text[to] ?? '')) to++;
  return `${from > 0 ? '…' : ''}${text.slice(from, to).trim()}${to < text.length ? '…' : ''}`;
}
