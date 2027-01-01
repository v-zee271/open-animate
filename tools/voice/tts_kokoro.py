#!/usr/bin/env python3
"""Kokoro-82M voiceover renderer for tools/voice.

Reads a script (JSON list of sentences, or {"lines": [...]}) and writes:
  <out>/line_NN.wav   one WAV per script line (24 kHz mono, 16-bit)
  <out>/lines.json    [{i, text, start, dur, file}]
  <out>/vo.wav        concatenated voiceover with natural gaps (24 kHz mono)
  <out>/vo.json       voice, speed, language, sampleRate, duration, lines

Run through the project-local kit venv (created by kit/setup-voice.ps1):
  kit\\.venv\\Scripts\\python.exe tools\\voice\\tts_kokoro.py --script script.json --voice am_michael --out audio

  --list-voices prints the 54 Kokoro voice ids as JSON and exits.
"""
import argparse
import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

import numpy as np
import soundfile as sf
import espeakng_loader
from kokoro_onnx import EspeakConfig, Kokoro

VENDOR = Path(__file__).resolve().parents[2]
KIT_MODELS = VENDOR / "kit" / "models"
MODEL_FILE = "kokoro-v1.0.onnx"
VOICES_FILE = "voices-v1.0.bin"

GAP = 0.12  # seconds of air between lines
EXTRA_BEAT_AFTER_FIRST_LINE = 0.12


def espeak_config():
    # espeak-ng fails on very long data paths (deep install folders), so use a short copy when needed.
    data = espeakng_loader.get_data_path()
    if len(data) > 100:
        short = os.path.join(tempfile.gettempdir(), "kokoro-espeak-ng-data")
        if not os.path.exists(os.path.join(short, "phontab")):
            shutil.rmtree(short, ignore_errors=True)
            shutil.copytree(data, short)
        data = short
    return EspeakConfig(lib_path=espeakng_loader.get_library_path(), data_path=data)


def load_kokoro(models_dir):
    models = Path(models_dir)
    model = models / MODEL_FILE
    voices = models / VOICES_FILE
    if not model.exists() or not voices.exists():
        sys.exit(
            f"Kokoro models missing in {models} (need {MODEL_FILE} and {VOICES_FILE}). "
            "Run: powershell -ExecutionPolicy Bypass -File kit\\setup-voice.ps1"
        )
    return Kokoro(str(model), str(voices), espeak_config=espeak_config())


def read_script(path):
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    if isinstance(data, dict):
        data = data.get("lines")
    if not isinstance(data, list) or not data or not all(isinstance(x, str) and x.strip() for x in data):
        sys.exit('script must be a JSON list of non-empty strings, or {"lines": [...]}')
    return [x.strip() for x in data]


def render(script, voice, speed, lang, out_dir, models_dir, gap):
    lines = read_script(script)
    k = load_kokoro(models_dir)
    known = k.get_voices()
    if voice not in known:
        sys.exit(f"Unknown Kokoro voice: {voice}. Use --list-voices to see the {len(known)} available voices.")

    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)

    chunks = []
    meta = []
    cursor = 0.0
    for i, text in enumerate(lines):
        samples, sr = k.create(text, voice=voice, speed=speed, lang=lang)
        samples = np.asarray(samples, dtype=np.float32)
        loud = np.where(np.abs(samples) > 0.01)[0]
        if len(loud):
            samples = samples[max(0, int(loud[0]) - int(0.02 * sr)) : int(loud[-1]) + int(0.05 * sr)]
        else:
            samples = samples[:0]

        name = f"line_{i:02d}.wav"
        sf.write(str(out / name), samples, sr, subtype="PCM_16")
        dur = len(samples) / sr
        meta.append({"i": i, "text": text, "start": round(cursor, 3), "dur": round(dur, 3), "file": name})
        chunks.append(samples)
        cursor += dur

        if i < len(lines) - 1:
            g = gap + (EXTRA_BEAT_AFTER_FIRST_LINE if i == 0 or text.rstrip().endswith(("?", "!")) else 0.0)
            chunks.append(np.zeros(int(round(g * sr)), dtype=np.float32))
            cursor += int(round(g * sr)) / sr

    vo = np.concatenate(chunks) if chunks else np.zeros(0, dtype=np.float32)
    sf.write(str(out / "vo.wav"), vo, sr, subtype="PCM_16")
    summary = {
        "engine": "kokoro-onnx",
        "voice": voice,
        "speed": speed,
        "lang": lang,
        "sampleRate": sr,
        "duration": round(len(vo) / sr, 3),
        "lines": meta,
        "files": {
            "vo": str((out / "vo.wav").resolve()),
            "lines": str((out / "lines.json").resolve()),
        },
    }
    (out / "lines.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    (out / "vo.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    return summary


def main():
    ap = argparse.ArgumentParser(description="Kokoro-82M voiceover renderer")
    ap.add_argument("--list-voices", action="store_true", help="print available voice ids as JSON and exit")
    ap.add_argument("--script", help="script JSON: list of sentences or {lines: [...]}")
    ap.add_argument("--voice", default="am_michael")
    ap.add_argument("--speed", type=float, default=1.12)
    ap.add_argument("--lang", default="en-us")
    ap.add_argument("--out", help="output directory (default: <script dir>/audio)")
    ap.add_argument("--models", default=os.environ.get("KOKORO_MODELS_DIR", str(KIT_MODELS)))
    ap.add_argument("--gap", type=float, default=GAP, help="seconds of air between lines")
    args = ap.parse_args()

    if args.list_voices:
        k = load_kokoro(args.models)
        print(json.dumps(sorted(k.get_voices())))
        return
    if not args.script:
        ap.error("--script is required unless --list-voices is given")

    out_dir = args.out or str(Path(args.script).resolve().parent / "audio")
    summary = render(args.script, args.voice, args.speed, args.lang, out_dir, args.models, args.gap)
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
