import {
  PRESET_SCENARIOS,
  cleanAudioChannels,
  cleanAudioWithRNNoise,
  loadBundledRNNoiseEngine,
  synthesizePresetBuffers,
} from '../src/index.mjs';

const engine = await loadBundledRNNoiseEngine();

console.log('=== 1. Built-in 4 Acoustic Scenes (24 kHz Stereo -> 48 kHz RNNoise WASM) ===');
for (const preset of PRESET_SCENARIOS) {
  const synth = synthesizePresetBuffers(preset.id, 24000);
  const res = cleanAudioWithRNNoise(engine, synth.originalChannels, 24000, {
    intensity: preset.intensity,
    mode: preset.mode,
    strength: preset.strength,
  });
  console.log(
    `- ${preset.name.padEnd(28)} | floor ${res.originalFloorDb.toFixed(1)} -> ${res.cleanedFloorDb.toFixed(1)} dB (${res.reductionDb.toFixed(1)} dB) | avgVAD=${res.avgVad}`
  );
}

console.log('\n=== 2. Throughput Benchmark (48 kHz Stereo, Medium Preset) ===');
for (const sec of [10, 60]) {
  const sr = 48000;
  const chL = new Float32Array(sr * sec);
  const chR = new Float32Array(sr * sec);
  for (let i = 0; i < chL.length; i++) {
    chL[i] = Math.sin(i * 0.05) * 0.2;
    chR[i] = chL[i];
  }
  const t0 = performance.now();
  cleanAudioWithRNNoise(engine, [chL, chR], sr, {
    intensity: 'medium',
    mode: 'audio-noise',
    strength: 72,
  });
  const ms = performance.now() - t0;
  console.log(
    `- RNNoise WASM ${String(sec).padStart(2)}s stereo 48kHz: ${ms.toFixed(0)} ms (${(sec / (ms / 1000)).toFixed(1)}x real time)`
  );

  const t1 = performance.now();
  cleanAudioChannels([chL, chR], sr, {
    intensity: 'medium',
    mode: 'audio-noise',
    strength: 72,
  });
  const dspMs = performance.now() - t1;
  console.log(
    `- Quick DSP    ${String(sec).padStart(2)}s stereo 48kHz: ${dspMs.toFixed(0)} ms (${(sec / (dspMs / 1000)).toFixed(1)}x real time)`
  );
}
