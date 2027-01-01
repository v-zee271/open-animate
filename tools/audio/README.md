# tools/audio

Fully local procedural music + SFX pipeline for the vidgen animation skills.
No network access at render time; no global installs.

- **Tone.js** (`tone@15.1.22`, MIT) — synthesized music and tonal SFX, rendered offline.
- **node-web-audio-api** (`2.3.0`, BSD-3-Clause) — native `OfflineAudioContext` that Tone renders into.
- **jsfxr** (`1.4.1`, Unlicense) — optional retro 8/16-bit SFX.
- **ffmpeg / ffprobe** — fades, two-pass loudness normalization, and muxing onto video (video stream copied).

## Quick start

Run from the repo root (or `tools\audio` with adjusted paths):

```powershell
# 1) Cue sheet -> music.wav + sfx.wav + mix.wav (+ render.json)  [48 kHz, 24-bit stereo PCM]
node tools\audio\render.mjs output\smoke-graph\graph-10s.audio.json --out output\smoke-graph\audio

# 2) Fade + loudnorm (-14 LUFS / -1.5 dBTP) + mux, video copied untouched
node tools\audio\mux.mjs --cue output\smoke-graph\graph-10s.audio.json `
  --video output\smoke-graph\graph-10s.graph.mp4 `
  --audio output\smoke-graph\audio\mix.wav `
  --out   output\smoke-graph\graph-10s-sound.mp4
```

Outputs:

- `music.wav`, `sfx.wav`, `mix.wav` — same length as `cue.duration`, stereo, deterministic for a given cue sheet + seed.
- `render.json` — peak / RMS / per-section stats, whether the mix was safety-scaled down, mux settings.
- `<out>.mux.json` — per-stream info, measured loudness before/after, pass/fail checks.

`npm run smoke`, `npm run render -- <cue.json>`, and `npm run mux -- ...` are equivalent from inside `tools\audio`.

## Cue sheet (`<name>.audio.json`)

```jsonc
{
  "title": "graph-10s",
  "duration": 10.0,          // seconds; audio length == video length
  "sampleRate": 48000,
  "seed": 20261231,          // seeds Math.random before Tone/jsxfr load -> deterministic output
  "music": {                 // or false to disable music
    "style": "uplift",       // only built-in style for now (see music.mjs STYLES)
    "bpm": 100,              // optional override (default 100)
    "gainDb": 7,             // stem gain applied after rendering
    "progression": []        // optional: override the 4-chord loop ({pad, arp, arpStepBeats, bass}[])
  },
  "sfx": {
    "gainDb": 7,
    "cues": [ /* see below */ ]
  },
  "mux": {                   // optional defaults for mux.mjs
    "fadeIn": 0.15,
    "fadeOut": 0.9,
    "lufs": -14,
    "truePeak": -1.5,
    "lra": 7,
    "bitrate": "192k"
  }
}
```

### SFX cue types

| type | fields (defaults) | behavior |
| --- | --- | --- |
| `tickRun` | `start` (0), `end` (duration), `count` (10), `freqStart` (C6), `freqEnd` (C7), `panStart` (-0.55), `panEnd` (0.55), `gainDb` (-18), `velocity` (0.8) | `count` short sine ticks evenly spaced from `start` to `end`, pitch and pan sweeping start→end; pair with a draw/rise animation or a counting number. |
| `chime` | `at` (0), `notes` (["G5","C6","E6","G6"]), `spread` (0.085), `gainDb` (-8), `velocity` (0.62), `noteDuration` (1.5) | FM bell arpeggio through a FeedbackDelay; place `at` on the landing/hit time. |
| `whoosh` | `start` (0), `end` (start+0.7), `freqStart` (350), `freqEnd` (5000), `gainDb` (-16) | Pink-noise bandpass sweep swelling toward `end`; good for transitions into a landing. |
| `thump` | `at` (0), `note` (C2), `gainDb` (-13), `velocity` (0.8) | Low membrane hit for emphasis on the same beat as a `chime`. |
| `jsfxr` | `at` (0), `preset` ("pickupCoin") or `sound`, `soundVol` (0.25), `sampleRate` (44100), `sampleSize` (8), `gainDb` (-12), `pan` (0) | Retro 8/16-bit blip rendered with jsfxr (seeded); resampled and panned into the SFX stem. |

All SFX cues within one render are mixed into `sfx.wav`; Tone cues and jsfxr cues share the stem.

## Module layout

| file | purpose |
| --- | --- |
| `render.mjs` | CLI: load cue, render music + SFX stems, mix, write WAVs and `render.json`. |
| `mux.mjs` | CLI: probe inputs, measure faded audio with `loudnorm`, second pass applies fades + loudnorm + `aresample=48000`, encode AAC at 192 kHz stereo, `-c:v copy`, `-shortest`, `+faststart`; writes `<out>.mux.json` and fails on stream/duration mismatch. |
| `engine.mjs` | `renderTone()` — builds `new Tone.OfflineContext(native OfflineAudioContext)`, sets it as Tone's context, runs the builder, returns channel `Float32Array`s. |
| `music.mjs` | `STYLES.uplift` arrangement: fat-saw pad, triangle arp through PingPongDelay, triangle bass, membrane kick (C2), white-noise shaker from bar 2; `renderMusic(cue, {duration, sampleRate})`. |
| `sfx.mjs` | Tone SFX cue builders + jsfxr bridge; `renderSfx(cue, {duration, sampleRate, seed})`. |
| `dsp.mjs` | dB/gain helpers, peak/RMS, stereo sum, stem scaling, section RMS. |
| `wav.mjs` | 16/24-bit PCM WAV encoder (RIFF, interleaved stereo). |
| `notes.mjs` | Note name → MIDI → frequency. |
| `random.mjs` | Seeded `Math.random` (mulberry32-style) used for deterministic noise buffers and jsfxr. |
| `smoke-offline.mjs` | Standalone Tone.js + node-web-audio-api smoke test (`npm run smoke`). |
| `test-tone.mjs` | Writes a plain 5 s 440 Hz tone (-12 dBFS peak) to `output\audio-test\` in several formats (16/24-bit WAV, MP3, M4A, Ogg, MP4) for playback troubleshooting (`npm run tone`). |

## Troubleshooting: "I can't hear anything"

The WAVs and muxed MP4s are verified to contain audio with ffmpeg (`astats`, `volumedetect`, `ebur128`). If they are silent on this machine, check the Windows playback route first:

- In a remote/streaming session the default playback endpoint is the virtual **Remote Audio** device (device id `{3.0.0.00000002}.{...}`), which only produces sound if the remote client is configured to play redirected audio.
- Real endpoints on this machine are `4 - SAMSUNG` (AMD HDMI) and `Digital Output`; pick the one connected to actual speakers/TV via the taskbar speaker icon → sound output.
- Quick test pack: `node tools\audio\test-tone.mjs` → `output\audio-test\tone-5s-16bit-44k.wav` (most compatible), `tone-5s-24bit-48k.wav` (pipeline format), `tone-5s.mp3`, `tone-5s.m4a`, `tone-5s.ogg`, `tone-5s.mp4` (test-pattern video + AAC).

## Gotchas (learned the hard way)

- **Do not use `Tone.Offline()`.** It goes through `standardized-audio-context` and crashes in `node-web-audio-api` with `The same native value cannot be borrowed mutably while another borrow is active`. Use the `Tone.OfflineContext(native)` pattern in `engine.mjs`.
- **Tone `Reverb` is unusable** in this setup: its constructor internally calls `Tone.Offline()` to generate the impulse response. `Tone.Freeverb` throws `AudioWorkletNode only works in a secure context`. Use `Tone.PingPongDelay` / `Tone.FeedbackDelay` for space instead.
- `Math.random` must be seeded **before** Tone/jsxfr are imported so Tone's lazily created static noise buffers are deterministic; `render.mjs` does `seedGlobalRandom(seed)` then dynamic-imports the renderers.
- The seed yields identical output across runs: SHA-256 of all three WAVs matched between two independent renders of the graph cue.
- Music/SFX stem gains in the cue are pre-mux; final loudness is set once by `loudnorm` in `mux.mjs`, so stems stay under 0 dBFS (the generator safety-scales the mix if raw peak > 0.98).
- Audio cues live next to the video as `<name>.audio.json`; e.g. `output\smoke-graph\graph-10s.audio.json` targets the 10 s `graph` render (line draw 0.3→2.85 s, landing at 3.0 s, hold to 10 s).
