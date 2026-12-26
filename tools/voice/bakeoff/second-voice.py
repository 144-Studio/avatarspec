# The bake-off's second engine: the same sentences through Piper, in the layout synthesize.mjs writes.
#   python second-voice.py <voice.onnx> <sentences.json> <out dir>
# Piper (GPL-3.0) is a separate local tool here and is never shipped. Voices and licences: demo/voice/THIRD-PARTY.md.
import json
import sys
import wave
from pathlib import Path

from piper_tts import PiperVoice

VISEME = {}
for viseme, phones in {
    'PP': 'p b m', 'FF': 'f v', 'TH': 'θ ð', 'DD': 't d ɾ', 'kk': 'k ɡ g ŋ h', 'CH': 'ʃ ʒ', 'SS': 's z', 'nn': 'n l ɫ',
    'RR': 'ɹ r ɚ ɝ', 'aa': 'a ɑ æ ʌ ɐ', 'E': 'e ɛ ə ɜ', 'I': 'i ɪ j', 'O': 'o ɔ ɒ', 'U': 'u ʊ w',
}.items():
    for p in phones.split():
        VISEME[p] = viseme

voice = PiperVoice.load(sys.argv[1], include_alignments=True)
out = Path(sys.argv[3])
out.mkdir(parents=True, exist_ok=True)
for i, text in enumerate(json.loads(Path(sys.argv[2]).read_text())):
    with wave.open(str(out / f'{i:03d}.wav'), 'wb') as w:
        spans = voice.synthesize_wav(text, w, include_alignments=True)
    rate, at = voice.config.sample_rate, 0
    r = {'text': text, 'voice': Path(sys.argv[1]).stem, 'phonemes': [], 'visemes': [], 'vtimes': [], 'vdurations': []}
    for s in spans:
        if s.phoneme in VISEME:
            r['phonemes'].append(s.phoneme)
            r['visemes'].append(VISEME[s.phoneme])
            r['vtimes'].append(round(1000 * at / rate))
            r['vdurations'].append(round(1000 * s.num_samples / rate))
        at += s.num_samples
    (out / f'{i:03d}.json').write_text(json.dumps(r, ensure_ascii=False))
print(out, i + 1, 'sentences')
