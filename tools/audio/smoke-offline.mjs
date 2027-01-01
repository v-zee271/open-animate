// Smoke test: Tone.js offline rendering through node-web-audio-api on Windows.
import 'node-web-audio-api/polyfill.js';
import { OfflineAudioContext } from 'node-web-audio-api';
import * as Tone from 'tone';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeWav } from './wav.mjs';
import { peakOf } from './dsp.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
// vidgen root is 5 levels above tools/audio inside the vendor checkout
// (.opencode\_vendor\claude-animation-skills\tools\audio); VIDGEN_ROOT overrides.
const vidgenRoot = process.env.VIDGEN_ROOT
  ? path.resolve(process.env.VIDGEN_ROOT)
  : path.resolve(here, '..', '..', '..', '..', '..');
const outPath = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.resolve(vidgenRoot, 'output', 'smoke-audio', 'tone-offline-smoke.wav');

const sampleRate = 48000;
const seconds = 2;

const nativeContext = new OfflineAudioContext(2, sampleRate * seconds, sampleRate);
const context = new Tone.OfflineContext(nativeContext);
Tone.setContext(context);

const synth = new Tone.PolySynth(Tone.Synth, {
  oscillator: { type: 'triangle' },
  envelope: { attack: 0.01, decay: 0.2, sustain: 0.2, release: 0.4 },
}).toDestination();
synth.volume.value = -12;
synth.triggerAttackRelease(['C5', 'E5', 'G5'], 0.25, 0);
synth.triggerAttackRelease(['G4', 'C5', 'E5'], 0.25, 0.6);

const rendered = await context.render();
const channels = [rendered.getChannelData(0), rendered.getChannelData(1)];
const peak = peakOf(channels);
const info = await writeWav(outPath, channels, rendered.sampleRate, 24);

console.log(JSON.stringify({
  engine: 'Tone.js + node-web-audio-api OfflineAudioContext',
  rendered: {
    sampleRate: rendered.sampleRate,
    channels: rendered.numberOfChannels,
    frames: rendered.length,
    duration: rendered.duration,
  },
  peak: Number(peak.toFixed(4)),
  wav: info,
}, null, 2));

if (rendered.sampleRate !== sampleRate || rendered.numberOfChannels !== 2 || peak < 0.01) {
  console.error('Smoke test FAILED: unexpected render output');
  process.exit(1);
}
