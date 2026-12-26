# Browser Audio Noise Removal Benchmarks Dataset (CC BY 4.0)

- **Canonical Data Page:** https://cleanaudiotrack.com/benchmarks
- **Open-Source Reproducible Engine:** https://github.com/hongcsd/browser-audio-denoise
- **Measured Date:** 2026-12-26
- **License:** Creative Commons Attribution 4.0 International (CC BY 4.0)

## Dataset Summary

This open benchmark dataset measures browser-local audio noise removal performance comparing **Xiph.org RNNoise 48 kHz GRU (WebAssembly, 110 KB)** against **Quick DSP (512-point radix-2 FFT STFT spectral subtraction)** across four deterministic stereo acoustic scenes (`Podcast Fan Hum`, `Outdoor Wind & Traffic`, `Cafe Vlog Background Music`, and `Room Echo & Hiss`), three intensity presets (`light` 45%, `medium` 72%, `studio` 92%), and 48 kHz stereo throughput/memory footprints (10 s, 30 s, and 60 s).

## Files Included

1. **`browser-audio-denoise-benchmarks-2026-12.csv`** (24 rows):
   - Full `4 scenes × 3 intensities × 2 local engines` matrix measuring original noise floor (dB), cleaned noise floor (dB), net floor cut (dB), average RNNoise Voice Activity Detection (`avg_vad`), elapsed runtime (ms), and real-time speed factor.
2. **`browser-audio-denoise-throughput-2026-12.csv`** (6 rows):
   - 48 kHz stereo Medium-preset processing speed (`10s`, `30s`, `60s`), decoded 32-bit Float PCM RAM footprint (`decoded_float32_mb`), and uncompressed 16-bit PCM WAV export size (`wav16_export_mb`).

## Measurement Methodology

- **Noise Floor Estimation:** Audio is segmented into 20 ms RMS frames; the quietest 25% of frames are averaged in dB before and after cleaning on the exact same signal. Output peaks are capped at `-0.5 dBFS`.
- **Reproducibility:** All rows are deterministically generated with fixed PRNG seeds via `node scripts/generate-benchmarks.mjs` (or `npm run bench` in `hongcsd/browser-audio-denoise`).
- **Honest Scope:** Synthetic deterministic scenes ensure 100% repeatability across machines and do not replace subjective MOS listening tests on real-world recordings. Higher raw floor attenuation (e.g., aggressive Quick DSP gating) does not automatically imply superior voice naturalness—RNNoise GRU preserves non-stationary speech harmonics better at moderate settings.
