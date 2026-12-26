import test from 'node:test';
import assert from 'node:assert/strict';

import {
  INTENSITY_PROFILES,
  PRESET_SCENARIOS,
  cleanAudioChannels,
  cleanAudioWithRNNoise,
  computeRms,
  encodeWav16,
  fftRadix2,
  isolateCenterVocalStereo,
  linearToDb,
  loadBundledRNNoiseEngine,
  parseWavHeader,
  resampleAudio,
  synthesizePresetBuffers,
} from '../src/index.mjs';

test('FFT round-trip stays within floating-point precision', () => {
  const n = 256;
  const orig = new Float32Array(n);
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    orig[i] = Math.sin((2 * Math.PI * 7 * i) / n) + 0.4 * Math.cos((2 * Math.PI * 23 * i) / n);
    re[i] = orig[i];
  }
  fftRadix2(re, im, false);
  fftRadix2(re, im, true);
  let maxErr = 0;
  for (let i = 0; i < n; i++) maxErr = Math.max(maxErr, Math.abs(re[i] - orig[i]));
  assert.ok(maxErr < 1e-4);
});

test('Quick DSP achieves >= 8 dB SNR gain on noisy speech with 60 Hz hum', () => {
  const sr = 24000;
  const len = sr * 3;
  const noisy = new Float32Array(len);
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const v = t >= 1 && t <= 2 ? 0.55 * Math.sin(2 * Math.PI * 440 * t) : 0;
    const hum = 0.12 * Math.sin(2 * Math.PI * 60 * t);
    const hiss = (rand() * 2 - 1) * 0.08;
    noisy[i] = v + hum + hiss;
  }
  const res = cleanAudioChannels([noisy], sr, { intensity: 'studio', mode: 'audio-noise', strength: 90 });
  assert.ok(res.reductionDb <= -8, `Expected <= -8 dB reduction, got ${res.reductionDb}`);
});

test('RNNoise WASM engine loads bundled binary and denoises all 4 acoustic scenes', async () => {
  const engine = await loadBundledRNNoiseEngine();
  for (const preset of PRESET_SCENARIOS) {
    const synth = synthesizePresetBuffers(preset.id, 24000);
    const res = cleanAudioWithRNNoise(engine, synth.originalChannels, 24000, {
      intensity: preset.intensity,
      mode: preset.mode,
      strength: preset.strength,
    });
    assert.equal(res.engine, 'neural-wasm');
    assert.equal(res.channels.length, 2);
    assert.equal(res.sampleRate, 24000);
    assert.ok(res.reductionDb <= -6, `Preset ${preset.id} reduction ${res.reductionDb} dB`);
    const wav = encodeWav16(res.channels, res.sampleRate);
    const hdr = parseWavHeader(wav);
    assert.equal(hdr.riff, 'RIFF');
    assert.equal(hdr.numChannels, 2);
    assert.equal(hdr.sampleRate, 24000);
    assert.equal(hdr.bitsPerSample, 16);
  }
});

test('Stereo Mid/Side vocal isolation suppresses side-panned backing music by >= 15 dB', () => {
  const sr = 24000;
  const n = sr;
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const center = 0.4 * Math.sin(2 * Math.PI * 500 * t);
    const side = 0.35 * Math.sin(2 * Math.PI * 180 * t);
    left[i] = center + side;
    right[i] = center - side;
  }
  const [outL, outR] = isolateCenterVocalStereo(left, right, 0.9);
  const diffBefore = new Float32Array(n);
  const diffAfter = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    diffBefore[i] = 0.5 * (left[i] - right[i]);
    diffAfter[i] = 0.5 * (outL[i] - outR[i]);
  }
  const sideDropDb = linearToDb(computeRms(diffAfter) / computeRms(diffBefore));
  assert.ok(sideDropDb <= -15);
});

test('Cubic resampler and intensity profiles behave monotonically', () => {
  const src = new Float32Array(2400).fill(0.25);
  assert.equal(resampleAudio(src, 24000, 48000).length, 4800);
  const light = synthesizePresetBuffers('podcast-fan-hum', 24000, {
    intensity: 'light',
    strength: INTENSITY_PROFILES.light.strength,
  });
  const studio = synthesizePresetBuffers('podcast-fan-hum', 24000, {
    intensity: 'studio',
    strength: INTENSITY_PROFILES.studio.strength,
  });
  assert.ok(studio.cleanedFloorDb < light.cleanedFloorDb);
});
