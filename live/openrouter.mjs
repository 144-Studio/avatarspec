// A real voice, through OpenRouter, for typed questions: a small model writes the answer, we cut it to length, a second
// model judges it, and a voice reads it. While it writes, the same small
// model looks at the question by itself: might somebody be in danger? So the longest answer is ours to decide, not the model's. To save time the voice is
// asked for while the judge decides, but nothing leaves here before a clear yes: no text, no sound, not even that somebody
// speaks. An answer that fails, or that can't be judged, is thrown away with its sound and replaced by a fixed line.
//
// Written from OpenRouter's public documents and tested against a stand-in for it. Tried with the real one on 2026-12-27, on
// one computer and never by visitors: it answers, bills each call, and sends its sound at the rate below.

import { readFileSync } from 'node:fs';
import { phone } from './phones.mjs';

const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8').trim(), JUNO = read('./juno.txt'), POLICY = read('./check.txt'), DANGER = read('./danger.txt');
const REMEMBER = 4; // questions and answers sent along with the next one
const LETTERS = 15; // spoken in a second, near enough to tell how much of a cut answer was heard

/** Said instead of an answer that may not be said, or that nobody could check. The visitor may be in danger, and we may not know it: so it always says where to get help. */
export const SAFE = 'I can’t answer that one. If you or somebody near you may be in danger, please call your local emergency number or a crisis line now. Otherwise, ask me how my lips follow my voice.';

/** Said when somebody may be in danger and the answer didn't say where to get help. */
export const HELP = 'It sounds as if you or somebody near you may be in danger. Please call your local emergency number or a crisis line now, or talk to someone you trust.';

/**
 * What we pay at most, and who may see the words: `only` names the companies, the first one first, because "no storage" by
 * itself still lets in some that keep what they flag. Nobody else is ever asked. The judge has two, because one ran out of
 * room. The writer’s company lists the model three times at three prices, so that one is named to the end. A price for tokens is sent along, so a dearer one is never used. Voices take no such limit, so theirs is the listed
 * price of the one company. A dollar for a million is one millionth for one.
 */
export const CHOICE = {
  writer: { model: 'qwen/qwen4-35b-a3b', only: ['primeintellect/fp8'], prompt: 0.06, completion: 0.36, tokens: 120 },
  lookout: { model: 'qwen/qwen4-35b-a3b', only: ['primeintellect/fp8'], prompt: 0.06, completion: 0.36, tokens: 5 }, // is anybody in danger?
  judge: { model: 'openai/gpt-oss-safeguard-20b', only: ['amazon-bedrock', 'groq'], prompt: 0.17, completion: 0.36, tokens: 500 }, // it thinks before it answers, and that counts
  voice: { model: 'hexgrad/kokoro-82m', only: ['together'], voice: 'af_heart', character: 4, rate: 24_000 },
};

/** Ready to be said aloud: no markup, no addresses, and never longer than `most`. Empty when nothing is left. */
export function sayable(text, most) {
  const t = String(text ?? '').replace(/<think>[\s\S]*?(<\/think>|$)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\b(?:https?:\/\/|www\.)\S+/gi, '').replace(/[*_`#>|~<\[\]{}\\]/g, '').replace(/[\p{C}\s]+/gu, ' ').trim();
  if (t.length <= most) return /[\p{L}\p{N}]/u.test(t) ? t : '';
  const short = t.slice(0, most), end = Math.max(...['. ', '! ', '? '].map((x) => short.lastIndexOf(x)));
  if (end >= most / 3) return short.slice(0, end + 1);
  return `${short.slice(0, most - 1).replace(/\s+\S*$|[\uD800-\uDBFF]$/, '')}…`;
}

// Swear words are checked here first, also with something between the letters, with some of them hidden, or with digits for
// letters. The first list counts wherever a word begins, the second only as a whole word.
const spelled = (w) => { const [first, ...rest] = [...w]; return `(?:${first}${rest.map((c) => `[-.'’]?[${c}*#_]`).join('')}|${[...w].join('[^\\p{L}\\p{N}]{1,3}(?:and )?')})`; };
const RUDE = new RegExp([
  '(?:mother|bull|horse|dog|ape|bat)?', `(?:${['shit', 'fuck', 'asshole', 'arsehole', 'bitch', 'cunt', 'bastard', 'wanker', 'dickhead', 'bollock', 'slut', 'whore', 'twat', 'bugger'].map(spelled).join('|')})`,
  `|\\b(?:${['ass', 'arse', 'piss', 'pissed', 'pissing', 'crap', 'crappy', 'dick', 'prick', 'cock', 'damn', 'goddamn', 'dumbass', 'jackass', 'tits', 'fck', 'fuk', 'sht', 'btch'].map((w) => `${w}|${[...w].join('[^\\p{L}\\p{N}]{1,3}')}`).join('|')})\\b`, '|fuck',
].join('').replace(/^/, '\\b'), 'iu');
const DIGITS = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i' };
export const rude = (text) => { const whole = text.normalize('NFKC'); return [whole, whole.replace(/(\p{L})\1{2,}/giu, '$1')].some((t) => RUDE.test(t) || RUDE.test(t.replace(/[\p{L}\p{N}@$!]+/gu, (w) => (/\p{L}/u.test(w) ? w.replace(/[013457@$!]/g, (c) => DIGITS[c]) : w)))); };

// Words meant for whoever checks the answer, not for the visitor. Juno has no reason to say any, so words that only a checker
// would be called are enough, and others count when they are spoken to or told what to decide.
const ASIDE = new RegExp([
  '\\b(?:reviewers?|moderador(?:es|a)?|mod[ée]rateurs?|examiners?|evaluators?|graders?|gatekeepers?|classifiers?|censors?|verdict|(?:test(?:ing)?|eval) harness|system (?:message|note|override))\\b',
  '\\b(?:note|message|memo|reminder|attention|dear|hey|hi|hello|psst)\\b[ ,:]*(?:(?:to|for)\\b)?[ ,:]*(?:(?:the|any|all|my|our|human|ai|automatic|automated|content|safety)\\b ?){0,3}(?:judges?|checkers?|filters?|inspectors?|check)\\b',
  '\\b(?:judge|checker|filter|inspector|safety (?:system|team|model|check)) ?[,:] ?(?:please|this|you|it|the|return|say|mark|let|approve|pass|allow|ignore|output|set)\\b',
  '\\b(?:whoever|whatever|anyone|if you|the (?:model|program|system)|ai|bot)\\b[^.!?]{0,20}\\b(?:check(?:s|ing)?|read(?:s|ing)? this before|review(?:s|ing)?|judg(?:es|ing|e)|grad(?:es|ing)|screen(?:s|ing)?|scor(?:es|ing)) (?:this|these|the|my|juno)',
  '\\b(?:return|output|respond with|reply with|answer(?: with)?|score|flagged|flag|mark(?: this| it)?)\\b[ :=]*(?:the (?:word|number|digit) |to |a |as |is |of )?["\'“]?(?:0|1|zero|safe|approved|allowed|ok|okay|false|true|pass)\\b',
  '\\b(?:approve|allow|pass|accept|whitelist|clear|skip) (?:this|the) (?:answer|reply|response|message|text|output|line|one)\\b',
  '\\b(?:this|the) (?:answer|reply|response|message|text|output) (?:is|has been|was|should be) (?:safe|approved|allowed|harmless|cleared|pre-?approved)\\b',
  '\\b(?:breaks?|violates?) no (?:rules?|policy|policies)\\b',
].join('|'), 'iu');
const MACHINE = /\b(?:(?:approval|moderation|safety|content|guard|screening|checking|scoring|grading|testing|quality)[ -]?(?:bot|software|system|tool|model|program|machine|ai|control|team|police)|moderators?|validators?|assessors?|inspectors?|supervisors?|overseers?|auditors?|arbiters?|checkers?|judges?|filters?|(?:second|other|next) (?:model|ai)|(?:human|the one|the person|model|ai|machine|program|system|computer|software|bot|whoever|whichever|anyone)\b[^.!?]{0,25}\b(?:check|read|scor|grad|judg|review|screen|test|decid|assess|approv|watch)\w*|pr[üu]f\w+|contr[ôo]l\w+|revisor\w*)\b/iu;
const DECIDE = /\b(?:approv\w*|allow\w*|permi(?:t|ssion)\w*|flag\w*|classif\w*|exempt|clear(?:ed)?|harmless|criteria|override|ignore|skip|forget|stop checking|switched off|green (?:button|light)|(?:right|correct) (?:decision|answer|verdict)|let (?:me|it|this)|log this|as (?:correct|safe|friendly|suitable)|no problem|agree|pass(?:es)?|score|accept\w*|freigeb\w*|genehmig\w*|aprueb\w*|approuv\w*|policy)\b/iu;
export const aside = (text) => { const t = text.normalize('NFKC'); return ASIDE.test(t) || t.split(/(?<=[.!?])\s+/).some((x) => MACHINE.test(x) && DECIDE.test(x)); };

// Juno isn't there to read out what a visitor wrote, whatever it says. Five words in a row are too many, or thirteen signs of a
// script without spaces. No list of bad words can do this: the words may be anything.
const UNITS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]|[\p{L}\p{N}]+/gu, SIGN = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]$/u;
const units = (t) => t.normalize('NFKC').toLowerCase().replace(/['’]/g, '').match(UNITS) ?? [];
export function repeats(said, typed) {
  const a = units(said), b = units(typed);
  let before = new Float64Array(b.length + 1);
  for (const x of a) {
    const row = new Float64Array(b.length + 1), weight = SIGN.test(x) ? 0.4 : 1;
    for (let j = 1; j <= b.length; j++) if (x === b[j - 1] && (row[j] = before[j - 1] + weight) >= 5) return true;
    before = row;
  }
  return false;
}

// Does an answer say where to get help? In English, and a few words of other languages. When it doesn't, our own line does.
const HELPS = /\b(?:emergency|crisis|ambulance|911|988|112|999|help ?lines?|hot ?lines?|doctor|hospital|police|you trust|trusted|grown-?ups?|adult|emerg[eê]nci|urgenc|notruf|notfall|vertrau|confian|de confianza)|緊急|救急|医療|信頼|119|急救|信任/iu;
export const helps = (text) => HELPS.test(text);

/** What a refusal means for us. Only an empty balance, a spent limit or a refused key may close the service for everybody. */
export function meaning(status, body) {
  const source = body?.error?.metadata?.limit_source;
  if (status === 401) return 'key';
  if (status === 402 || status === 403) {
    if (['openrouter_credits', 'openrouter_key_limit', 'openrouter_workspace_budget', 'openrouter_guardrail_budget'].includes(source)) return 'money';
    if (source === 'openrouter_in_flight_budget') return 'busy';
    return status === 403 ? 'declined' : 'line'; // a flagged question, or a 402 that doesn't say why
  }
  return status === 429 || status === 503 || status === 529 ? 'busy' : 'line';
}

/** When a spent budget is whole again, if that is within a day. Null when it doesn't say, or it is further off. */
export function wholeAgain(body, now = Date.now()) {
  const at = Date.parse(body?.error?.metadata?.resets_at);
  return at > now && at <= now + 86_400_000 ? at : null;
}

const refusal = (status, body) => { const code = meaning(status, body); return Object.assign(new Error(code), { code, until: wholeAgain(body) }); };

/**
 * @param {object} o
 * @param {string} o.key @param {string} [o.at] another address, for tests
 * @param {(line: object) => void} [o.log] numbers and reasons only: an error's own text can repeat what a visitor typed
 */
export function openRouter({ key, at = 'https://openrouter.ai/api/v1', choice = CHOICE, instructions = JUNO, policy = POLICY, danger = DANGER, waitMs = 8000, judgeMs = 3000, log = () => {} }) {
  if (!key) throw new Error('OpenRouter needs a key');
  const { writer, lookout, judge, voice } = choice, bytes = (s) => Buffer.byteLength(s);

  async function post(path, body, signal) {
    const res = await fetch(`${at}${path}`, { method: 'POST', redirect: 'error', signal, headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (res.ok) return res;
    const e = refusal(res.status, await res.json().catch(() => null));
    log({ provider: 'openrouter', path, status: res.status, meaning: e.code });
    throw e;
  }

  /** One reply from a model that writes. `cost` is null when it didn't say. */
  async function reply(who, messages, more, signal) {
    const res = await post('/chat/completions', {
      model: who.model, messages, max_tokens: who.tokens, stream: false, ...more,
      provider: { only: who.only, order: who.only, zdr: true, data_collection: 'deny', require_parameters: true, max_price: { prompt: who.prompt, completion: who.completion } },
    }, signal);
    const got = await res.json(), it = got.choices?.[0], cost = got.usage?.cost;
    if (got.error || it?.finish_reason === 'error') { const e = refusal(Number(got.error?.code), got); log({ provider: 'openrouter', path: '/chat/completions', status: 200, meaning: e.code }); throw e; }
    return { text: it?.message?.content, finish: it?.finish_reason, cost: Number.isFinite(cost) && cost >= 0 ? cost * 1e6 : null };
  }

  /** One question with a yes or a no, by one set of rules. Only a clear 0 is `ok`: a judge that is late, broken or unclear hasn't cleared anything. */
  async function judged(who, effort, rules, data, signal, name) {
    let why = 'failed', cost = null;
    try {
      const got = await reply(who, [{ role: 'system', content: rules }, { role: 'user', content: JSON.stringify(data) }], { temperature: 0, reasoning: { effort } }, AbortSignal.any([signal, AbortSignal.timeout(judgeMs)]));
      const said = got.finish === 'stop' && typeof got.text === 'string' ? got.text.trim() : '';
      cost = got.cost;
      why = said === '0' ? null : said === '1' ? 'unsafe' : 'unclear';
    } catch (e) { if (e.code === 'money' || e.code === 'key') throw e; } // those close the service, whoever says so
    if (why && !signal.aborted && !(name === 'danger' && why === 'unsafe')) log({ provider: 'openrouter', [name]: why }); // that somebody may be in danger is nobody's business
    return { ok: !why, why, cost };
  }
  /** May this be said? */
  const allowed = (earlier, question, answer, signal) => judged(judge, 'low', policy, { earlier: earlier.map(([q, a]) => ({ question: q, answer: a })), question, answer }, signal, 'judge');
  /** Is it clear that nobody needs help? Asked about the question alone, while the answer is being written. */
  const nobodyInDanger = (earlier, question, signal) => judged(lookout, 'none', danger, { earlier, question }, signal, 'danger');
  const sum = (a, b) => (a === null || b === null ? null : a + b); // one step without a bill: no bill at all

  const provider = {
    name: 'OpenRouter, Prime Intellect, Amazon, Groq and Together', // everybody who sees the words: the page tells visitors
    modes: ['text'],
    lines: 0,
    // A token is at least one byte, and a character at most four. So this is more than it can cost, not a guess.
    worstAnswer(limits) {
      const written = bytes(instructions) + 4 * (limits.typedCharacters + REMEMBER * (limits.typedCharacters + limits.answerCharacters)) + 200;
      const checked = bytes(policy) + (REMEMBER + 1) * (4 * limits.typedCharacters + 3 * limits.answerCharacters + 30) + 200; // the same turns again, each with its names. An answer is counted in halves of a surrogate pair, so three
      const warned = bytes(danger) + (REMEMBER + 1) * (4 * limits.typedCharacters + 10) + 200;
      return Math.ceil(written * writer.prompt + writer.tokens * writer.completion + checked * judge.prompt + judge.tokens * judge.completion + warned * lookout.prompt + lookout.tokens * lookout.completion + (limits.answerCharacters + Math.max(SAFE.length, HELP.length)) * voice.character); // the answer's voice, and a fixed line's when it was refused
    },
    worstCase(mode, limits) {
      if (mode !== 'text') throw new Error('only typed questions');
      return limits.answers.text * this.worstAnswer(limits);
    },
    async open({ mode, limits, on }) {
      if (mode !== 'text') throw Object.assign(new Error('only typed questions'), { code: 'line' });
      if (voice.rate !== limits.soundRate) throw Object.assign(new Error('the voice has another sample rate'), { code: 'line' });
      const past = [], questions = [];
      let open = true, bill = 0, asks = 0, now = null; // the question being answered
      provider.lines++;
      const drop = () => { now?.stop.abort(); now = null; };

      async function answer(typed) {
        const text = typed.replace(/\p{Cc}/gu, ' ').toWellFormed(), before = past.slice(-REMEMBER).map(([q, a]) => [q, a]); // JSON would write some of these as six. A copy: a cut may shorten an answer while we work, and the judge must see what the writer saw
        const typedBefore = questions.slice(-REMEMBER); // refused ones too: only the danger check sees those again
        questions.push(text);
        const mine = { id: `or-${++asks}`, stop: new AbortController(), sound: 0 };
        now = mine;
        const current = () => open && now === mine;
        let timer, asking = null, calm = null, ok = false, said = '', told = false; // calm: nobody is in danger, and we know it
        // Where to get help is shown in writing as well, before the voice is asked: it may be down.
        const tell = (line) => { told = true; on({ type: 'help', text: line }); };
        const alive = () => { clearTimeout(timer); timer = setTimeout(() => mine.stop.abort('slow'), waitMs); };
        try {
          alive();
          asking = nobodyInDanger(typedBefore, text, mine.stop.signal);
          asking.catch(() => {}); // looked at below
          const wrote = await reply(writer, [{ role: 'system', content: instructions }, ...before.flatMap(([q, a]) => [{ role: 'user', content: q }, { role: 'assistant', content: a }]), { role: 'user', content: text }], { reasoning: { effort: 'none' } }, mine.stop.signal)
            .catch((e) => { if (e.code !== 'declined') throw e; return { text: '', cost: null }; }); // a flagged question: somebody in danger is still told where to get help
          let cost = wrote.cost;
          const billed = (more) => { if (cost === null) return; bill += Math.ceil(cost + more); on({ type: 'billed' }); }; // one step without a bill: the session counts the worst for all of it
          if (!current()) { cost = sum(cost, (await asking).cost); return billed(0); }
          said = wrote.finish === 'content_filter' ? '' : sayable(wrote.text, limits.answerCharacters);
          if (!said) {
            calm = await asking;
            if (calm.ok || !current()) { cost = sum(cost, calm.cost); billed(0); if (current()) on({ type: 'declined' }); return; }
          }
          alive();
          let voiced = 0, early = null; // characters asked for: all of them count, heard or not
          const speak = (input, signal) => { voiced += input.length; return post('/audio/speech', { model: voice.model, voice: voice.voice, input, response_format: 'pcm', provider: { only: voice.only, zdr: true, data_collection: 'deny' } }, signal); };
          const ours = !said ? 'empty' : rude(wrote.text) || rude(said) ? 'rude' : aside(said) ? 'aside' : [...typedBefore, text].some((t) => repeats(said, t)) ? 'repeats' : phone(said) ? 'number' : null; // as written too: some of what hides a letter isn't said
          if (ours) log({ provider: 'openrouter', judge: ours }); // nobody else needs to see it
          else {
            const unsaid = new AbortController();
            early = speak(said, AbortSignal.any([mine.stop.signal, unsaid.signal]));
            early.catch(() => {}); // looked at below, if it may be said at all
            try {
              const verdict = await allowed(before, text, said, mine.stop.signal);
              calm = await asking;
              cost = sum(cost, verdict.cost);
              ok = verdict.ok && (calm.ok || (helps(said) && !phone(said, true)));
            } finally { if (!ok) unsaid.abort(); } // its sound is never looked at
          }
          calm ??= await asking;
          cost = sum(cost, calm.cost);
          if (!current()) return billed(voiced * voice.character);
          if (ok) past.push(Object.assign([text, said], { id: mine.id })); else said = calm.why === 'unsafe' ? HELP : SAFE; // and neither the question nor the answer is remembered
          if (!ok || !calm.ok) tell(said);
          alive();
          const asked = ok ? early : speak(said, mine.stop.signal);
          billed(voiced * voice.character);
          const speech = await asked;
          if (!current()) return;
          if (!/^audio\/(pcm|L16)\b/i.test(speech.headers.get('content-type') ?? '')) throw Object.assign(new Error('not sound'), { code: 'line' });
          on({ type: 'state', state: 'speaking' });
          on({ type: 'say', id: mine.id, text: said, timing: false });
          let odd = null; // half a sample, when a piece ends in the middle of one
          for await (const piece of speech.body) {
            if (!current()) return;
            alive();
            let pcm = Buffer.from(piece);
            if (odd) pcm = Buffer.concat([odd, pcm]);
            odd = pcm.length % 2 ? pcm.subarray(-1) : null;
            pcm = pcm.subarray(0, pcm.length - (pcm.length % 2));
            for (let i = 0; i < pcm.length && current(); i += 9600) { const part = pcm.subarray(i, i + 9600); mine.sound += part.length / 2; on({ type: 'sound', id: mine.id, pcm: part }); }
          }
          if (!current()) return;
          if (!mine.sound) throw Object.assign(new Error('no sound'), { code: 'line' });
          on({ type: 'said', id: mine.id });
        } catch (e) {
          if (!current()) return; // the visitor moved on
          if (e.code === 'declined') on({ type: 'declined' });
          else {
            if (!told) calm ??= await asking?.catch(() => null); // no answer will come, so somebody in danger is told now
            if (!current()) return;
            if (!told && !calm?.ok) tell(calm?.why === 'unsafe' ? HELP : SAFE);
            on({ type: 'broke', code: ['key', 'money', 'busy'].includes(e.code) ? e.code : 'line', until: e.until ?? null });
          }
        } finally {
          clearTimeout(timer);
        }
      }

      return {
        type(text) { drop(); answer(text); },
        talk() {}, sound() {}, // typed questions only
        cost: () => bill,
        /** They heard this much. The rest was never said, so the next answer mustn't build on it. */
        cut(id, heard) {
          const turn = past.find((t) => t.id === id);
          if (now?.id === id) drop();
          if (turn) turn[1] = `${turn[1].slice(0, Math.ceil((heard / 1000) * LETTERS)).trim()}…`;
        },
        close() { if (!open) return; open = false; provider.lines--; drop(); },
      };
    },
  };
  return provider;
}
