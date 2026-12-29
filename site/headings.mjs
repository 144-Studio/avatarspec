// How headings get their addresses, and how "§3.2" in the text finds its heading. Readers have saved these addresses,
// so changing a rule here breaks links. Nothing here is particular to this site or to one Markdown library.

/**
 * A function that names the headings of one page: give it each heading's plain text, in order. A heading whose words
 * changed keeps the address it had: `kept` gives the old one for the new.
 */
export function headingIds(kept = {}) {
  const used = new Set();
  return (text) => {
    let id = text.toLowerCase()
      .replace(/[^a-z0-9\s.-]/g, '')
      .trim()
      .replace(/[\s.]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '') || 'section';
    if (Object.hasOwn(kept, id)) id = kept[id];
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

/**
 * Close the sections under these level-two headings, each up to the next one: native <details>, with the heading as the
 * summary, so its address stays in sight. site/assets/folds.js opens the section a link leads to.
 */
export function foldSections(html, ids) {
  const left = new Set(ids);
  const out = html.split(/(?=<h2 id=")/).map((section) => {
    const [, heading, id, words, inner] = /^(<h2 id="([^"]+)">)([\s\S]*?)<\/h2>([\s\S]*)$/.exec(section) ?? [];
    if (!left.delete(id)) return section;
    return `<details class="fold"><summary>${heading}${words.replace(/<a class="anchor"[^>]*>#<\/a>$/, '')}</h2></summary>${inner}</details>\n`;
  }).join('');
  if (left.size) throw new Error(`no section to close: ${[...left].join(', ')}`);
  return out;
}

// What comes before a section of another document: its file name, then perhaps more sections of it ("SPEC.md §6, §7.1–").
const ELSEWHERE = /\.md\s+(?:§\d+(?:\.\d+)*(?:\s*[,–-]\s*|,?\s+(?:and|or|to)\s+))*$/;

/** Split text at each "§3.2" that names a heading in `numbered`: strings, and `{ text, id }` for a link. A section of
 *  another document stays text. `before` is what the reader sees just before `text`, such as a file name in a link. */
export function splitSections(text, numbered, before = '') {
  const parts = [];
  let end = 0;
  for (const m of text.matchAll(/§(\d+(?:\.\d+)*)/g)) {
    if (!numbered.has(m[1]) || ELSEWHERE.test(before + text.slice(0, m.index))) continue;
    if (m.index > end) parts.push(text.slice(end, m.index));
    parts.push({ text: m[0], id: numbered.get(m[1]) });
    end = m.index + m[0].length;
  }
  if (end < text.length) parts.push(text.slice(end));
  return parts;
}

/** Link bare "§3.2" references in HTML to the heading with that number, outside code, links and headings. */
export function linkSections(html, numbered) {
  let skip = 0, before = ''; // the words so far in this paragraph, cell or list item
  return html.split(/(<[^>]+>)/).map((part) => {
    if (part.startsWith('<')) {
      if (/^<(a|code|pre|h[1-6])[\s>]/.test(part)) skip++;
      else if (/^<\/(a|code|pre|h[1-6])>/.test(part)) skip = Math.max(0, skip - 1);
      if (!/^<\/?(a|b|code|em|i|strong)[\s>]/.test(part)) before = '';
      return part;
    }
    const said = before;
    before += part;
    if (skip) return part;
    return splitSections(part, numbered, said).map((x) => (typeof x === 'string' ? x : `<a href="#${x.id}">${x.text}</a>`)).join('');
  }).join('');
}

/** Tables that stack on a phone (STACKED_TABLES in config.mjs): each cell carries its column's name, and the parts say what
 *  they are, because a table that is not laid out as one loses its roles. */
export function stackTables(html) {
  return html.replace(/<div class="table-wrap"([^>]*)><table>([\s\S]*?)<\/table>/g, (_, attrs, inside) => {
    const names = [...inside.matchAll(/<th(?: [^>]*)?>([\s\S]*?)<\/th>/g)].map((m) => m[1].replace(/<[^>]+>/g, '').replace(/"/g, '&quot;'));
    let column = 0;
    const cells = inside.replace(/<(thead|tbody|tr|th|td)(?=[ >])/g, (tag, name) => {
      if (name === 'tr') column = 0;
      if (name === 'td') return `<td role="cell" data-column="${names[column++] ?? ''}"`;
      return `${tag} role="${{ thead: 'rowgroup', tbody: 'rowgroup', tr: 'row', th: 'columnheader' }[name]}"`;
    });
    return `<div class="table-wrap is-stacked"${attrs}><table role="table">${cells}</table>`;
  });
}
