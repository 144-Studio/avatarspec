// Turns speech timings into a face: a pure function of time, so a recording and a live run match.
// speech: { seconds, visemes: [{ v, t, d, more }], words: [{ w, t, d }], loud: [0..1, 100 a second], cues: [{ f, from, to, k }], away: second }
// more: how much wider than usual the mouth opens, for something called out.
// f is one of the feelings below; away is when the speaker looks off to find a word. Both are optional.
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// The first few throws of a small seed are all close to zero, so they are thrown away.
const random = (seed) => { const next = () => ((seed = (seed * 48271) % 2147483647) / 2147483647); for (let i = 0; i < 4; i++) next(); return next; };
const VI = { sil: '00_Sil', PP: '01_PP', FF: '02_FF', TH: '03_TH', DD: '04_DD', kk: '05_KK', CH: '06_CH', SS: '07_SS', nn: '08_nn', RR: '09_RR', aa: '10_aa', E: '11_E', I: '12_I', O: '13_O', U: '14_U' };
// How far each mouth goes at normal loudness. Real speech is smaller than the library's full shapes.
const SIZE = { PP: 0.95, FF: 0.85, TH: 0.6, DD: 0.5, kk: 0.42, CH: 0.7, SS: 0.55, nn: 0.45, RR: 0.55, aa: 0.36, E: 0.46, I: 0.55, O: 0.46, U: 0.7 };
// Open vowels also bring the lips forward and the corners in; the speech shapes alone leave a wide flat hole.
const ROUND = { aa: { AK_32_MouthFunnel: 0.5, AK_38_MouthPucker: 0.4, AK_25_JawOpen: 0.1, AK_52_TongueOut: 0.25 }, O: { AK_32_MouthFunnel: 0.65, AK_38_MouthPucker: 0.65 }, U: { AK_32_MouthFunnel: 0.3, AK_38_MouthPucker: 0.4 }, E: { AK_32_MouthFunnel: 0.2, AK_38_MouthPucker: 0.12 } };
const FAST = new Set(['PP', 'FF']), VOWEL = new Set(['aa', 'E', 'I', 'O', 'U']);

// Feelings as face shapes: [left, right]. People are never quite even, so neither are these.
const FEEL = {
  open: { brow: [0.95, 0.78], inner: 0.4, wide: [0.4, 0.35], smile: [0.2, 0.16] },
  wry: { brow: [0.9, 0.15], inner: 0.12, down: [0, 0.2], smile: [0.95, 0.15], cheek: [0.85, 0.15], squint: [0.1, 0.35], dimple: [0.7, 0.05] },
  think: { brow: [0.3, 0.12], inner: 0.2, down: [0.12, 0.25], squint: [0.22, 0.32], press: [0.25, 0.3], cheek: [0.1, 0.25] },
  warm: { brow: [0.42, 0.32], inner: 0.1, smile: [0.8, 0.72], cheek: [1, 0.92], squint: [0.34, 0.32], dimple: [0.25, 0.22], upper: [0.28, 0.24] },
};
const PAIRS = { brow: ['AK_04_BrowOuterUpLeft', 'AK_05_BrowOuterUpRight'], down: ['AK_01_BrowDownLeft', 'AK_02_BrowDownRight'], wide: ['AK_21_EyeWideLeft', 'AK_22_EyeWideRight'], squint: ['AK_19_EyeSquintLeft', 'AK_20_EyeSquintRight'], cheek: ['AK_07_CheekSquintLeft', 'AK_08_CheekSquintRight'], smile: ['AK_44_MouthSmileLeft', 'AK_45_MouthSmileRight'], dimple: ['AK_28_MouthDimpleLeft', 'AK_29_MouthDimpleRight'], press: ['AK_36_MouthPressLeft', 'AK_37_MouthPressRight'], upper: ['AK_48_MouthUpperUpLeft', 'AK_49_MouthUpperUpRight'] };
const ON_MOUTH = new Set(['smile', 'dimple', 'press', 'upper']);

/** at(t) gives shapes, gaze (radians), head turn, and gesture: 0 to 1, how much of a talking arm movement to show.
 *  interruptAt: the listener cuts in at this second; the mouth shuts at once and the face reacts. big: exaggeration for drawn faces.
 *  rest: what this face needs to look at ease when nothing is going on: { inner, outer } brow lift, smile, lid, wide (eyes open further); lean moves some of the smile to their own left (+) or right (-), to level a crooked mouth. Every face needs its own.
 *  calm: for people who ask for reduced motion; the head and arm stay still, lips, blinks and gaze carry on. */
export function performance(data, seed = 11, { interruptAt = null, big = 1, calm = false, rest = {} } = {}) {
  const { inner: restInner = 0.17, outer: restOuter = 0.145, smile: restSmile = 0.5, lid: restLid = 0.1, wide: restWide = 0, lean = 0.02 } = rest;
  const cutOff = (t) => (interruptAt === null ? 1 : 1 - smooth(interruptAt, interruptAt + 0.1, t));
  // Each kind of movement has its own dice, so adding speech at the end never changes what was already planned.
  const [rnd, blinkRnd, accentRnd, driftRnd] = [1, 7, 31, 101].map((k) => random(seed * k + k)), end = data.seconds;
  const loud = (t) => { const x = t * 100, i = Math.floor(x), a = data.loud[i] ?? 0, b = data.loud[i + 1] ?? 0; return a + (b - a) * (x - i); };
  const energy = (t) => { let s = 0; for (let k = -6; k <= 6; k++) s += loud(t + k * 0.012); return s / 13; };
  // Fixations: mostly on the listener's eyes and mouth, small and uneven; away while thinking of a word.
  const looks = [], blinks = [];
  for (let t = 0; t < end;) { const near = rnd() < 0.8; looks.push({ t, x: near ? (rnd() - 0.5) * 0.075 : (rnd() - 0.5) * 0.24, y: near ? (rnd() < 0.3 ? -0.06 : 0) + (rnd() - 0.5) * 0.025 : (rnd() - 0.4) * 0.12 }); t += 0.35 + rnd() * rnd() * 1.9; }
  const away = data.away === undefined ? null : { t: data.away };
  if (away) { const keep = looks.filter((l) => l.t < away.t - 0.12 || l.t > away.t + 1.0); looks.length = 0; looks.push(...keep, { t: away.t - 0.12, x: 0.42, y: 0.2 }, { t: away.t + 0.4, x: 0.36, y: 0.24 }, { t: away.t + 1.0, x: 0.01, y: 0 }); looks.sort((a, b) => a.t - b.t); }
  for (let t = 0.4 + blinkRnd() * 2.2; t < end; t += 2.2 + blinkRnd() * 3.4) blinks.push({ t, d: 0.9 + blinkRnd() * 0.3 });
  // A glance away brings its own blink; the others keep two seconds clear of it and of each other.
  if (away) { const own = { t: away.t - 0.16, d: 1 }, clear = blinks.filter((b) => Math.abs(b.t - own.t) >= 2.05); blinks.length = 0; blinks.push(...[...clear, own].sort((a, b) => a.t - b.t));
    // Taking one out can leave too long a stare: put one back, a little off the middle.
    for (let i = blinks.length - 1; i > 0; i--) { const from = blinks[i - 1].t, gap = blinks[i].t - from; if (gap > 5.6) blinks.splice(i, 0, { t: from + gap * 0.46, d: 1 }); } }
  // Accents: the louder words get a small nod or brow lift.
  const accents = (data.words || []).map((w) => ({ t: w.t + 0.05, e: energy(w.t + w.d * 0.35) })).filter((a, i, l) => a.e > 0.3 && (i === 0 || a.t - l[i - 1].t > 0.25)).map((a) => ({ ...a, brow: accentRnd() < 0.55, side: accentRnd() - 0.5 }));
  // The hands join in on a stressed word now and then, and rest in between.
  for (let last = -9, i = 0; i < accents.length; i++) if (accents[i].t - last > 1.3) { accents[i].arm = Math.min(1, 0.55 + accents[i].e * 0.6); last = accents[i].t; }
  const drift = [0, 1, 2, 3].map(() => driftRnd() * 9);
  const wander = (t, p) => Math.sin(t * 0.73 + p) * 0.5 + Math.sin(t * 1.31 + p * 2.3) * 0.3 + Math.sin(t * 2.17 + p * 1.7) * 0.2;

  function mouth(t) {
    const w = {}; let shut = 0;
    for (const { v, t: at, d, more = 1 } of data.visemes) {
      if (at > t + 0.2 || at + d < t - 0.2) continue;
      const lead = FAST.has(v) ? 0.045 : 0.06, tail = FAST.has(v) ? 0.05 : 0.08;
      let k = smooth(at - lead, at + Math.min(0.03, d * 0.4), t) * (1 - smooth(at + d - 0.02, at + d + tail, t));
      if (FAST.has(v)) shut = Math.max(shut, k);
      if (VOWEL.has(v)) k *= 0.62 + 0.5 * energy(t);
      if (interruptAt !== null && at > interruptAt) continue;
      w[v] = Math.max(w[v] || 0, k * Math.min(1, SIZE[v] * big * more) * cutOff(t));
    }
    for (const v of Object.keys(w)) if (!FAST.has(v)) w[v] *= 1 - 0.96 * shut;
    const sum = Object.values(w).reduce((a, b) => a + b, 0);
    if (sum > 1) for (const v of Object.keys(w)) w[v] /= sum;
    return { w, shut };
  }
  const gaze = (t) => {
    let i = 0; while (i + 1 < looks.length && looks[i + 1].t <= t) i++;
    const b = looks[i], a = looks[Math.max(0, i - 1)], size = Math.hypot(b.x - a.x, b.y - a.y), k = i ? smooth(0, 0.024 + size * 0.11, t - b.t) : 1;
    const jitter = 0.0035;
    return { x: a.x + (b.x - a.x) * k + wander(t * 3.1, drift[0]) * jitter, y: a.y + (b.y - a.y) * k + wander(t * 2.7, drift[1]) * jitter };
  };
  // The head follows the eyes late and only part of the way.
  const slow = (t) => { let x = 0, y = 0, s = 0; for (let k = 0; k < 14; k++) { const g = gaze(Math.max(0, t - 0.09 - k * 0.035)), w = Math.exp(-((k - 4) ** 2) / 18); x += g.x * w; y += g.y * w; s += w; } return { x: x / s, y: y / s }; };

  return { end, blinks, looks, at(t) {
    const shapes = {}, set = (n, v) => { shapes[n] = Math.max(0, Math.min(1.25, (shapes[n] || 0) + v)); };
    const m = mouth(t), e = energy(t) * cutOff(t), startle = interruptAt === null ? 0 : smooth(interruptAt + 0.05, interruptAt + 0.2, t) * (1 - smooth(interruptAt + 0.45, interruptAt + 1.1, t));
    for (const [v, k] of Object.entries(m.w)) { set(`AA_VI_${VI[v]}`, k); for (const [n, r] of Object.entries(ROUND[v] || {})) set(n, k * r); }
    const wide = Math.min(1, ((m.w.aa || 0) + (m.w.O || 0) * 0.7 + (m.w.E || 0) * 0.6) / 0.4);
    set('AK_25_JawOpen', 0.07 * e * (1 - m.shut));
    let blink = 0;
    for (const b of blinks) { const u = t - b.t; blink = Math.max(blink, b.d * (u < 0.085 ? smooth(0, 0.085, u) : 1 - smooth(0.115, 0.34, u))); }
    blink = Math.min(1, blink);
    const g = gaze(t), h = slow(t), down = Math.max(0, -(g.y - h.y * 0.5)) * 2.2, up = Math.max(0, g.y - h.y * 0.5) * 2.2;
    // The feeling of the moment: brows lead, cheeks and mouth follow a little later, and none of it holds quite still.
    const feel = {}, add = (n, l, r, k) => { feel[n] ??= [0, 0]; feel[n][0] += l * k; feel[n][1] += r * k; }, inner = { v: restInner + 0.05 * wander(t, drift[3]) };
    for (const c of data.cues || []) for (const [n, v] of Object.entries(FEEL[c.f])) {
      const late = n === 'brow' || n === 'inner' || n === 'down' || n === 'wide' ? 0 : 0.14, k = c.k * smooth(c.from + late, c.from + late + 0.42, t) * (1 - smooth(c.to + late, c.to + late + 0.7, t)) * (1 + 0.16 * wander(t * 1.3, drift[1] + late * 9)) * cutOff(t);
      // a face that already smiles at rest has less way to go
      const room = n === 'smile' ? 1 - restSmile * 0.5 : 1;
      if (n === 'inner') inner.v += v * k; else add(n, v[0] * room, v[1] * room, k);
    }
    // At rest: friendly. Inner and outer brow rise together (outer alone reads as a frown), mouth corners up, all drifting on slow clocks.
    add('smile', restSmile + lean + 0.08 * wander(t * 0.6, drift[2]), restSmile - lean + 0.08 * wander(t * 0.55, drift[2] + 1), 1);
    add('cheek', 0.2, 0.18, 1); add('dimple', 0.12, 0.1, 1);
    add('brow', restOuter + 0.015 + 0.1 * wander(t * 0.7, drift[0] + 2), restOuter - 0.015 + 0.09 * wander(t * 0.62, drift[1] + 4), 1);
    add('squint', 0.03, 0.04, 1); add('wide', restWide, restWide, 1);
    // Cheeks and lower lids ride on the jaw.
    add('cheek', 0.3, 0.26, wide); add('squint', 0.12, 0.1, wide);
    const quiet = 1 - 0.45 * e, smile = (feel.smile[0] + feel.smile[1]) / 2;
    let nod = 0, brow = 0, tilt = 0, gesture = 0;
    for (const a of accents) { const u = t - a.t, k = smooth(-0.12, 0.09, u) * (1 - smooth(0.12, 0.5, u)); if (a.arm) gesture = Math.max(gesture, a.arm * smooth(-0.3, 0.05, u) * (1 - smooth(0.35, 1.15, u))); nod += k * (a.e - 0.25) * 0.085; if (a.brow) brow += k * (0.12 + (a.e - 0.2) * 0.75); else add('cheek', 0.22, 0.2, k); if (!a.brow) add('squint', 0.16, 0.16, k); tilt += k * a.side * 0.05; }
    const thinking = away ? smooth(away.t - 0.1, away.t + 0.15, t) * (1 - smooth(away.t + 0.85, away.t + 1.2, t)) : 0;
    add('brow', brow * 0.85 + startle * 0.35, brow * 0.72 + startle * 0.35, 1); add('wide', startle * 0.4, startle * 0.4, 1);
    set('AK_03_BrowInnerUp', inner.v + startle * 0.45 + brow * 0.55);
    for (const [n, [l, r]] of Object.entries(feel)) { const k = (ON_MOUTH.has(n) ? quiet : 1) * (n === 'upper' ? Math.min(1, e * 2.5) * (1 - m.shut) : 1); set(PAIRS[n][0], l * k); set(PAIRS[n][1], r * k); }
    // open and awake, with a sliver of lid still over the iris
    set('AK_09_EyeBlinkLeft', restLid + (1 - restLid) * blink); set('AK_10_EyeBlinkRight', restLid + (1 - restLid) * blink);
    const lid = 1 - blink;
    set('AK_11_EyeLookDownLeft', down * lid); set('AK_12_EyeLookDownRight', down * lid); set('AK_17_EyeLookUpLeft', up * lid); set('AK_18_EyeLookUpRight', up * lid);
    // Lips and cheeks are never quite still.
    set('AK_36_MouthPressLeft', 0.05 + 0.05 * wander(t * 0.9, 2)); set('AK_37_MouthPressRight', 0.05 + 0.05 * wander(t * 0.9, 5));
    return { shapes, smile, startle, gesture: calm ? 0 : gesture * cutOff(t), gaze: g, head: calm ? { yaw: 0, pitch: 0, roll: 0 } : { yaw: h.x * 0.42 + 0.028 * wander(t, drift[0]), pitch: -0.03 - h.y * 0.35 + nod - startle * 0.06 + 0.018 * wander(t * 1.1, drift[1]), roll: tilt + 0.03 * wander(t * 0.8, drift[2]) + thinking * 0.05 } };
  } };
}
