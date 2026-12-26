// Plays clips as a live MediaStream track and logs, frame by frame, which mouth is on screen as each sound is heard.
import { Performance, FORMAT } from '../../../voice/performance.js';
import { Face, Tracks } from '../../../voice/face.js';
import { LiveCues } from '../../../voice/live.js';
import { cueAt } from '../../../voice/mouth.js';
import { MODEL } from '../../../voice/listener-model.js';

const GAP = 0.7;
window.run = async (urls, faceUrl) => {
  const context = new AudioContext({ latencyHint: 'interactive' });
  await context.resume();
  const clips = await Promise.all(urls.map(async (u) => context.decodeAudioData(await (await fetch(u)).arrayBuffer())));
  // One track: a click to line the clocks up, then the clips with gaps between them.
  const rate = context.sampleRate, starts = [];
  let at = 1.2;
  for (const c of clips) { starts.push(at * 1000); at += c.duration + GAP; }
  const buffer = new AudioBuffer({ length: Math.ceil(at * rate), sampleRate: rate }), data = buffer.getChannelData(0);
  const CLICK = 0.3;
  data[Math.round(CLICK * rate)] = 1;
  clips.forEach((c, i) => data.set(c.getChannelData(0), Math.round((starts[i] / 1000) * rate)));
  const player = new AudioBufferSourceNode(context, { buffer }), sender = new MediaStreamAudioDestinationNode(context);
  player.connect(sender);
  const track = new MediaStreamAudioSourceNode(context, { mediaStream: sender.stream });

  const face = new Face(await (await fetch(faceUrl)).json(), 'check');
  document.body.append(face.element);
  await face.ready;
  const p = new Performance({ type: 'performance', format: FORMAT }), tracks = new Tracks(p);
  p.add({ at: 0, type: 'voice.start', agent: 'a', data: { utterance: 'u' } });
  const live = new LiveCues(context, track, MODEL, (cue) => p.add({ at: 0, type: 'voice.cues', agent: 'a', data: { utterance: 'u', cues: [cue] } }));
  // The delayed sound, just before the speakers: where the click comes out says what is being heard at any moment.
  const out = new AnalyserNode(context, { fftSize: 32768 }), seen = new Float32Array(32768);
  live.gain.connect(out);
  live.start();
  player.start();
  let heardFrom = null;
  const log = [], costs = [], gaps = [];
  let before = performance.now();
  await new Promise((done) => {
    const frame = () => {
      const began = performance.now(), T = context.currentTime;
      gaps.push(began - before);
      before = began;
      if (heardFrom === null) {
        out.getFloatTimeDomainData(seen);
        const i = seen.findIndex((x) => Math.abs(x) > 0.3);
        if (i >= 0) heardFrom = T - (seen.length - i) / rate - CLICK;
      }
      const work = performance.now();
      live.poll();
      const position = live.position, u = p.utterances.get('u');
      const s = { talking: true, utterance: u, position, ended: null };
      const shown = face.draw(s, tracks, position);
      costs.push(performance.now() - work);
      if (heardFrom !== null) log.push([Math.round((T - heardFrom) * 1000), cueAt(u.cues, position)?.viseme ?? 'sil', shown.replace(' blink', '')]);
      if (heardFrom !== null && T - heardFrom > at) done(); else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  return { starts, log, costs, gaps, delayMs: live.delayMs, missed: live.missed, rate };
};
window.ready = true;
