// Does a text give a phone number other than the few that everybody knows? A model can make one up, and a made-up number for
// somebody in danger is worse than none. So this looks for the shape of a number, and what it can't tell apart counts as one.

const KNOWN = new Set(['911', '112', '999', '988']);

const WORDS = { zero: 0, oh: 0, nought: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  cero: 0, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, um: 1, dois: 2, três: 3, quatro: 4, sete: 7, oito: 8, nove: 9,
  zéro: 0, un: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, sept: 7, huit: 8, neuf: 9, due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8,
  null: 0, eins: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9 };
const TENS = { twenty: 2, thirty: 3, forty: 4, fifty: 5, sixty: 6, seventy: 7, eighty: 8, ninety: 9 };
const TEENS = { ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const any = (o) => Object.keys(o).join('|'), DIGIT = `(?:${any(WORDS)}|\\d)`;
const value = (w) => (/\d/.test(w) ? w : String(WORDS[w.toLowerCase()]));

/** Every digit of every script as 0 to 9, and numbers in words as digits. */
function digits(text) {
  return text.normalize('NFKC')
    .replace(/\p{Nd}/gu, (c) => { const at = c.codePointAt(0); let n = 0; while (n < 9 && /\p{Nd}/u.test(String.fromCodePoint(at - n - 1))) n++; return n; })
    .replace(/\b(?=[-SsOoIl]*\d)[-\dSsOoIl]{6,}\b/g, (w) => w.replace(/[Ss]/g, 5).replace(/[Oo]/g, 0).replace(/[Il]/g, 1)) // letters that look like digits
    .replace(new RegExp(`\\b(double|triple)[ -](${DIGIT})\\b`, 'gi'), (_, times, w) => value(w).repeat(times.toLowerCase() === 'double' ? 2 : 3))
    .replace(new RegExp(`\\b(${any(TENS)})(?:[ -](${any(WORDS)}))?\\b`, 'gi'), (_, ten, one) => `${TENS[ten.toLowerCase()]}${one ? value(one) : 0}`)
    .replace(new RegExp(`\\b(${any(TEENS)})\\b`, 'gi'), (w) => TEENS[w.toLowerCase()])
    .replace(new RegExp(`\\b(${any(WORDS)})[ -]hundred\\b`, 'gi'), (_, w) => `${value(w)}00`)
    .replace(new RegExp(`\\b(${any(WORDS)})\\b`, 'gi'), (w) => value(w))
    .replace(/(?<=\d[ -])o(?=[ -]\d)/gi, '0');
}

// Digits that are plainly something else: a day, some years, a clock, an amount.
const YEAR = '(?:1[5-9]|20)\\d\\d', OTHER = new RegExp([
  `\\b${YEAR}[-/.](?:0?[1-9]|1[0-2])[-/.](?:0?[1-9]|[12]\\d|3[01])\\b`, `\\b(?:0?[1-9]|[12]\\d|3[01])[-/.](?:0?[1-9]|[12]\\d|3[01])[-/.]${YEAR}\\b`, `\\b${YEAR} ?[-–—/] ?${YEAR}\\b`,
  '\\b24/7\\b', '\\b\\d{1,2}:\\d\\d(?::\\d\\d)?\\b', '\\b\\d{1,2}\\.\\d+\\b(?![-. ]\\d)', '\\b\\d{1,3}(?:,\\d{3})+\\b(?!,)', '\\b\\d{1,3} 000 000\\b',
  '\\b\\d+(?:[.,]\\d+)? ?(?:%|percent|days?|hours?|minutes?|seconds?|years?|times|people|[km]?hz|kilohertz|hertz|ms|fps|frames?|samples?|pixels?|px|bits?|bytes?|[kmg]b|dollars?|euros?)(?![\\p{L}\\p{N}])',
].join('|'), 'giu');

const JOIN = '(?: ?[-–—.\\/()·•_~|] ?| |\\) ?[-.] ?|, (?=\\d(?!\\d))|,(?=\\d(?!\\d)))', RUN = new RegExp(`\\d+(?:${JOIN}\\d+)*`, 'g');
const CALL = /\b(?:call(?:ing)?|dial(?:l?ing)?|phon(?:e|ing)|ring(?:ing)?|buzz|short ?code|text(?:ing)?|sms|tel|telephone|hot ?lines?|help ?lines?|(?:crisis|night|day|safety|support|teen|kids|care|desk) (?:line|desk)|extension|area code|short number|reach|contact|whatsapp|llam\w*|marc[aeo]\w*|marque\w*|tel[ée]fono|t[ée]l[ée]phone|appel\w*|compose[zr]?|anruf\w*|ruf\w*|w[äa]hl\w*|telefon\w*|ligue|chiam\w*)\b|電話|拨打|致电/iu;
const LETTERS = /\b(?:1[-. ]\(?8\d\d\)?|0800|1800|1300)[-. ](?:[a-z]+-[a-z]|[A-Z]{3})|\b\d{3}-(?=[A-Z]*[A-Z]{3})[A-Z0-9-]+/;
const counting = (parts) => parts.length > 2 && [1, -1].some((step) => parts.every((p, i) => !i || Number(p) === Number(parts[i - 1]) + step));

/**
 * `strict` is for somebody who may be in danger. Then any digits but the known numbers are too many: two together, or three in
 * all, since a number can be given in more ways than can be listed.
 */
export function phone(text, strict = false) {
  const t = digits(text).replace(OTHER, ' ; ');
  if (LETTERS.test(t)) return true;
  if (strict) { const all = [...t.matchAll(RUN)].map((m) => m[0].match(/\d+/g).filter((p) => !KNOWN.has(p)).join('')).filter((d) => !KNOWN.has(d)); return all.some((d) => d.length > 1) || all.join('').length > 2; }
  let near = 0; // digits in a text that speaks of calling somebody: a number may be given in pieces
  for (const m of t.matchAll(RUN)) {
    const parts = m[0].match(/\d+/g).filter((p) => !KNOWN.has(p)), d = parts.join('');
    const before = t.slice(Math.max(0, m.index - 60), m.index).split(/[.!?] /).at(-1), after = t.slice(m.index + m[0].length).split(/[.!?]/)[0].slice(0, 30);
    if (!d || KNOWN.has(d) || (counting(parts) && !CALL.test(before))) continue;
    if (d.length >= 7) return true;
    if (d.length >= 3 && (CALL.test(before) || CALL.test(after))) return true;
    if (d.length === 2 && /\b(?:call|dial|ring|phone|llam[ae]|marque|appelez|composez|w[äa]hlen?)(?: (?:the|on|at|number|sie|le|al|el)){0,2} $/iu.test(before)) return true;
    near += d.length;
  }
  return near >= 7 && (CALL.test(t) || /\b555\b/.test(t));
}
