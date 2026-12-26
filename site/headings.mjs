// How headings get their addresses, and how "§3.2" in the text finds its heading. Readers have saved these addresses,
// so changing a rule here breaks links. Nothing here is particular to this site or to one Markdown library.

/** A function that names the headings of one page: give it each heading's plain text, in order. */
export function headingIds() {
  const used = new Set();
  return (text) => {
    let id = text.toLowerCase()
      .replace(/[^a-z0-9\s.-]/g, '')
      .trim()
      .replace(/[\s.]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '') || 'section';
    while (used.has(id)) id += '-1';
    used.add(id);
    return id;
  };
}

/** The number a heading starts with ("3.2 Precedence" is "3.2", "Appendix A. Terms" is "A"), or null. */
export const sectionNumber = (text) => /^(?:Appendix\s+)?([A-Z]|\d+(?:\.\d+)*)\.?\s/.exec(text)?.[1] ?? null;

const ENTITIES = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&amp;': '&' };
/** The text of an HTML fragment. */
export const plainText = (html) => html.replace(/<[^>]+>/g, '').replace(/&(?:lt|gt|quot|#39|amp);/g, (m) => ENTITIES[m]);

/** Split text at each "§3.2" that names a heading in `numbered`: strings, and `{ text, id }` for a link. */
export function splitSections(text, numbered) {
  const parts = [];
  let end = 0;
  for (const m of text.matchAll(/§(\d+(?:\.\d+)*)/g)) {
    if (!numbered.has(m[1])) continue;
    if (m.index > end) parts.push(text.slice(end, m.index));
    parts.push({ text: m[0], id: numbered.get(m[1]) });
    end = m.index + m[0].length;
  }
  if (end < text.length) parts.push(text.slice(end));
  return parts;
}

/** Link bare "§3.2" references in HTML to the heading with that number, outside code, links and headings. */
export function linkSections(html, numbered) {
  let skip = 0;
  return html.split(/(<[^>]+>)/).map((part) => {
    if (part.startsWith('<')) {
      if (/^<(a|code|pre|h[1-6])[\s>]/.test(part)) skip++;
      else if (/^<\/(a|code|pre|h[1-6])>/.test(part)) skip = Math.max(0, skip - 1);
      return part;
    }
    if (skip) return part;
    return splitSections(part, numbered).map((x) => (typeof x === 'string' ? x : `<a href="#${x.id}">${x.text}</a>`)).join('');
  }).join('');
}
