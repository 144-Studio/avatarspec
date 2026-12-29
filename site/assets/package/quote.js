// Puts a name into code people copy, so that it stays a name whatever is in it. The build uses it too (site/gallery/package.mjs).

/** For inside a double-quoted HTML attribute. */
export const html = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** A JavaScript string. "<" is written as a code, because the example may be pasted into a page's own script. */
export const js = (s) => `'${s.replace(/[\\']/g, '\\$&').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/</g, '\\x3C')}'`;
