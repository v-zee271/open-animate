# Voice tooling (local, offline at render time)

Local voiceover pipeline built on **Kokoro-82M** (TTS) + **Parakeet TDT 0.6B int8** (word timings) + **ffmpeg** (resampling, ducking, loudness, mux). Network is only needed once, to install the packages and models.

| Piece | Package / model | License | Notes |
|---|---|---|---|
| TTS | `kokoro-onnx` 0.7.0 + `kokoro-v1.0.onnx` (325 MB) + `voices-v1.0.bin` (28 MB) | Apache 2.0 | 54 fixed voices, 24 kHz mono output, CPU fast |
| Word timings | `sherpa-onnx` 2.0.4 + `sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8` | Apache 2.0 (model), Apache 2.0 (sherpa-onnx) | English, word start/end seconds |
| Mixing / mux | `ffmpeg` / `ffprobe` (on PATH) | — | sidechain ducking, `loudnorm`, AAC 192k, video stream copy |

## Runtime

- Python 3.12 venv at `.opencode\_vendor\claude-animation-skills\kit\.venv`, created by `kit\setup-voice.ps1` (pinned to `py -3.12` because `py -3` resolves to Python 3.15 here, which has no wheels for these packages).
- Models in `.opencode\_vendor\claude-animation-skills\kit\models` (also downloaded by `kit\setup-voice.ps1`):
  - `kokoro-v1.0.onnx`, `voices-v1.0.bin` (github `thewh1teagle/kokoro-onnx` release `model-files-v1.0`)
  - `sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8\` (k2-fsa/sherpa-onnx `asr-models`)
- `voice.mjs` looks for the venv Python at `kit\.venv\Scripts\python.exe`; override with `VOICE_PYTHON=/path/to/python`.
- No npm dependencies (Node 26 built-ins only).

## Commands

Run from the repo root (or `tools\voice`):

```powershell
# list the 54 Kokoro voices grouped by language/gender
node tools\voice\voice.mjs voices [--json]

# render a script (JSON list of sentences, or {"lines":[...]}) to <script dir>\audio
# writes line_NN.wav, lines.json, vo.wav, vo.json, say.json; --align adds vo.words.json
node tools\voice\voice.mjs say --script output\smoke-graph\voice\script.json `
  --voice am_michael --speed 1.12 --out output\smoke-graph\voice\audio --align

# word timings only (Parakeet via kit\words.py): writes <audio>.words.json
node tools\voice\voice.mjs align --audio output\smoke-graph\voice\audio\vo.wav --script output\smoke-graph\voice\script.json

# voice over a music/SFX bed with sidechain ducking -> 48 kHz 24-bit stereo WAV + .mix.json
node tools\voice\voice.mjs mix --bed output\smoke-graph\audio\mix.wav `
  --voice output\smoke-graph\voice\audio\vo.wav --out output\smoke-graph\audio\voiced-mix.wav `
  --start 0.4 --duration 10

# fade + loudnorm + mux (reuses the audio tool; video stream copied untouched)
node tools\audio\mux.mjs --cue output\smoke-graph\graph-10s.audio.json `
  --video output\smoke-graph\graph-10s.graph.mp4 --audio output\smoke-graph\audio\voiced-mix.wav `
  --out output\smoke-graph\graph-10s-voice.mp4
```

### `say` options

| Option | Default | Meaning |
|---|---|---|
| `--script` | required | JSON list of lines or `{"lines": [...]}` |
| `--voice` | `am_michael` | Any of the 54 Kokoro ids (`af_*`, `am_*`, `bf_*`, `bm_*`, `ef_*`, `em_*`, `ff_*`, `hf_*`, `hm_*`, `if_*`, `im_*`, `jf_*`, `jm_*`, `pf_*`, `pm_*`, `zf_*`, `zm_*`) |
| `--speed` | `1.12` | Kokoro speed factor |
| `--lang` | `en-us` | Kokoro language code (e.g. `en-gb`, `es`, `fr-fr`, `ja`, `zh-cn`) |
| `--out` | `<script dir>\audio` | Output directory |
| `--gap` | `0.12` | Silence between lines (seconds); an extra 0.12 s is added after line 1 and after `?`/`!` |
| `--align` | off | Also run Parakeet alignment and write `vo.words.json` |

Voice output is native 24 kHz mono 16-bit (`vo.wav`), matching the animation kit. `mix` resamples to 48 kHz stereo.

### `mix` options (ffmpeg filter chain)

`[bed]` is gained (`--bed-gain-db`, default `-3`), `[voice]` is delayed by `--start` seconds (default `0.45`), then `sidechaincompress` ducks the bed using the voice as sidechain, both are summed (`amix normalize=0`) and limited at `--limit` (default `0.97`) to prevent clipping.

| Option | Default | Meaning |
|---|---|---|
| `--bed`, `--voice`, `--out` | required | 48 kHz bed WAV, voice WAV, output WAV |
| `--duration` | bed duration | Output length in seconds |
| `--start` | `0.45` | Voice start time in the timeline |
| `--voice-gain-db` | `0` | Voice gain |
| `--bed-gain-db` | `-3` | Bed gain before ducking |
| `--duck-threshold` | `0.02` | Sidechain threshold (linear, 0.02 ≈ -34 dBFS) |
| `--duck-ratio` | `6` | Compression ratio while the voice speaks |
| `--duck-attack` / `--duck-release` | `20` / `350` ms | Ducking envelope |
| `--duck-knee` | `4` | Soft knee |
| `--limit` | `0.97` | Output limiter ceiling |

On the graph test this yields about -5 to -9 dB of extra bed reduction while the voice speaks, and restores the bed right after the voice ends. Lower `--duck-threshold` or raise `--duck-ratio` for deeper ducking; raise `--duck-release` for a slower recovery.

## Files

| File | Purpose |
|---|---|
| `voice.mjs` | Node CLI: `voices`, `say`, `align`, `mix` |
| `tts_kokoro.py` | Kokoro renderer (per-line WAVs, `lines.json`, `vo.wav`, `vo.json`; `--list-voices`) |
| `package.json` | npm script aliases (`voices`, `say`, `align`, `mix`) |
| `README.md` | This file |

The aligner is the kit's own `.opencode\_vendor\claude-animation-skills\kit\words.py`; `say --align` and `align` call it with the venv Python and flatten `{"lines": [...]}` scripts to a temporary list because `words.py` expects a JSON list or plain text.

## Adding more voices later

Voices are currently the 54 fixed Kokoro embeddings. To add a cloning engine (e.g. Pocket TTS) or another engine, add an adapter that produces the same output shape (`vo.wav` + `lines.json`) and a voice-catalog entry; `mix` and the audio `mux` step do not care which engine rendered the voice. The alignment step also works on any voiceover WAV, including a human recording.

## Gotchas

- Kokoro ONNX loads in ~1-2 s per `say` call; rendering a 6 s clip takes a few seconds on CPU.
- `espeakng-loader` data path is copied to a short temp path if the install path exceeds 100 chars (not needed here: 83 chars), same workaround as the skill's `tts_kokoro.py`.
- `mux.mjs --loudnorm` normalizes the combined voice+music mix to -14 LUFS / -1.5 dBTP, so stem gains in `mix` are relative balance, not final loudness.
- The Parakeet timestamp for the first word can read slightly earlier than the actual voice start (frame-quantized); use `--start` from the mix settings, not the ASR time, for sync.
