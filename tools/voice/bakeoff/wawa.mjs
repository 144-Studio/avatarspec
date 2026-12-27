// Runs the published wawa-lipsync package without a browser. It gets a stand-in AudioContext whose analyser follows the
// Web Audio definition of getByteFrequencyData (Blackman window, 0.8 smoothing, -100 to -30 dB), and a clock that
// follows the audio, because the package reads performance.now().

const FFT = 2048, FRAME = 1000 / 60;

function fftMagnitudes(re) {
  const n = re.length, im = new Float64Array(n);
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j]] = [re[j], re[i]];
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len, half = len >> 1;
    for (let k = 0; k < half; k++) {
      const c = Math.cos(a * k), s = Math.sin(a * k);
      for (let i = k; i < n; i += len) {
        const j = i + half, x = re[j] * c - im[j] * s, y = re[j] * s + im[j] * c;
        re[j] = re[i] - x; im[j] = im[i] - y; re[i] += x; im[i] += y;
      }
    }
  }
  return Float64Array.from({ length: n / 2 }, (_, i) => Math.hypot(re[i], im[i]) / n);
}

const WINDOW = Float64Array.from({ length: FFT }, (_, i) => 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / FFT) + 0.08 * Math.cos((4 * Math.PI * i) / FFT));

export async function loadWawa(entry) {
  const real = performance.now.bind(performance);
  return ({ samples, rate }) => {
    let head = 0;
    const smooth = new Float64Array(FFT / 2);
    const analyser = {
      fftSize: FFT,
      get frequencyBinCount() { return FFT / 2; },
      connect() {},
      getByteFrequencyData(out) {
        const block = new Float64Array(FFT);
        for (let i = 0; i < FFT; i++) block[i] = (samples[head - FFT + i] ?? 0) * WINDOW[i];
        const mag = fftMagnitudes(block);
        for (let i = 0; i < out.length; i++) {
          smooth[i] = 0.8 * smooth[i] + 0.2 * mag[i];
          out[i] = Math.max(0, Math.min(255, Math.floor((255 / 70) * (20 * Math.log10(smooth[i] || 1e-12) + 100))));
        }
      },
    };
    globalThis.window = { AudioContext: class { sampleRate = rate; createAnalyser() { return analyser; } } };
    const track = [];
    try {
      const lip = new entry.Lipsync();
      for (let t = 0; t < (samples.length / rate) * 1000; t += FRAME) {
        head = Math.round((t / 1000) * rate);
        performance.now = () => t;
        lip.processAudio();
        track.push({ t, v: lip.viseme.replace('viseme_', '') });
      }
    } finally {
      performance.now = real;
      delete globalThis.window;
    }
    return track;
  };
}

/** Doubles a low rate by linear interpolation, so a 24 kHz clip sees the same bin width as a 48 kHz context. */
export function to48k({ samples, rate }) {
  if (rate > 32000) return { samples, rate };
  const out = new Float32Array(samples.length * 2);
  for (let i = 0; i < samples.length; i++) { out[2 * i] = samples[i]; out[2 * i + 1] = (samples[i] + (samples[i + 1] ?? 0)) / 2; }
  return { samples: out, rate: rate * 2 };
}
