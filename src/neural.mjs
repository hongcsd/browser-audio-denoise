// CleanAudioTrack Browser-Local RNNoise Neural Network (WASM) Engine
// Loads Xiph.org RNNoise GRU neural model (@jitsi/rnnoise-wasm, Apache-2.0 / BSD-3-Clause)
// from same-origin static asset /_a/rnnoise-model.54002420e4.json (zero external CDN).
// Implements 48 kHz cubic resampling -> 480-sample (10 ms) neural frame inference -> resampling back.

import {
  clampStrength,
  estimateNoiseFloorDb,
  getIntensityProfile,
  getWorkbenchMode,
  highPassFilter,
  isolateCenterVocalStereo,
  measureNoiseReductionDb,
  notchFilter,
  peakingEqFilter,
} from './dsp.mjs';

export const RNNOISE_SAMPLE_RATE = 48000;
export const RNNOISE_FRAME_SIZE = 480;
export const RNNOISE_ASSET_URL = '/_a/rnnoise-model.54002420e4.json';

export function base64ToUint8Array(b64) {
  if (typeof Buffer !== 'undefined' && typeof Buffer.from === 'function') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const len = binary.length;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

// High-quality 4-point Catmull-Rom cubic resampler for clean 48 kHz conversion
export function resampleAudio(input, fromRate, toRate) {
  if (!input || input.length === 0) return new Float32Array(0);
  if (fromRate === toRate) return new Float32Array(input);
  const ratio = fromRate / toRate;
  const outLen = Math.max(1, Math.round(input.length / ratio));
  const out = new Float32Array(outLen);
  const last = input.length - 1;

  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const t = pos - idx;
    const p0 = input[Math.max(0, idx - 1)];
    const p1 = input[Math.min(last, idx)];
    const p2 = input[Math.min(last, idx + 1)];
    const p3 = input[Math.min(last, idx + 2)];
    const a0 = -0.5 * p0 + 1.5 * p1 - 1.5 * p2 + 0.5 * p3;
    const a1 = p0 - 2.5 * p1 + 2.0 * p2 - 0.5 * p3;
    const a2 = -0.5 * p0 + 0.5 * p2;
    const a3 = p1;
    out[i] = ((a0 * t + a1) * t + a2) * t + a3;
  }
  return out;
}

export class RNNoiseWasmEngine {
  constructor(exports) {
    this.exports = exports;
    this.memory = exports.c;
    if (typeof exports.d === 'function') {
      exports.d();
    }
  }

  static async fromWasmBytes(wasmBytes) {
    let mem = null;
    const imports = {
      a: {
        b: (dest, src, num) => {
          new Uint8Array(mem.buffer).copyWithin(dest, src, src + num);
        },
        a: (requestedSize) => {
          const cur = mem.buffer.byteLength;
          const pages = Math.ceil((requestedSize - cur) / 65536);
          if (pages <= 0) return 1;
          try {
            mem.grow(pages);
            return 1;
          } catch (_) {
            return 0;
          }
        },
      },
    };
    const { instance } = await WebAssembly.instantiate(wasmBytes, imports);
    mem = instance.exports.c;
    return new RNNoiseWasmEngine(instance.exports);
  }

  static async fromModelUrl(url = RNNOISE_ASSET_URL) {
    const res = await fetch(url, { credentials: 'same-origin' });
    if (!res.ok) {
      throw new Error(`Failed to fetch RNNoise model (${res.status})`);
    }
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('wasm')) {
      const ab = await res.arrayBuffer();
      return RNNoiseWasmEngine.fromWasmBytes(new Uint8Array(ab));
    }
    const data = await res.json();
    if (!data || typeof data.wasmBase64 !== 'string') {
      throw new Error('Invalid RNNoise model JSON payload');
    }
    return RNNoiseWasmEngine.fromWasmBytes(base64ToUint8Array(data.wasmBase64));
  }

  denoiseMono48k(samples48k, passes = 1) {
    const ex = this.exports;
    const n = samples48k.length;
    const numFrames = Math.ceil(n / RNNOISE_FRAME_SIZE);
    let current = new Float32Array(samples48k);
    let vadSum = 0;
    let vadCount = 0;

    const pcmPtr = ex.g(RNNOISE_FRAME_SIZE * 4);
    try {
      for (let pass = 0; pass < passes; pass++) {
        const state = ex.f(0);
        const out = new Float32Array(n);
        try {
          for (let f = 0; f < numFrames; f++) {
            const offset = f * RNNOISE_FRAME_SIZE;
            const heap = new Float32Array(this.memory.buffer, pcmPtr, RNNOISE_FRAME_SIZE);
            for (let i = 0; i < RNNOISE_FRAME_SIZE; i++) {
              const s = offset + i < n ? current[offset + i] : 0;
              heap[i] = Math.max(-1, Math.min(1, s)) * 32767.0;
            }
            const vad = ex.j(state, pcmPtr, pcmPtr);
            if (pass === 0) {
              vadSum += vad;
              vadCount++;
            }
            const outHeap = new Float32Array(this.memory.buffer, pcmPtr, RNNOISE_FRAME_SIZE);
            for (let i = 0; i < RNNOISE_FRAME_SIZE && offset + i < n; i++) {
              out[offset + i] = outHeap[i] / 32767.0;
            }
          }
        } finally {
          ex.h(state);
        }
        current = out;
      }
    } finally {
      ex.i(pcmPtr);
    }

    return {
      samples: current,
      avgVad: vadCount > 0 ? Number((vadSum / vadCount).toFixed(3)) : 0,
    };
  }
}

export function cleanAudioWithRNNoise(engine, channels, sampleRate = 48000, options = {}) {
  if (!engine) {
    throw new Error('RNNoiseWasmEngine instance is required');
  }
  if (!Array.isArray(channels) || channels.length === 0) {
    throw new Error('cleanAudioWithRNNoise requires at least one Float32Array channel');
  }

  const intensity = getIntensityProfile(options.intensity || 'medium');
  const mode = getWorkbenchMode(options.mode || 'audio-noise');
  const strength = clampStrength(options.strength ?? intensity.strength);
  const ratio = strength / 100;

  let working = channels.map((ch) => new Float32Array(ch));
  if (working.length >= 2 && mode.musicSuppress) {
    const [midL, midR] = isolateCenterVocalStereo(working[0], working[1], 0.58 + 0.32 * ratio);
    working[0] = midL;
    working[1] = midR;
  }

  // Wet/dry blend and pass count tuned by intensity + strength
  const wetMix = strength === 0 ? 0 : Math.min(1, 0.35 + 0.65 * ratio);
  const passes = intensity.id === 'studio' && strength >= 85 ? 2 : 1;
  const hpfHz = intensity.hpfHz + mode.hpfBoostHz;
  const presenceDb = (intensity.presenceGainDb + mode.presenceBoostDb) * 0.45 * ratio;

  let vadTotal = 0;
  const cleaned = working.map((raw) => {
    if (strength === 0) return new Float32Array(raw);

    // 1. Pre-condition sub-bass rumble & optional 50/60 Hz hum before neural inference
    let pre = highPassFilter(raw, sampleRate, hpfHz);
    if (mode.notchMains) {
      pre = notchFilter(pre, sampleRate, 50, 14);
      pre = notchFilter(pre, sampleRate, 60, 14);
    }

    // 2. Resample to 48 kHz -> run real RNNoise GRU neural denoising -> resample back
    const up48k = resampleAudio(pre, sampleRate, RNNOISE_SAMPLE_RATE);
    const neuralRes = engine.denoiseMono48k(up48k, passes);
    vadTotal += neuralRes.avgVad;
    let denoised = resampleAudio(neuralRes.samples, RNNOISE_SAMPLE_RATE, sampleRate);

    // Match exact source length
    if (denoised.length !== raw.length) {
      const exact = new Float32Array(raw.length);
      exact.set(denoised.subarray(0, Math.min(raw.length, denoised.length)));
      denoised = exact;
    }

    // 3. Wet/dry blend so Light retains natural room air and Studio applies full neural cleanup
    const blended = new Float32Array(raw.length);
    const dryMix = 1 - wetMix;
    for (let i = 0; i < raw.length; i++) {
      blended[i] = denoised[i] * wetMix + pre[i] * dryMix;
    }

    // 4. Gentle presence polish & -0.5 dBFS safety ceiling
    let polished = peakingEqFilter(blended, sampleRate, 3000, presenceDb, 1.15);
    let peak = 0;
    for (let i = 0; i < polished.length; i++) {
      const a = Math.abs(polished[i]);
      if (a > peak) peak = a;
    }
    const ceiling = 0.944;
    if (peak > ceiling) {
      const scale = ceiling / peak;
      for (let i = 0; i < polished.length; i++) polished[i] *= scale;
    }
    return polished;
  });

  const reductionDb = measureNoiseReductionDb(channels[0], cleaned[0], sampleRate);
  const originalFloorDb = Number(estimateNoiseFloorDb(channels[0], sampleRate).toFixed(1));
  const cleanedFloorDb = Number(estimateNoiseFloorDb(cleaned[0], sampleRate).toFixed(1));

  return {
    channels: cleaned,
    sampleRate,
    durationSec: Number((cleaned[0].length / sampleRate).toFixed(2)),
    reductionDb,
    originalFloorDb,
    cleanedFloorDb,
    avgVad: Number((vadTotal / cleaned.length).toFixed(3)),
    strength,
    intensity: intensity.id,
    mode: mode.id,
    engine: 'neural-wasm',
  };
}
