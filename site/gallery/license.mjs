// The short license sentence at the top of a package page. It has to be true for every step of the package's history,
// not only the last. Returns the sentence, or throws when the history and the package's own license don't agree: then a
// person decides, not this file.

/**
 * @param {{ steps: { by: { name: string }[], license?: string | null }[] }} origin the package's recorded history
 * @param {string} own the license the package gives its own art
 * @param {Record<string, { label: string, credit?: boolean }>} known the licenses somebody has read and written a sentence for
 * @param {{ free: string, credit: string, unknown: string }} sentences
 */
export function rights(origin, own, known, sentences) {
  const { steps } = origin;
  const last = steps.at(-1).license;
  const has = (id) => Object.hasOwn(known, id);
  const stop = (why) => { throw new Error(`license: ${why}. A person has to look at this one.`); };
  if (!has(own)) stop(`no sentence for ${own}`);
  if (last && last !== own) stop(`the package says ${own}, its last step says ${last}`);
  for (const s of steps) if (s.license && !has(s.license)) stop(`no sentence for ${s.license}, used by ${s.by[0].name}`);
  const credit = [...new Set(steps.filter((s) => s.license && known[s.license].credit).flatMap((s) => s.by.map((w) => w.name)))];
  if (credit.length && !known[own].credit) stop(`${credit[0]} asks for credit, but the package's own ${own} doesn't`);
  if (steps.some((s) => !s.license)) return sentences.unknown; // null (not known) or left out: nobody can promise anything
  if (!credit.length) return sentences.free;
  const names = new Intl.ListFormat('en-US', { type: 'conjunction' }).format(credit).replace(/, and /, ' and ');
  return sentences.credit.replace('{names}', () => names);
}
