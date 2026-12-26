// CleanAudioTrack pure browser-local DSP engine
// Implements real radix-2 FFT spectral subtraction, Butterworth HPF, mains hum notch,
// Mid/Side center-vocal isolation, broadcast presence EQ, dynamic gate, and peak limiter.

export const INTENSITY_PROFILES = {
  light: {
    id: 'light',
    label: 'Light',
    strength: 45,
    oversubtract: 1.35,
    spectralFloor: 0.22,
    hpfHz: 70,
    gateThresholdDb: -54,
    gateAttenuation: 0.45,
    presenceGainDb: 1.4,
    note: 'Preserves room ambience while trimming light hum and fan hiss.',
  },
  medium: {
    id: 'medium',
    label: 'Medium',
    strength: 72,
    oversubtract: 2.15,
    spectralFloor: 0.11,
    hpfHz: 90,
    gateThresholdDb: -46,
    gateAttenuation: 0.22,
    presenceGainDb: 2.4,
    note: 'Balanced daily voice cleanup for podcasts, meetings, and video narration.',
  },
  studio: {
    id: 'studio',
    label: 'Studio',
    strength: 92,
    oversubtract: 3.1,
    spectralFloor: 0.055,
    hpfHz: 110,
    gateThresholdDb: -40,
    gateAttenuation: 0.1,
    presenceGainDb: 3.2,
    note: 'Maximum local noise attenuation for heavy fans, outdoor wind, and echo.',
  },
};

export const WORKBENCH_MODES = {
  'audio-noise': {
    id: 'audio-noise',
    label: 'Noise Remover',
    shortLabel: 'Noise',
    defaultPreset: 'podcast-fan-hum',
    defaultIntensity: 'medium',
    hpfBoostHz: 0,
    notchMains: true,
    musicSuppress: false,
    deReverbFactor: 0.0,
    presenceBoostDb: 0.0,
    summary: 'Removes steady fan hum, AC rumble, traffic, and microphone hiss locally.',
  },
  'video-noise': {
    id: 'video-noise',
    label: 'Video Noise',
    shortLabel: 'Video',
    defaultPreset: 'outdoor-wind-traffic',
    defaultIntensity: 'studio',
    hpfBoostHz: 25,
    notchMains: true,
    musicSuppress: false,
    deReverbFactor: 0.15,
    presenceBoostDb: 0.5,
    summary: 'Extracts audio from MP4/MOV locally to clean wind, street, and camera noise.',
  },
  'remove-music': {
    id: 'remove-music',
    label: 'Remove Music',
    shortLabel: 'Music',
    defaultPreset: 'cafe-vlog-music',
    defaultIntensity: 'studio',
    hpfBoostHz: 40,
    notchMains: false,
    musicSuppress: true,
    deReverbFactor: 0.1,
    presenceBoostDb: 1.2,
    summary: 'Suppresses background music and isolates center voice for dialogue clarity.',
  },
  'vocal-remover': {
    id: 'vocal-remover',
    label: 'Vocal Isolation',
    shortLabel: 'Vocals',
    defaultPreset: 'cafe-vlog-music',
    defaultIntensity: 'studio',
    hpfBoostHz: 45,
    notchMains: false,
    musicSuppress: true,
    deReverbFactor: 0.05,
    presenceBoostDb: 1.5,
    summary: 'Focuses speech harmonics and attenuates backing accompaniment locally.',
  },
  'voice-enhancer': {
    id: 'voice-enhancer',
    label: 'Voice Enhancer',
    shortLabel: 'Enhance',
    defaultPreset: 'room-echo-hiss',
    defaultIntensity: 'medium',
    hpfBoostHz: 15,
    notchMains: true,
    musicSuppress: false,
    deReverbFactor: 0.35,
    presenceBoostDb: 2.0,
    summary: 'Reduces room echo, tightens speech clarity, and balances vocal presence.',
  },
};

export function getIntensityProfile(id) {
  return INTENSITY_PROFILES[id] || INTENSITY_PROFILES.medium;
}

export function getWorkbenchMode(id) {
  return WORKBENCH_MODES[id] || WORKBENCH_MODES['audio-noise'];
}

export function clampStrength(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 72;
  return Math.max(0, Math.min(100, Math.round(n)));
}

export function computeRms(samples, start = 0, end = samples.length) {
  const s = Math.max(0, start);
  const e = Math.min(samples.length, end);
  if (e <= s) return 0;
  let sum = 0;
  for (let i = s; i < e; i++) {
    const v = samples[i];
    sum += v * v;
  }
  return Math.sqrt(sum / (e - s));
}

export function linearToDb(value, floorDb = -96) {
  if (!Number.isFinite(value) || value <= 1e-6) return floorDb;
  return Math.max(floorDb, 20 * Math.log10(value));
}

export function estimateNoiseFloorDb(samples, sampleRate = 24000) {
  if (!samples || samples.length === 0) return -96;
  const frameSize = Math.max(128, Math.floor(sampleRate * 0.025));
  const energies = [];
  for (let i = 0; i + frameSize <= samples.length; i += frameSize) {
    energies.push(computeRms(samples, i, i + frameSize));
  }
  if (energies.length === 0) return linearToDb(computeRms(samples));
  energies.sort((a, b) => a - b);
  const pIndex = Math.max(0, Math.floor(energies.length * 0.15));
  return linearToDb(energies[pIndex]);
}

export function measureNoiseReductionDb(originalSamples, cleanedSamples, sampleRate = 24000) {
  const origFloor = estimateNoiseFloorDb(originalSamples, sampleRate);
  const cleanFloor = estimateNoiseFloorDb(cleanedSamples, sampleRate);
  const diff = cleanFloor - origFloor;
  return Number(diff.toFixed(1));
}

export function computeWaveformPeaks(samples, buckets = 140) {
  const out = new Float32Array(buckets);
  if (!samples || samples.length === 0 || buckets <= 0) return out;
  const step = samples.length / buckets;
  for (let b = 0; b < buckets; b++) {
    const start = Math.floor(b * step);
    const end = Math.min(samples.length, Math.max(start + 1, Math.floor((b + 1) * step)));
    let peak = 0;
    for (let i = start; i < end; i++) {
      const a = Math.abs(samples[i]);
      if (a > peak) peak = a;
    }
    out[b] = Math.min(1, peak);
  }
  return out;
}

// In-place iterative radix-2 Cooley-Tukey FFT
export function fftRadix2(re, im, inverse = false) {
  const n = re.length;
  if ((n & (n - 1)) !== 0) {
    throw new Error('FFT length must be a power of 2');
  }

  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const angle = ((inverse ? 2 : -2) * Math.PI) / len;
    const wLenRe = Math.cos(angle);
    const wLenIm = Math.sin(angle);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nextRe;
      }
    }
  }

  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

function applyBiquad(input, b0, b1, b2, a1, a2) {
  const out = new Float32Array(input.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < input.length; i++) {
    const x0 = input[i];
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    out[i] = y0;
    x2 = x1;
    x1 = x0;
    y2 = y2 === 0 ? 0 : y1;
    y2 = y1;
    y1 = y0;
  }
  return out;
}

export function highPassFilter(input, sampleRate, cutoffHz = 85, q = 0.7071) {
  const safeCutoff = Math.min(cutoffHz, sampleRate * 0.42);
  const w0 = (2 * Math.PI * safeCutoff) / sampleRate;
  const cosW = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  return applyBiquad(
    input,
    (1 + cosW) / 2 / a0,
    -(1 + cosW) / a0,
    (1 + cosW) / 2 / a0,
    (-2 * cosW) / a0,
    (1 - alpha) / a0
  );
}

export function notchFilter(input, sampleRate, freqHz, q = 14) {
  if (freqHz >= sampleRate * 0.45 || freqHz <= 10) return input;
  const w0 = (2 * Math.PI * freqHz) / sampleRate;
  const cosW = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  return applyBiquad(input, 1 / a0, (-2 * cosW) / a0, 1 / a0, (-2 * cosW) / a0, (1 - alpha) / a0);
}

export function peakingEqFilter(input, sampleRate, freqHz = 3000, gainDb = 2.2, q = 1.1) {
  if (Math.abs(gainDb) < 0.05 || freqHz >= sampleRate * 0.45) return input;
  const a = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * freqHz) / sampleRate;
  const cosW = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha / a;
  return applyBiquad(
    input,
    (1 + alpha * a) / a0,
    (-2 * cosW) / a0,
    (1 - alpha * a) / a0,
    (-2 * cosW) / a0,
    (1 - alpha / a) / a0
  );
}

function createHannWindow(size) {
  const win = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (size - 1)));
  }
  return win;
}

// STFT Spectral Subtraction + Speech-Band Shaping
function spectralCleanChannel(samples, sampleRate, config) {
  const n = samples.length;
  const fftSize = 512;
  const hop = fftSize >> 1;
  const halfBins = (fftSize >> 1) + 1;
  const win = createHannWindow(fftSize);
  const numFrames = Math.max(1, Math.ceil((n - fftSize) / hop) + 1);

  const frameMags = new Array(numFrames);
  const frameEnergies = new Float32Array(numFrames);
  const re = new Float32Array(fftSize);
  const im = new Float32Array(fftSize);

  for (let f = 0; f < numFrames; f++) {
    const offset = f * hop;
    re.fill(0);
    im.fill(0);
    let e = 0;
    for (let i = 0; i < fftSize; i++) {
      const s = offset + i < n ? samples[offset + i] * win[i] : 0;
      re[i] = s;
      e += s * s;
    }
    frameEnergies[f] = e / fftSize;
    fftRadix2(re, im, false);
    const mag = new Float32Array(halfBins);
    for (let k = 0; k < halfBins; k++) {
      mag[k] = Math.hypot(re[k], im[k]);
    }
    frameMags[f] = mag;
  }

  // Estimate broadband noise floor spectrum from lowest-energy 18% of frames
  const frameOrder = Array.from({ length: numFrames }, (_, idx) => idx);
  frameOrder.sort((a, b) => frameEnergies[a] - frameEnergies[b]);
  const noiseCount = Math.max(2, Math.min(numFrames, Math.ceil(numFrames * 0.18)));
  const noiseProfile = new Float32Array(halfBins);
  for (let i = 0; i < noiseCount; i++) {
    const mag = frameMags[frameOrder[i]];
    for (let k = 0; k < halfBins; k++) {
      noiseProfile[k] += mag[k];
    }
  }
  for (let k = 0; k < halfBins; k++) {
    noiseProfile[k] /= noiseCount;
  }

  const out = new Float32Array(n);
  const norm = new Float32Array(n);
  const prevGain = new Float32Array(halfBins);
  prevGain.fill(1);

  const binHz = sampleRate / fftSize;
  const alpha = config.oversubtract;
  const beta = config.spectralFloor;
  const musicSuppress = Boolean(config.musicSuppress);
  const deReverb = config.deReverbFactor || 0;
  const prevMag = new Float32Array(halfBins);

  for (let f = 0; f < numFrames; f++) {
    const offset = f * hop;
    re.fill(0);
    im.fill(0);
    for (let i = 0; i < fftSize; i++) {
      re[i] = offset + i < n ? samples[offset + i] * win[i] : 0;
    }
    fftRadix2(re, im, false);

    for (let k = 0; k < halfBins; k++) {
      const mag = Math.hypot(re[k], im[k]);
      const freq = k * binHz;
      let noiseEst = noiseProfile[k] * alpha;

      // Extra attenuation on non-speech sub-bass & extreme hiss bands
      if (freq < 120) noiseEst *= 1.35;
      else if (freq > 5200) noiseEst *= 1.25;

      // Background music / accompaniment suppression attenuates low bass & high cymbal beds
      let bandScale = 1.0;
      if (musicSuppress) {
        if (freq < 210) bandScale = 0.25;
        else if (freq > 4400) bandScale = 0.42;
        else if (freq >= 300 && freq <= 3400) bandScale = 1.08;
      }

      // Mild de-reverb: damp decaying tail energy that lingers below previous frame
      let reverbPenalty = 0;
      if (deReverb > 0 && mag < prevMag[k] * 0.85) {
        reverbPenalty = prevMag[k] * deReverb * 0.32;
      }
      prevMag[k] = 0.65 * prevMag[k] + 0.35 * mag;

      const cleanMag = Math.max(beta * mag, mag - noiseEst - reverbPenalty);
      const rawGain = mag > 1e-7 ? (cleanMag / mag) * bandScale : beta;
      const smoothGain = 0.58 * prevGain[k] + 0.42 * Math.min(1.12, Math.max(beta, rawGain));
      prevGain[k] = smoothGain;

      re[k] *= smoothGain;
      im[k] *= smoothGain;
      if (k > 0 && k < halfBins - 1) {
        re[fftSize - k] *= smoothGain;
        im[fftSize - k] *= smoothGain;
      }
    }

    fftRadix2(re, im, true);
    for (let i = 0; i < fftSize && offset + i < n; i++) {
      const w = win[i];
      out[offset + i] += re[i] * w;
      norm[offset + i] += w * w;
    }
  }

  for (let i = 0; i < n; i++) {
    if (norm[i] > 1e-6) {
      out[i] /= norm[i];
    }
  }
  return out;
}

// Soft-knee dynamic noise gate + peak safety limiter (-0.5 dBFS)
function applyGateAndLimiter(samples, sampleRate, thresholdDb, minGain) {
  const n = samples.length;
  const out = new Float32Array(n);
  const attack = Math.exp(-1 / Math.max(1, sampleRate * 0.008));
  const release = Math.exp(-1 / Math.max(1, sampleRate * 0.085));
  const thresholdLin = Math.pow(10, thresholdDb / 20);
  let env = 0;
  let gateGain = 1;
  let peak = 0;

  for (let i = 0; i < n; i++) {
    const abs = Math.abs(samples[i]);
    env = abs > env ? attack * env + (1 - attack) * abs : release * env + (1 - release) * abs;
    const targetGain = env >= thresholdLin ? 1.0 : Math.max(minGain, env / (thresholdLin + 1e-7));
    gateGain = 0.92 * gateGain + 0.08 * targetGain;
    const v = samples[i] * gateGain;
    out[i] = v;
    const av = Math.abs(v);
    if (av > peak) peak = av;
  }

  const ceiling = 0.944; // -0.5 dBFS
  if (peak > ceiling) {
    const scale = ceiling / peak;
    for (let i = 0; i < n; i++) {
      out[i] *= scale;
    }
  }
  return out;
}

export function isolateCenterVocalStereo(left, right, sideSuppression = 0.82) {
  const len = Math.min(left.length, right.length);
  const outL = new Float32Array(len);
  const outR = new Float32Array(len);
  const sideKeep = Math.max(0.05, 1 - sideSuppression);
  for (let i = 0; i < len; i++) {
    const mid = 0.5 * (left[i] + right[i]);
    const side = 0.5 * (left[i] - right[i]) * sideKeep;
    outL[i] = mid + side;
    outR[i] = mid - side;
  }
  return [outL, outR];
}

export function cleanAudioChannels(channels, sampleRate = 24000, options = {}) {
  if (!Array.isArray(channels) || channels.length === 0) {
    throw new Error('cleanAudioChannels requires at least one Float32Array channel');
  }

  const intensity = getIntensityProfile(options.intensity || 'medium');
  const mode = getWorkbenchMode(options.mode || 'audio-noise');
  const strength = clampStrength(options.strength ?? intensity.strength);
  const strengthRatio = strength / 100;

  // Blend strength smoothly with intensity profile
  const effectiveConfig = {
    oversubtract: 0.7 + intensity.oversubtract * (0.45 + 0.75 * strengthRatio),
    spectralFloor: Math.max(0.035, intensity.spectralFloor * (1.35 - 0.7 * strengthRatio)),
    hpfHz: intensity.hpfHz + mode.hpfBoostHz,
    notchMains: mode.notchMains,
    musicSuppress: mode.musicSuppress,
    deReverbFactor: mode.deReverbFactor * (0.5 + 0.5 * strengthRatio),
    presenceGainDb: (intensity.presenceGainDb + mode.presenceBoostDb) * (0.4 + 0.6 * strengthRatio),
    gateThresholdDb: intensity.gateThresholdDb - (1 - strengthRatio) * 8,
    gateAttenuation: Math.min(0.85, intensity.gateAttenuation + (1 - strengthRatio) * 0.45),
  };

  let working = channels.map((ch) => new Float32Array(ch));

  // If stereo & music/vocal mode, apply Mid/Side center vocal isolation first
  if (working.length >= 2 && effectiveConfig.musicSuppress) {
    const [midL, midR] = isolateCenterVocalStereo(working[0], working[1], 0.55 + 0.35 * strengthRatio);
    working[0] = midL;
    working[1] = midR;
  }

  const cleaned = working.map((raw) => {
    if (strength === 0) return new Float32Array(raw);

    // 1. Remove DC offset
    let mean = 0;
    for (let i = 0; i < raw.length; i++) mean += raw[i];
    mean /= Math.max(1, raw.length);
    const centered = new Float32Array(raw.length);
    for (let i = 0; i < raw.length; i++) centered[i] = raw[i] - mean;

    // 2. High-pass filter for wind/rumble
    let sig = highPassFilter(centered, sampleRate, effectiveConfig.hpfHz);

    // 3. Mains hum notch filters (50 Hz, 60 Hz, 120 Hz)
    if (effectiveConfig.notchMains) {
      sig = notchFilter(sig, sampleRate, 50, 14);
      sig = notchFilter(sig, sampleRate, 60, 14);
      sig = notchFilter(sig, sampleRate, 120, 16);
    }

    // 4. STFT Spectral Subtraction + speech focus
    sig = spectralCleanChannel(sig, sampleRate, effectiveConfig);

    // 5. Broadcast vocal presence EQ (+dB around 3 kHz)
    sig = peakingEqFilter(sig, sampleRate, 3000, effectiveConfig.presenceGainDb, 1.15);

    // 6. Soft-knee dynamic noise gate & peak limiter
    sig = applyGateAndLimiter(sig, sampleRate, effectiveConfig.gateThresholdDb, effectiveConfig.gateAttenuation);

    return sig;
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
    strength,
    intensity: intensity.id,
    mode: mode.id,
  };
}
