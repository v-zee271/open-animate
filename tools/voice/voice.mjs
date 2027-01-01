#!/usr/bin/env node
// Local voiceover tooling: Kokoro-82M TTS, Parakeet word timings, ffmpeg voice-over-bed mixing.
//
//   node voice.mjs voices [--json]
//   node voice.mjs say --script script.json [--voice am_michael] [--speed 1.12] [--lang en-us]
//                      [--out dir] [--align] [--gap 0.12]
//   node voice.mjs align --audio vo.wav [--script script.json]
//   node voice.mjs mix --bed mix.wav --voice vo.wav --out voiced.wav [--duration 10] [--start 0.45]
//                      [--voice-gain-db 0] [--bed-gain-db -3] [--duck-threshold 0.02]
//                      [--duck-ratio 6] [--duck-attack 20] [--duck-release 350] [--duck-knee 4]
//
// Python runtime: <vendor>\kit\.venv\Scripts\python.exe (override with VOICE_PYTHON).
// Models live in <vendor>\kit\models. See tools\voice\README.md.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const VOICE_DIR = path.dirname(fileURLToPath(import.meta.url));
const VENDOR = path.resolve(VOICE_DIR, '..', '..');
const KIT = path.join(VENDOR, 'kit');
const DEFAULT_PY =
  process.platform === 'win32' ? path.join(KIT, '.venv', 'Scripts', 'python.exe') : path.join(KIT, '.venv', 'bin', 'python');
const PYTHON = process.env.VOICE_PYTHON ?? DEFAULT_PY;

const LANG_NAMES = {
  a: 'English (US)',
  b: 'English (UK)',
  e: 'Spanish',
  f: 'French',
  h: 'Hindi',
  i: 'Italian',
  j: 'Japanese',
  p: 'Portuguese (BR)',
  z: 'Chinese (Mandarin)',
};
const GENDER_NAMES = { f: 'female', m: 'male' };

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) out[key] = true;
      else {
        out[key] = next;
        i++;
      }
    } else out._.push(a);
  }
  return out;
}

function run(cmd, args, { capture = true } = {}) {
  const res = spawnSync(cmd, args, {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`${path.basename(cmd)} exited with ${res.status}\n${res.stderr || res.stdout || ''}`.trim());
  }
  return res;
}

function ensureRuntime() {
  if (!existsSync(PYTHON)) {
    throw new Error(
      `Python runtime not found at ${PYTHON}\nRun once: powershell -ExecutionPolicy Bypass -File "${path.join(KIT, 'setup-voice.ps1')}"`
    );
  }
}

function describeVoice(id) {
  const lang = LANG_NAMES[id[0]] ?? 'unknown language';
  const gender = GENDER_NAMES[id[1]] ?? 'unknown';
  return { id, lang, gender };
}

function cmdVoices(args) {
  ensureRuntime();
  const res = run(PYTHON, [path.join(VOICE_DIR, 'tts_kokoro.py'), '--list-voices']);
  const ids = JSON.parse(res.stdout.trim());
  const voices = ids.map(describeVoice);
  if (args.json) {
    console.log(JSON.stringify(voices, null, 2));
    return;
  }
  const groups = new Map();
  for (const v of voices) {
    const key = `${v.lang} · ${v.gender}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(v.id);
  }
  console.log(`Kokoro-82M voices (${voices.length}):`);
  for (const [key, list] of groups) {
    console.log(`\n${key} (${list.length})`);
    console.log('  ' + list.join(', '));
  }
}

function scriptToList(scriptPath) {
  const data = JSON.parse(readFileSync(scriptPath, 'utf8'));
  const lines = Array.isArray(data) ? data : data?.lines;
  if (!Array.isArray(lines) || !lines.length) throw new Error(`Script has no lines: ${scriptPath}`);
  return lines;
}

/** Word timings via kit/words.py (Parakeet TDT 0.6B int8, sherpa-onnx). Writes <audio>.words.json. */
function alignAudio(audioPath, scriptPath, { quiet = false } = {}) {
  ensureRuntime();
  let tmpDir = null;
  let scriptArg = null;
  if (scriptPath) {
    const data = JSON.parse(readFileSync(scriptPath, 'utf8'));
    if (Array.isArray(data)) scriptArg = scriptPath;
    else {
      // kit/words.py expects a flat JSON list of strings; flatten {lines: [...]} to a temp file.
      tmpDir = mkdtempSync(path.join(os.tmpdir(), 'vidgen-words-'));
      scriptArg = path.join(tmpDir, 'script.json');
      writeFileSync(scriptArg, JSON.stringify(scriptToList(scriptPath)));
    }
  }
  try {
    const pyArgs = [path.join(KIT, 'words.py'), audioPath];
    if (scriptArg) pyArgs.push(scriptArg);
    const res = run(PYTHON, pyArgs);
    const wordsPath = audioPath.replace(/\.[^.\\/]+$/, '') + '.words.json';
    const words = JSON.parse(readFileSync(wordsPath, 'utf8'));
    if (!quiet) {
      console.log(res.stdout.trim());
    }
    return { wordsPath, words };
  } finally {
    if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
  }
}

function cmdSay(args) {
  if (!args.script || args.script === true) throw new Error('say needs --script <script.json>');
  ensureRuntime();
  const scriptPath = path.resolve(args.script);
  const voice = args.voice ?? 'am_michael';
  const speed = args.speed ?? 1.12;
  const lang = args.lang ?? 'en-us';
  const outDir = args.out ? path.resolve(args.out) : path.join(path.dirname(scriptPath), 'audio');
  const pyArgs = [
    path.join(VOICE_DIR, 'tts_kokoro.py'),
    '--script',
    scriptPath,
    '--voice',
    String(voice),
    '--speed',
    String(speed),
    '--lang',
    String(lang),
    '--out',
    outDir,
  ];
  if (args.gap !== undefined) pyArgs.push('--gap', String(args.gap));
  const res = run(PYTHON, pyArgs);
  const summary = JSON.parse(res.stdout.slice(res.stdout.indexOf('{')));
  const report = { ...summary, text: scriptToList(scriptPath).join(' ') };

  if (args.align) {
    const aligned = alignAudio(summary.files.vo, scriptPath, { quiet: true });
    report.wordsPath = aligned.wordsPath;
    report.wordCount = aligned.words.length;
  }
  const reportPath = path.join(outDir, 'say.json');
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ reportPath, ...report }, null, 2));
}

function cmdAlign(args) {
  if (!args.audio || args.audio === true) throw new Error('align needs --audio <voiceover.wav>');
  const audioPath = path.resolve(args.audio);
  const scriptPath = args.script && args.script !== true ? path.resolve(args.script) : null;
  const { wordsPath, words } = alignAudio(audioPath, scriptPath);
  console.log(JSON.stringify({ wordsPath, wordCount: words.length, words }, null, 2));
}

function ffprobeJson(file) {
  const res = run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]);
  return JSON.parse(res.stdout);
}

function volumeDetect(file) {
  const res = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const text = `${res.stderr ?? ''}`;
  const mean = /mean_volume:\s*(-?[\d.]+) dB/.exec(text);
  const max = /max_volume:\s*(-?[\d.]+) dB/.exec(text);
  return { meanVolumeDb: mean ? Number(mean[1]) : null, maxVolumeDb: max ? Number(max[1]) : null };
}

function cmdMix(args) {
  for (const k of ['bed', 'voice', 'out']) {
    if (!args[k] || args[k] === true) throw new Error(`mix needs --${k} <file>`);
  }
  const bed = path.resolve(args.bed);
  const voice = path.resolve(args.voice);
  const out = path.resolve(args.out);
  const bedInfo = ffprobeJson(bed);
  const voiceInfo = ffprobeJson(voice);
  const bedDuration = Number(bedInfo.format.duration);
  const voiceDuration = Number(voiceInfo.format.duration);
  const duration = Number(args.duration ?? bedDuration);
  const start = Number(args.start ?? 0.45);
  const voiceGainDb = Number(args['voice-gain-db'] ?? 0);
  const bedGainDb = Number(args['bed-gain-db'] ?? -3);
  const threshold = Number(args['duck-threshold'] ?? 0.02);
  const ratio = Number(args['duck-ratio'] ?? 6);
  const attack = Number(args['duck-attack'] ?? 20);
  const release = Number(args['duck-release'] ?? 350);
  const knee = Number(args['duck-knee'] ?? 4);
  const limit = Number(args.limit ?? 0.97);

  if (!(duration > 0)) throw new Error('mix duration must be positive');
  if (start + voiceDuration > duration + 0.001) {
    console.error(`Warning: voice ends at ${(start + voiceDuration).toFixed(2)} s, after the ${duration.toFixed(2)} s bed; it will be cut.`);
  }

  const D = duration.toFixed(3);
  const ms = Math.round(start * 1000);
  const filter = [
    `[0:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${bedGainDb}dB,apad=whole_dur=${D},atrim=0:${D},asetpts=N/SR/TB[bed]`,
    `[1:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${voiceGainDb}dB,adelay=${ms}|${ms},apad=whole_dur=${D},atrim=0:${D},asetpts=N/SR/TB,asplit=2[vo][sc]`,
    `[bed][sc]sidechaincompress=threshold=${threshold}:ratio=${ratio}:attack=${attack}:release=${release}:knee=${knee}:makeup=1[duck]`,
    `[duck][vo]amix=inputs=2:duration=first:normalize=0,alimiter=limit=${limit}:attack=5:release=80:level=false,atrim=0:${D}[mix]`,
  ].join(';');

  const ffArgs = [
    '-y', '-hide_banner', '-nostats',
    '-i', bed, '-i', voice,
    '-filter_complex', filter, '-map', '[mix]',
    '-c:a', 'pcm_s24le', '-ar', '48000', '-ac', '2',
    out,
  ];
  const res = spawnSync('ffmpeg', ffArgs, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (res.status !== 0) throw new Error(`ffmpeg mix failed:\n${res.stderr}`);

  const outInfo = ffprobeJson(out);
  const a = outInfo.streams.find((s) => s.codec_type === 'audio');
  const report = {
    bed,
    voice,
    output: out,
    settings: { duration, start, voiceGainDb, bedGainDb, threshold, ratio, attack, release, knee, limit },
    sources: {
      bed: { duration: bedDuration, codec: bedInfo.streams.find((s) => s.codec_type === 'audio')?.codec_name ?? null },
      voice: { duration: voiceDuration, codec: voiceInfo.streams.find((s) => s.codec_type === 'audio')?.codec_name ?? null },
      voiceEndsAt: Number((start + voiceDuration).toFixed(3)),
    },
    outputInfo: {
      codec: a?.codec_name,
      sampleRate: Number(a?.sample_rate),
      channels: a?.channels,
      duration: Number(outInfo.format.duration),
      sizeBytes: Number(outInfo.format.size),
    },
    levels: volumeDetect(out),
  };
  const reportPath = out.replace(/\.[^.\\/]+$/, '') + '.mix.json';
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ reportPath, ...report }, null, 2));
}

function usage() {
  console.log(`Usage:
  node voice.mjs voices [--json]
  node voice.mjs say --script script.json [--voice am_michael] [--speed 1.12] [--lang en-us] [--out dir] [--align] [--gap 0.12]
  node voice.mjs align --audio vo.wav [--script script.json]
  node voice.mjs mix --bed mix.wav --voice vo.wav --out voiced.wav [--duration 10] [--start 0.45] [--voice-gain-db 0] [--bed-gain-db -3] [--duck-threshold 0.02] [--duck-ratio 6] [--duck-attack 20] [--duck-release 350] [--duck-knee 4]`);
}

const args = parseArgs(process.argv.slice(2));
const command = args._[0];
if (!command || args.help || command === 'help') {
  usage();
  process.exit(command ? 0 : 1);
}

try {
  if (command === 'voices') cmdVoices(args);
  else if (command === 'say') cmdSay(args);
  else if (command === 'align') cmdAlign(args);
  else if (command === 'mix') cmdMix(args);
  else {
    usage();
    process.exit(1);
  }
} catch (err) {
  console.error(String(err?.message ?? err));
  process.exit(1);
}
