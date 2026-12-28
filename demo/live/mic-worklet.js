// Turns microphone sound into 16-bit samples at 24,000 a second, 20 ms at a time.
const RATE = 24_000, BLOCK = 480;

registerProcessor('mic', class extends AudioWorkletProcessor {
  constructor() { super(); this.block = new Int16Array(BLOCK); this.used = 0; this.sum = 0; this.count = 0; this.phase = 0; }

  process([input]) {
    for (const x of input[0] ?? []) { // each new sample is the average of the old ones it covers
      this.sum += x;
      this.count++;
      this.phase += RATE / sampleRate;
      while (this.phase >= 1) {
        this.phase -= 1;
        const v = this.count ? this.sum / this.count : x;
        this.sum = this.count = 0;
        this.block[this.used++] = Math.round(Math.max(-1, Math.min(1, v)) * 32767);
        if (this.used === BLOCK) { this.port.postMessage(this.block.buffer, [this.block.buffer]); this.block = new Int16Array(BLOCK); this.used = 0; }
      }
    }
    return true;
  }
});
