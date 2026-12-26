# Third-Party Open-Source Licenses

CleanAudioTrack hosts and executes the following commercially-permissive open-source audio neural model locally inside the user's browser:

## `@jitsi/rnnoise-wasm` (v0.2.1)
- **License:** Apache-2.0
- **Source:** https://github.com/jitsi/rnnoise-wasm
- **Usage:** Compiled WebAssembly build of Xiph.org RNNoise (`assets/rnnoise.wasm` packaged as `assets/rnnoise-model.json` and served same-origin at `/_a/rnnoise-model.54002420e4.json`).

## Xiph.org RNNoise
- **License:** BSD-3-Clause
- **Source:** https://github.com/xiph/rnnoise
- **Usage:** Recurrent neural network (GRU) real-time speech noise suppression at 48 kHz (480-sample frames).
