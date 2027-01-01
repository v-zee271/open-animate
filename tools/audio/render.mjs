#!/usr/bin/env node
// Render a cue sheet => music.wav, sfx.wav, mix.wav (48 kHz, 24-bit stereo PCM).
// Usage: node render.mjs <cue.json> [--out <dir>]
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { seedGlobalRandom } from './random.mjs';

function parseArgs(argv) {
  const out = { cue: null, outDir: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out' || a === '-o') out.outDir = argv[++i];
    else if (a === '--help' || a === '-h') out.help = true;
    else if (!a.startsWith('-') && !out.cue) out.cue = a;
    else throw new Error(`Unknown argument: ${a}`);
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (args.help || !args.cue) {
  console.log('Usage: node render.mjs <cue.json> [--out <dir>]');
  process.exit(args.help ? 0 : 1);
}

const cuePath = path.resolve(args.cue);
const cue = JSON.parse(await readFile(cuePath, 'utf8'));

const duration = Number(cue.duration);
const sampleRate = Number(cue.sampleRate ?? 48000);
const seed = cue.seed ?? 20261231;
const frames = Math.round(duration * sampleRate);
if (!Number.isFinite(duration) || duration <= 0) throw new Error('cue.duration must be a positive number');
if (!Number.isFinite(sampleRate) || sampleRate < 8000) throw new Error('cue.sampleRate is invalid');

const outDir = args.outDir
  ? path.resolve(args.outDir)
  : path.join(path.dirname(cuePath), 'audio');
await mkdir(outDir, { recursive: true });

// Seed Math.random BEFORE Tone/jsxfr are imported so Tone's static noise buffers are deterministic too.
seedGlobalRandom(seed);
const { renderMusic } = await import('./music.mjs');
const { renderSfx } = await import('./sfx.mjs');
const { writeWav } = await import('./wav.mjs');
const { dbToGain, peakOf, rmsOf, toDb, scaleChannels, sumChannels, sectionRmsDb } = await import('./dsp.mjs');

const silent = () => [new Float32Array(frames), new Float32Array(frames)];

// ---- music stem ----
let music = silent();
let musicInfo = null;
if (cue.music !== false) {
  const musicCue = cue.music ?? {};
  const rendered = await renderMusic(musicCue, { duration, sampleRate });
  music = scaleChannels(rendered.channels, dbToGain(musicCue.gainDb ?? 0));
  musicInfo = { style: musicCue.style ?? 'uplift', bpm: musicCue.bpm ?? null, gainDb: musicCue.gainDb ?? 0 };
}

// ---- sfx stem ----
let sfx = silent();
const sfxCue = cue.sfx ?? { cues: [] };
if (sfxCue.cues?.length) {
  const rendered = await renderSfx(sfxCue, { duration, sampleRate, seed });
  sfx = scaleChannels(rendered.channels, dbToGain(sfxCue.gainDb ?? 0));
}

// ---- mix (safety scale if peaks would clip) ----
let mix = sumChannels([music, sfx], frames, 2);
const rawMixPeak = peakOf(mix);
let mixScaled = false;
if (rawMixPeak > 0.98) {
  mix = scaleChannels(mix, 0.98 / rawMixPeak);
  mixScaled = true;
}

const stemStats = (channels) => {
  const peak = peakOf(channels);
  const rms = rmsOf(channels);
  return {
    peak: Number(peak.toFixed(5)),
    peakDb: Number(toDb(peak).toFixed(2)),
    rmsDb: Number(toDb(rms).toFixed(2)),
    sectionsRmsDb: [sectionRmsDb(channels, sampleRate, 0, 3), sectionRmsDb(channels, sampleRate, 3, duration)].map((v) => Number(v.toFixed(2))),
  };
};

const musicWav = await writeWav(path.join(outDir, 'music.wav'), music, sampleRate, 24);
const sfxWav = await writeWav(path.join(outDir, 'sfx.wav'), sfx, sampleRate, 24);
const mixWav = await writeWav(path.join(outDir, 'mix.wav'), mix, sampleRate, 24);

const meta = {
  title: cue.title ?? path.basename(cuePath, '.audio.json'),
  sourceCue: cuePath,
  duration,
  sampleRate,
  bitDepth: 24,
  channels: 2,
  frames,
  seed,
  music: musicInfo,
  cueCount: sfxCue.cues?.length ?? 0,
  mixScaledDown: mixScaled,
  rawMixPeak: Number(rawMixPeak.toFixed(5)),
  stats: {
    music: stemStats(music),
    sfx: stemStats(sfx),
    mix: stemStats(mix),
  },
  files: {
    music: musicWav.filePath,
    sfx: sfxWav.filePath,
    mix: mixWav.filePath,
  },
  mux: cue.mux ?? {},
};
await writeFile(path.join(outDir, 'render.json'), JSON.stringify(meta, null, 2) + '\n', 'utf8');

console.log(JSON.stringify(meta, null, 2));

const expectedAudio = cue.music !== false || (sfxCue.cues?.length ?? 0) > 0;
if (expectedAudio && peakOf(mix) < 0.001) {
  console.error('Render FAILED: mix is silent');
  process.exit(1);
}
