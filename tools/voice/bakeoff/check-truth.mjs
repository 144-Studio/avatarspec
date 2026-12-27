// Is the synthesiser's timing true to its audio? Averages the loudness around every p/b/m start it reports.
//   node tools/voice/bakeoff/check-truth.mjs <audio dir>/<voice> ...
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readWav } from './wav.mjs';

for (const dir of process.argv.slice(2)) {
  for (const set of [['p'], ['b'], ['m'], ['s', 'ʃ']]) {
    const sums = new Map();
    let n = 0, len = 0;
    for (const f of (await readdir(dir)).filter((x) => x.endsWith('.json'))) {
      const timing = JSON.parse(await readFile(join(dir, f), 'utf8'));
      const { samples, rate } = readWav(await readFile(join(dir, f.replace('.json', '.wav'))));
      timing.phonemes.forEach((ph, i) => {
        if (!set.includes(ph) || i === 0) return;
        n++; len += timing.vdurations[i];
        for (let o = -120; o <= 160; o += 20) {
          const a = Math.round(((timing.vtimes[i] + o - 5) / 1000) * rate), b = a + Math.round(rate * 0.01);
          let s = 0;
          for (let j = Math.max(1, a); j < b && j < samples.length; j++) s += samples[j] ** 2;
          sums.set(o, (sums.get(o) ?? 0) + 10 * Math.log10(s / (b - a) + 1e-9));
        }
      });
    }
    console.log(dir.split('/').pop(), set.join(''), `n=${n} mean ${Math.round(len / n)} ms |`, [...sums].map(([o, s]) => `${o}:${(s / n).toFixed(0)}`).join(' '));
  }
}
