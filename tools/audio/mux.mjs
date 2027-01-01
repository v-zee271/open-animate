#!/usr/bin/env node
// Normalize audio with ffmpeg loudnorm (two-pass) and mux it onto a video without re-encoding video.
// Usage: node mux.mjs --video in.mp4 --audio audio/mix.wav --out out.mp4 [--cue cue.json]
//        [--fade-in 0.15] [--fade-out 0.9] [--lufs -14] [--tp -1.5] [--bitrate 192k]
import { spawnSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) throw new Error(`Unexpected argument: ${a}`);
    const key = a.slice(2);
    const val = argv[++i];
    if (val === undefined) throw new Error(`Missing value for ${a}`);
    out[key] = val;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (args.help || !args.video || !args.audio || !args.out) {
  console.log('Usage: node mux.mjs --video in.mp4 --audio mix.wav --out out.mp4 [--cue cue.json] [--fade-in 0.15] [--fade-out 0.9] [--lufs -14] [--tp -1.5] [--bitrate 192k]');
  process.exit(args.help ? 0 : 1);
}

const video = path.resolve(args.video);
const audio = path.resolve(args.audio);
const out = path.resolve(args.out);

let cueMux = {};
if (args.cue) {
  const cue = JSON.parse(await readFile(path.resolve(args.cue), 'utf8'));
  cueMux = cue.mux ?? {};
}

const fadeIn = Number(args['fade-in'] ?? cueMux.fadeIn ?? 0.15);
const fadeOut = Number(args['fade-out'] ?? cueMux.fadeOut ?? 0.9);
const lufs = Number(args.lufs ?? cueMux.lufs ?? -14);
const truePeak = Number(args.tp ?? cueMux.truePeak ?? -1.5);
const lra = Number(args.lra ?? cueMux.lra ?? 7);
const bitrate = String(args.bitrate ?? cueMux.bitrate ?? '192k');

function run(cmd, cmdArgs, opts = {}) {
  const res = spawnSync(cmd, cmdArgs, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`${cmd} exited with ${res.status}\n${res.stderr || res.stdout || ''}`);
  }
  return res;
}

function probe(file) {
  const res = run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]);
  const info = JSON.parse(res.stdout);
  const v = info.streams.find((s) => s.codec_type === 'video');
  const a = info.streams.find((s) => s.codec_type === 'audio');
  return {
    duration: Number(info.format.duration),
    sizeBytes: Number(info.format.size),
    video: v ? {
      codec: v.codec_name,
      width: v.width,
      height: v.height,
      fps: v.r_frame_rate,
      frames: v.nb_frames ? Number(v.nb_frames) : null,
      duration: Number(v.duration ?? info.format.duration),
    } : null,
    audio: a ? {
      codec: a.codec_name,
      sampleRate: Number(a.sample_rate),
      channels: a.channels,
      bitRate: Number(a.bit_rate ?? 0),
      duration: Number(a.duration ?? info.format.duration),
    } : null,
  };
}

function parseLoudnormJson(stderr) {
  const start = stderr.lastIndexOf('{');
  const end = stderr.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error(`Could not find loudnorm JSON in ffmpeg output:\n${stderr.slice(-2000)}`);
  const text = stderr.slice(start, end + 1);
  const j = JSON.parse(text);
  if (!('input_i' in j)) throw new Error(`Unexpected loudnorm JSON: ${text}`);
  return j;
}

function measureLoudness(file, preFilter) {
  const filter = `${preFilter ? preFilter + ',' : ''}loudnorm=I=${lufs}:TP=${truePeak}:LRA=${lra}:print_format=json`;
  const res = run('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', filter, '-f', 'null', '-']);
  return parseLoudnormJson(res.stderr);
}

const videoInfo = probe(video);
const audioInfo = probe(audio);
const duration = videoInfo.duration;
if (!Number.isFinite(duration) || duration <= 0) throw new Error('Could not read video duration');
if (!audioInfo.audio) throw new Error('Audio input has no audio stream');

const fadeParts = [];
if (fadeIn > 0) fadeParts.push(`afade=t=in:st=0:d=${fadeIn}`);
if (fadeOut > 0) {
  const start = Math.max(0, duration - fadeOut);
  fadeParts.push(`afade=t=out:st=${start.toFixed(3)}:d=${fadeOut}`);
}
const preFilter = fadeParts.join(',');

// Pass 1: measure the faded source.
const measured = measureLoudness(audio, preFilter);

// Pass 2: apply linear loudness normalization with the measured values, then mux (video copied, not re-encoded).
const ln = [
  `loudnorm=I=${lufs}`,
  `TP=${truePeak}`,
  `LRA=${lra}`,
  `measured_I=${measured.input_i}`,
  `measured_TP=${measured.input_tp}`,
  `measured_LRA=${measured.input_lra}`,
  `measured_thresh=${measured.input_thresh}`,
  `offset=${measured.target_offset}`,
  'linear=true',
  'print_format=summary',
].join(':');
const finalFilter = `${preFilter ? preFilter + ',' : ''}${ln},aresample=48000`;

const encode = run('ffmpeg', [
  '-y', '-hide_banner', '-nostats',
  '-i', video,
  '-i', audio,
  '-map', '0:v:0', '-map', '1:a:0',
  '-c:v', 'copy',
  '-c:a', 'aac', '-b:a', bitrate, '-ar', '48000', '-ac', '2',
  '-af', finalFilter,
  '-shortest',
  '-movflags', '+faststart',
  out,
]);

const outInfo = probe(out);
const outLoudness = measureLoudness(out, '');
const checks = {
  hasAudio: Boolean(outInfo.audio),
  videoNotReencoded: outInfo.video?.codec === videoInfo.video?.codec && outInfo.video?.frames === videoInfo.video?.frames,
  durationMatchesVideo: Math.abs(outInfo.duration - duration) <= 0.06,
  audioDurationMatches: outInfo.audio ? Math.abs(outInfo.audio.duration - duration) <= 0.06 : false,
  loudnessWithin1Lu: Math.abs(Number(outLoudness.input_i) - lufs) <= 1.0,
  truePeakWithinTolerance: Number(outLoudness.input_tp) <= truePeak + 0.3,
};

const report = {
  video,
  audio,
  output: out,
  settings: { fadeIn, fadeOut, lufs, truePeak, lra, bitrate },
  source: {
    video: videoInfo.video,
    audio: audioInfo.audio,
    measuredAfterFades: {
      inputI: Number(measured.input_i),
      inputTp: Number(measured.input_tp),
      inputLra: Number(measured.input_lra),
      inputThresh: Number(measured.input_thresh),
      targetOffset: Number(measured.target_offset),
    },
  },
  outputInfo: outInfo,
  outputLoudness: {
    inputI: Number(outLoudness.input_i),
    inputTp: Number(outLoudness.input_tp),
    inputLra: Number(outLoudness.input_lra),
  },
  checks,
  ffmpegSummary: encode.stderr.split('\n').filter((l) => /normalization|target|output|input/i.test(l)).slice(-12),
};

const reportPath = path.join(path.dirname(out), `${path.basename(out, path.extname(out))}.mux.json`);
await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({ reportPath, ...report }, null, 2));

if (!checks.hasAudio || !checks.videoNotReencoded || !checks.durationMatchesVideo || !checks.audioDurationMatches) {
  console.error('Mux verification FAILED');
  process.exit(1);
}
if (!checks.loudnessWithin1Lu || !checks.truePeakWithinTolerance) {
  console.error('Warning: loudness/true-peak target not fully met');
}
