// CleanAudioTrack real built-in acoustic presets & deterministic voice+noise synthesizer
// Every preset generates an audible voice cadence paired with realistic noise,
// then processes it through the real local DSP engine so visitors hear true before/after cleanup.

import { cleanAudioChannels } from './dsp.mjs';

export const PRESET_SCENARIOS = [
  {
    id: 'podcast-fan-hum',
    name: 'Podcast Fan Hum',
    shortName: 'Podcast Fan Hum',
    mode: 'audio-noise',
    intensity: 'medium',
    strength: 78,
    durationSec: 4.5,
    noiseLabel: '60 Hz mains + desk fan broadband hum',
    caption: 'Warm podcast voice recorded near a loud desktop cooling fan and 60 Hz hum.',
  },
  {
    id: 'outdoor-wind-traffic',
    name: 'Outdoor Wind & Traffic',
    shortName: 'Outdoor Wind & Traffic',
    mode: 'video-noise',
    intensity: 'studio',
    strength: 88,
    durationSec: 4.5,
    noiseLabel: 'Low wind gusts + street traffic rumble',
    caption: 'Handheld outdoor video dialogue with heavy wind buffeting and passing cars.',
  },
  {
    id: 'cafe-vlog-music',
    name: 'Cafe Vlog Background Music',
    shortName: 'Cafe Vlog Music',
    mode: 'remove-music',
    intensity: 'studio',
    strength: 92,
    durationSec: 4.5,
    noiseLabel: 'Stereo cafe music loop + room chatter',
    caption: 'Vlog voiceover recorded over stereo background music risking Content ID flags.',
  },
  {
    id: 'room-echo-hiss',
    name: 'Room Echo & Hiss',
    shortName: 'Room Echo & Hiss',
    mode: 'voice-enhancer',
    intensity: 'medium',
    strength: 80,
    durationSec: 4.5,
    noiseLabel: 'Untreated room slapback + mic hiss',
    caption: 'Bare-wall room recording with metallic echo tails and high preamp white hiss.',
  },
];

export function getPresetById(id) {
  return PRESET_SCENARIOS.find((p) => p.id === id) || PRESET_SCENARIOS[0];
}

export function pickSurprisePreset(lastId) {
  const candidates = PRESET_SCENARIOS.filter((p) => p.id !== lastId);
  const pool = candidates.length > 0 ? candidates : PRESET_SCENARIOS;
  const idx = Math.floor(Math.random() * pool.length);
  return pool[idx];
}

// Deterministic PRNG (Mulberry32) so tests and browser presets stay 100% reproducible
function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Synthesize clear human-like speech cadence using formant-weighted harmonic syllables
function synthesizeVoiceCadence(length, sampleRate, seed) {
  const out = new Float32Array(length);
  const syllables = [
    { start: 0.45, dur: 0.34, f0: 148, f1: 520, f2: 1650 },
    { start: 0.86, dur: 0.28, f0: 162, f1: 680, f2: 1920 },
    { start: 1.24, dur: 0.44, f0: 140, f1: 480, f2: 1480 },
    { start: 2.02, dur: 0.36, f0: 156, f1: 610, f2: 1840 },
    { start: 2.46, dur: 0.32, f0: 168, f1: 730, f2: 2100 },
    { start: 2.88, dur: 0.48, f0: 136, f1: 500, f2: 1520 },
    { start: 3.55, dur: 0.42, f0: 150, f1: 590, f2: 1760 },
  ];

  const rand = createRng(seed ^ 0x4a2f);
  for (const syl of syllables) {
    const startIdx = Math.floor(syl.start * sampleRate);
    const durSamples = Math.floor(syl.dur * sampleRate);
    for (let i = 0; i < durSamples && startIdx + i < length; i++) {
      const t = i / sampleRate;
      const u = i / durSamples;
      const env = Math.sin(Math.PI * u) * (0.75 + 0.25 * Math.sin(2 * Math.PI * 3.5 * t));
      const pitch = syl.f0 * (1 + 0.04 * Math.sin(2 * Math.PI * 2.2 * t) - 0.06 * u);
      const fund = 0.42 * Math.sin(2 * Math.PI * pitch * t);
      const h2 = 0.28 * Math.sin(2 * Math.PI * pitch * 2 * t + 0.4);
      const h3 = 0.16 * Math.sin(2 * Math.PI * pitch * 3 * t + 1.1);
      const form1 = 0.26 * Math.sin(2 * Math.PI * syl.f1 * t);
      const form2 = 0.14 * Math.sin(2 * Math.PI * syl.f2 * t);
      const breath = (rand() * 2 - 1) * 0.015 * env;
      out[startIdx + i] += (fund + h2 + h3 + form1 + form2 + breath) * env * 0.62;
    }
  }
  return out;
}

export function synthesizePresetBuffers(presetId, sampleRate = 24000, overrides = {}) {
  const preset = getPresetById(presetId);
  const length = Math.floor(preset.durationSec * sampleRate);
  const seedMap = {
    'podcast-fan-hum': 1011,
    'outdoor-wind-traffic': 2022,
    'cafe-vlog-music': 3033,
    'room-echo-hiss': 4044,
  };
  const seed = seedMap[preset.id] || 1011;
  const rand = createRng(seed);

  const voice = synthesizeVoiceCadence(length, sampleRate, seed);
  const left = new Float32Array(length);
  const right = new Float32Array(length);

  let lpWind = 0;
  let pinkB0 = 0;
  let pinkB1 = 0;
  let pinkB2 = 0;

  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    const white = rand() * 2 - 1;
    // Simple 3-pole pink noise approximation
    pinkB0 = 0.997 * pinkB0 + white * 0.029;
    pinkB1 = 0.985 * pinkB1 + white * 0.032;
    pinkB2 = 0.95 * pinkB2 + white * 0.048;
    const pink = (pinkB0 + pinkB1 + pinkB2) * 0.85;

    let noiseL = 0;
    let noiseR = 0;
    let vSig = voice[i];

    if (preset.id === 'podcast-fan-hum') {
      const mains = 0.14 * Math.sin(2 * Math.PI * 60 * t) + 0.065 * Math.sin(2 * Math.PI * 120 * t);
      const fan = 0.075 * Math.sin(2 * Math.PI * 185 * t + 0.2 * Math.sin(2 * Math.PI * 2 * t)) + pink * 0.18 + white * 0.045;
      noiseL = mains + fan;
      noiseR = mains + fan * 0.96;
    } else if (preset.id === 'outdoor-wind-traffic') {
      lpWind = 0.985 * lpWind + white * 0.14;
      const gust = 0.55 + 0.45 * Math.sin(2 * Math.PI * 0.7 * t + 0.8);
      const traffic = 0.13 * Math.sin(2 * Math.PI * 78 * t) + 0.09 * Math.sin(2 * Math.PI * 112 * t);
      noiseL = lpWind * 1.45 * gust + traffic + pink * 0.16 + white * 0.05;
      noiseR = lpWind * 1.38 * gust + traffic * 0.94 + pink * 0.16 + white * 0.05;
    } else if (preset.id === 'cafe-vlog-music') {
      // Wide stereo rhythmic cafe chord accompaniment (pan-offset so Mid/Side + spectral cleaner shines)
      const beat = (t * 2) % 1;
      const chordEnv = Math.exp(-beat * 3.1);
      const chordL =
        (0.16 * Math.sin(2 * Math.PI * 110 * t) +
          0.11 * Math.sin(2 * Math.PI * 220 * t) +
          0.09 * Math.sin(2 * Math.PI * 330 * t) +
          0.06 * Math.sin(2 * Math.PI * 4950 * t) * Math.exp(-((t * 4) % 1) * 14)) *
        chordEnv;
      const chordR =
        -(
          0.16 * Math.sin(2 * Math.PI * 110 * t + 0.25) +
          0.11 * Math.sin(2 * Math.PI * 261.6 * t) +
          0.09 * Math.sin(2 * Math.PI * 392 * t)
        ) * chordEnv;
      noiseL = chordL + pink * 0.08 + white * 0.03;
      noiseR = chordR + pink * 0.08 + white * 0.03;
    } else {
      // Room Echo & Hiss: add slapback echoes + bright mic preamp hiss
      const d1 = Math.floor(0.058 * sampleRate);
      const d2 = Math.floor(0.114 * sampleRate);
      const echo = (i >= d1 ? voice[i - d1] * 0.34 : 0) + (i >= d2 ? voice[i - d2] * 0.2 : 0);
      vSig = voice[i] + echo;
      noiseL = white * 0.11 + pink * 0.1 + 0.05 * Math.sin(2 * Math.PI * 50 * t);
      noiseR = white * 0.105 + pink * 0.1 + 0.05 * Math.sin(2 * Math.PI * 50 * t);
    }

    left[i] = Math.max(-0.98, Math.min(0.98, vSig + noiseL));
    right[i] = Math.max(-0.98, Math.min(0.98, vSig + noiseR));
  }

  const intensity = overrides.intensity || preset.intensity;
  const mode = overrides.mode || preset.mode;
  const strength = overrides.strength ?? preset.strength;

  const cleanedResult = cleanAudioChannels([left, right], sampleRate, {
    intensity,
    mode,
    strength,
  });

  return {
    preset,
    sampleRate,
    durationSec: preset.durationSec,
    originalChannels: [left, right],
    cleanedChannels: cleanedResult.channels,
    cleanVoiceReference: voice,
    reductionDb: cleanedResult.reductionDb,
    originalFloorDb: cleanedResult.originalFloorDb,
    cleanedFloorDb: cleanedResult.cleanedFloorDb,
    strength: cleanedResult.strength,
    intensity: cleanedResult.intensity,
    mode: cleanedResult.mode,
  };
}
