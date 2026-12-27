/** Reads a mono 16-bit PCM WAV. */
export function readWav(buf) {
  let at = 12, rate = 0, data = null;
  while (at + 8 <= buf.length) {
    const id = buf.toString('latin1', at, at + 4), size = buf.readUInt32LE(at + 4);
    if (id === 'fmt ') rate = buf.readUInt32LE(at + 12);
    if (id === 'data') data = buf.subarray(at + 8, Math.min(buf.length, at + 8 + size));
    at += 8 + size + (size & 1);
  }
  const samples = new Float32Array(data.length >> 1);
  for (let i = 0; i < samples.length; i++) samples[i] = data.readInt16LE(i * 2) / 32768;
  return { samples, rate };
}

/** Returns loud(t): is the 20 ms around t (ms) within 30 dB of the clip's loudest 20 ms? */
export function loudness({ samples, rate }) {
  const n = Math.round(rate * 0.02), rms = [];
  for (let i = 0; i + n <= samples.length; i += n) {
    let s = 0;
    for (let j = i; j < i + n; j++) s += samples[j] ** 2;
    rms.push(Math.sqrt(s / n));
  }
  const floor = Math.max(...rms) * 0.0316;
  return (t) => (rms[Math.floor(t / 20)] ?? 0) > floor;
}
