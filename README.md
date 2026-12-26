# browser-audio-denoise

Zero-dependency browser & Node.js audio noise removal library combining **Xiph.org RNNoise 48 kHz GRU (WebAssembly)**, **512-point STFT Quick DSP**, **Mid/Side center-vocal isolation**, and a spec-compliant **16-bit PCM RIFF/WAVE encoder**.

- **Live browser workbench (zero upload, no login, works offline after model load):** https://cleanaudiotrack.com/
- **Open CC BY 4.0 benchmark dataset (24 acoustic runs + 48 kHz RAM/speed CSV):** https://cleanaudiotrack.com/benchmarks (`datasets/`)
- **npm package:** https://www.npmjs.com/package/browser-audio-denoise
- **Dedicated local workflows:** [Video Noise Remover](https://cleanaudiotrack.com/remove-background-noise-from-video) · [Remove Background Music](https://cleanaudiotrack.com/remove-background-music-from-video) · [Vocal Isolation](https://cleanaudiotrack.com/vocal-remover) · [Voice Enhancer](https://cleanaudiotrack.com/audio-enhancer)

## Features

- **Real RNNoise 48 kHz WASM inference:** Runs 10 ms (480-sample) GRU neural network frames locally via WebAssembly (`assets/rnnoise.wasm`, 110 KB) with 4-point Catmull-Rom cubic resampling to 48 kHz and back so your source sample rate and mono/stereo channel layout are preserved.
- **Optional Quick DSP fallback:** Pure JavaScript 512-point radix-2 FFT spectral subtraction, Butterworth high-pass wind filter, 50/60 Hz mains hum notch filters, 3 kHz vocal presence shelf EQ, soft noise gate, and `-0.5 dBFS` peak ceiling. Automatically usable when WebAssembly is disabled.
- **Stereo Mid/Side center-vocal isolation:** Attenuates wide-panned stereo background music by >15 dB while preserving center-panned dialogue.
- **Spec-compliant 16-bit PCM WAV encoder & parser:** Generates standard 44-byte RIFF/WAVE files with peak clamping and no external dependencies.
- **Reproducible benchmarks & deterministic scenes:** Ships with 4 synthetic voice-plus-noise acoustic scenes (`Podcast Fan Hum`, `Outdoor Wind & Traffic`, `Cafe Vlog Background Music`, `Room Echo & Hiss`) and an automated benchmark script.

## Installation

```bash
npm install browser-audio-denoise
```

## Quick Start (Node.js)

```js
import fs from 'node:fs/promises';
import {
  loadBundledRNNoiseEngine,
  cleanAudioWithRNNoise,
  encodeWav16,
  synthesizePresetBuffers,
} from 'browser-audio-denoise';

const engine = await loadBundledRNNoiseEngine();

// Or pass your own Float32Array channels (mono [ch0] or stereo [ch0, ch1]) and sampleRate
const sample = synthesizePresetBuffers('outdoor-wind-traffic', 24000);

const cleaned = cleanAudioWithRNNoise(engine, sample.originalChannels, sample.sampleRate, {
  mode: 'video-noise',      // 'audio-noise' | 'video-noise' | 'remove-music' | 'vocal-remover' | 'voice-enhancer'
  intensity: 'studio',      // 'light' (45%) | 'medium' (72%) | 'studio' (92%)
  strength: 88,             // 0..100
});

console.log(`Noise floor: ${cleaned.originalFloorDb} dB -> ${cleaned.cleanedFloorDb} dB (${cleaned.reductionDb} dB)`);

const wavBytes = encodeWav16(cleaned.channels, cleaned.sampleRate);
await fs.writeFile('cleaned.wav', wavBytes);
```

## Browser Usage (Web Audio API)

```js
import {
  RNNoiseWasmEngine,
  cleanAudioWithRNNoise,
  encodeWav16,
} from 'browser-audio-denoise';

// Host assets/rnnoise.wasm (or rnnoise-model.json) on the same origin
const engine = await RNNoiseWasmEngine.fromModelUrl('/rnnoise.wasm');

async function cleanFileLocally(file) {
  const ctx = new AudioContext();
  const decoded = await ctx.decodeAudioData(await file.arrayBuffer());
  const channels = Array.from({ length: Math.min(2, decoded.numberOfChannels) }, (_, i) =>
    new Float32Array(decoded.getChannelData(i))
  );

  const result = cleanAudioWithRNNoise(engine, channels, decoded.sampleRate, {
    mode: 'audio-noise',
    intensity: 'medium',
    strength: 72,
  });

  const wavBytes = encodeWav16(result.channels, result.sampleRate);
  return new Blob([wavBytes], { type: 'audio/wav' });
}
```

## Reproducible Benchmarks

Run locally with `npm test && npm run bench`.

### Noise Floor Measurement Methodology

Displayed noise-cut metrics compare the quietest 25% of 20 ms RMS frames before and after processing on the same track (`-0.5 dBFS` output ceiling):

| Deterministic Scene (24 kHz Stereo) | Original Floor | RNNoise WASM Floor | Measured Cut | Avg VAD |
|---|---:|---:|---:|---:|
| Podcast Fan Hum (`medium`, 78%) | -17.8 dB | -38.4 dB | **-20.7 dB** | 0.525 |
| Outdoor Wind & Traffic (`studio`, 88%) | -12.8 dB | -38.4 dB | **-25.7 dB** | 0.205 |
| Cafe Vlog Background Music (`studio`, 92%) | -29.1 dB | -56.9 dB | **-27.9 dB** | 0.625 |
| Room Echo & Hiss (`medium`, 80%) | -21.9 dB | -40.4 dB | **-18.6 dB** | 0.589 |

### Throughput & Practical Browser RAM Limits

- **Desktop V8 WASM throughput (48 kHz stereo, Medium):** ~45×–50× real time (~1.2 seconds per 60 seconds of stereo audio; varies by CPU).
- **Practical browser duration limits:** `decodeAudioData` keeps decoded 32-bit Float PCM in RAM (~23 MB per stereo minute at 48 kHz plus 3–4× working buffers). Expect **30–60 minutes** comfortably on desktop Chrome/Edge/Safari/Firefox (8 GB+ RAM) and **1–15 minutes** on iPhone Safari / Android Chrome.

## Honest Limitations

- Severely clipped wind distortion that already overloaded the microphone capsule cannot be fully reconstructed.
- Loud mono background songs containing singing at the same volume as speech are only partially attenuated by local speech-focused models.
- Encodes lossless 16-bit PCM WAV audio tracks only (does not re-mux MP4/MOV video containers in-browser).

## License & Third-Party Attribution

- Package code: **Apache-2.0** (see [LICENSE](LICENSE)).
- Bundled WASM binary: `@jitsi/rnnoise-wasm` (Apache-2.0) compiling Xiph.org RNNoise (BSD-3-Clause). See [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
