// browser-audio-denoise — public ESM entry point
// Browser-local & Node.js RNNoise 48 kHz WASM neural denoising, STFT Quick DSP,
// Mid/Side center-vocal isolation, and 16-bit PCM RIFF/WAVE encoding.

export {
  INTENSITY_PROFILES,
  WORKBENCH_MODES,
  getIntensityProfile,
  getWorkbenchMode,
  clampStrength,
  fftRadix2,
  computeRms,
  linearToDb,
  estimateNoiseFloorDb,
  measureNoiseReductionDb,
  computeWaveformPeaks,
  highPassFilter,
  notchFilter,
  peakingEqFilter,
  isolateCenterVocalStereo,
  cleanAudioChannels,
} from './dsp.mjs';

export {
  RNNOISE_SAMPLE_RATE,
  RNNOISE_FRAME_SIZE,
  base64ToUint8Array,
  resampleAudio,
  RNNoiseWasmEngine,
  cleanAudioWithRNNoise,
} from './neural.mjs';

export { encodeWav16, parseWavHeader } from './wav.mjs';

export {
  PRESET_SCENARIOS,
  getPresetById,
  pickSurprisePreset,
  synthesizePresetBuffers,
} from './presets.mjs';

import { RNNoiseWasmEngine } from './neural.mjs';

/**
 * Convenience loader for Node.js (reads the bundled assets/rnnoise.wasm directly)
 * or browsers (pass a custom WASM URL).
 */
export async function loadBundledRNNoiseEngine(customUrl) {
  if (customUrl) {
    return RNNoiseWasmEngine.fromModelUrl(customUrl);
  }
  const wasmUrl = new URL('../assets/rnnoise.wasm', import.meta.url);
  if (typeof process !== 'undefined' && process.versions && process.versions.node) {
    const fs = await import('node:fs/promises');
    const bytes = await fs.readFile(wasmUrl);
    return RNNoiseWasmEngine.fromWasmBytes(new Uint8Array(bytes));
  }
  return RNNoiseWasmEngine.fromModelUrl(wasmUrl.href);
}
