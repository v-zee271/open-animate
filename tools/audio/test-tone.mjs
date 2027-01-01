#!/usr/bin/env node
// Dead-simple 5 s tone (default 440 Hz, -12 dBFS peak, 30 ms fades) written in several
// formats for playback troubleshooting.
// Usage: node test-tone.mjs [--out <dir>] [--seconds 5] [--freq 440]
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeWav } from './wav.mjs';
import { peakOf, rmsOf, toDb } from './dsp.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];

const seconds = Number(args.seconds ?? 5);
const freq = Number(args.freq ?? 440);
const amplitude = Number(args.amp ?? 0.25); // -12 dBFS peak
const vidgenRoot = process.env.VIDGEN_ROOT
  ? path.resolve(process.env.VIDGEN_ROOT)
  : path.resolve(here, '..', '..', '..', '..', '..');
const outDir = args.out ? path.resolve(args.out) : path.resolve(vidgenRoot, 'output', 'audio-test');
await mkdir(outDir, { recursive: true });

function makeTone(sampleRate, { fade = 0.03 } = {}) {
  const frames = Math.round(seconds * sampleRate);
  const mono = new Float32Array(frames);
  const fadeFrames = Math.round(fade * sampleRate);
  for (let i = 0; i < frames; i++) {
    let env = 1;
    if (i < fadeFrames) env = 0.5 - 0.5 * Math.cos((Math.PI * i) / fadeFrames);
    else if (i >= frames - fadeFrames) env = 0.5 - 0.5 * Math.cos((Math.PI * (frames - 1 - i)) / fadeFrames);
    mono[i] = Math.sin((2 * Math.PI * freq * i) / sampleRate) * env * amplitude;
  }
  return [mono, Float32Array.from(mono)];
}

const tone48 = makeTone(48000);
const tone441 = makeTone(44100);
console.log(
  `tone: ${freq} Hz sine, ${seconds} s, amplitude ${amplitude} (peak ${toDb(peakOf(tone48)).toFixed(2)} dBFS, RMS ${toDb(rmsOf(tone48)).toFixed(2)} dBFS)`,
);

function run(cmd, cmdArgs) {
  const res = spawnSync(cmd, cmdArgs, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (res.error) throw res.error;
  if (res.status !== 0) throw new Error(`${cmd} exited ${res.status}\n${res.stderr || ''}`);
  return res;
}

const files = [];
// 1) 16-bit / 44.1 kHz PCM WAV — the most compatible WAV flavour.
const wav16 = path.join(outDir, 'tone-5s-16bit-44k.wav');
await writeWav(wav16, tone441, 44100, 16);
files.push(wav16);

// 2) 24-bit / 48 kHz PCM WAV — same format the pipeline renders.
const wav24 = path.join(outDir, 'tone-5s-24bit-48k.wav');
await writeWav(wav24, tone48, 48000, 24);
files.push(wav24);

// 3) MP3, AAC in M4A, Vorbis in Ogg, and an MP4 with test-pattern video + AAC.
const mp3 = path.join(outDir, 'tone-5s.mp3');
run('ffmpeg', ['-y', '-v', 'error', '-i', wav16, '-c:a', 'libmp3lame', '-b:a', '192k', '-ar', '44100', '-ac', '2', mp3]);
files.push(mp3);

const m4a = path.join(outDir, 'tone-5s.m4a');
run('ffmpeg', ['-y', '-v', 'error', '-i', wav24, '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', m4a]);
files.push(m4a);

const ogg = path.join(outDir, 'tone-5s.ogg');
run('ffmpeg', ['-y', '-v', 'error', '-i', wav24, '-c:a', 'libvorbis', '-q:a', '6', '-ac', '2', ogg]);
files.push(ogg);

const mp4 = path.join(outDir, 'tone-5s.mp4');
run('ffmpeg', [
  '-y', '-v', 'error',
  '-f', 'lavfi', '-i', `testsrc2=s=1080x1920:r=30:d=${seconds}`,
  '-i', wav24,
  '-map', '0:v:0', '-map', '1:a:0',
  '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
  '-t', String(seconds),
  '-movflags', '+faststart',
  mp4,
]);
files.push(mp4);

await writeFile(path.join(outDir, 'files.json'), JSON.stringify({ seconds, freq, amplitudeDb: toDb(amplitude), files }, null, 2) + '\n', 'utf8');
console.log(files.join('\n'));
