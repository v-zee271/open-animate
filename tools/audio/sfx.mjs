import { sfxr } from 'jsfxr';
import { renderTone } from './engine.mjs';
import { noteToMidi, midiToFreq } from './notes.mjs';
import { dbToGain } from './dsp.mjs';
import { makeSeededRandom } from './random.mjs';

function generateJsfxr(cue, seed) {
  const originalRandom = Math.random;
  Math.random = makeSeededRandom(seed);
  try {
    const sound =
      cue.sound ??
      sfxr.generate(cue.preset ?? 'pickupCoin', {
        sound_vol: cue.soundVol ?? 0.25,
        sample_rate: cue.sampleRate ?? 44100,
        sample_size: cue.sampleSize ?? 8,
      });
    const wave = sfxr.toWave(sound);
    return {
      samples: Float32Array.from(wave.buffer),
      sampleRate: wave.header?.sampleRate ?? cue.sampleRate ?? 44100,
    };
  } finally {
    Math.random = originalRandom;
  }
}

function addMonoAt(dest, samples, srcRate, destRate, atSec, gain, pan = 0) {
  const start = Math.round(atSec * destRate);
  const ratio = srcRate / destRate;
  const frames = dest[0].length;
  const outLen = Math.ceil(samples.length / ratio);
  const angle = ((Math.max(-1, Math.min(1, pan)) + 1) * Math.PI) / 4;
  const gl = Math.cos(angle) * Math.SQRT2 * gain;
  const gr = Math.sin(angle) * Math.SQRT2 * gain;
  for (let i = 0; i < outLen; i++) {
    const idx = start + i;
    if (idx < 0) continue;
    if (idx >= frames) break;
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const i1 = Math.min(samples.length - 1, i0 + 1);
    const frac = pos - i0;
    const v = samples[i0] * (1 - frac) + samples[i1] * frac;
    dest[0][idx] += v * gl;
    dest[1][idx] += v * gr;
  }
}

const TONE_CUE_TYPES = new Set(['tickRun', 'chime', 'whoosh', 'thump']);

export async function renderSfx(sfxCue, { duration, sampleRate = 48000, seed = 1 }) {
  const cues = sfxCue?.cues ?? [];
  const toneCues = cues.filter((c) => c.type !== 'jsfxr');
  for (const cue of cues) {
    if (cue.type !== 'jsfxr' && !TONE_CUE_TYPES.has(cue.type)) {
      throw new Error(`Unknown SFX cue type: ${cue.type}`);
    }
  }

  let channels = [new Float32Array(Math.round(duration * sampleRate)), new Float32Array(Math.round(duration * sampleRate))];

  if (toneCues.length) {
    const rendered = await renderTone({ duration, sampleRate, channels: 2 }, async ({ Tone }) => {
      const chimeCues = toneCues.filter((c) => c.type === 'chime');
      let chimeSpace = null;
      if (chimeCues.length) {
        chimeSpace = new Tone.FeedbackDelay({ delayTime: 0.23, feedback: 0.3, wet: 0.26 }).toDestination();
      }

      for (const cue of toneCues) {
        if (cue.type === 'tickRun') {
          const synth = new Tone.Synth({
            oscillator: { type: 'sine' },
            envelope: { attack: 0.001, decay: 0.03, sustain: 0, release: 0.025 },
            volume: cue.gainDb ?? -18,
          });
          const panner = new Tone.Panner(0).toDestination();
          synth.connect(panner);
          const count = Math.max(1, cue.count ?? 10);
          const m0 = noteToMidi(cue.freqStart ?? 'C6');
          const m1 = noteToMidi(cue.freqEnd ?? 'C7');
          const p0 = cue.panStart ?? -0.55;
          const p1 = cue.panEnd ?? 0.55;
          for (let i = 0; i < count; i++) {
            const k = count === 1 ? 0 : i / (count - 1);
            const t = (cue.start ?? 0) + ((cue.end ?? duration) - (cue.start ?? 0)) * k;
            if (t < 0 || t >= duration) continue;
            panner.pan.setValueAtTime(p0 + (p1 - p0) * k, t);
            synth.triggerAttackRelease(midiToFreq(m0 + (m1 - m0) * k), 0.045, t, cue.velocity ?? 0.8);
          }
        } else if (cue.type === 'chime') {
          const chime = new Tone.PolySynth(Tone.FMSynth, {
            harmonicity: 3.01,
            modulationIndex: 9,
            oscillator: { type: 'sine' },
            envelope: { attack: 0.002, decay: 1.5, sustain: 0, release: 1.5 },
            modulation: { type: 'sine' },
            modulationEnvelope: { attack: 0.002, decay: 0.32, sustain: 0, release: 0.3 },
            volume: cue.gainDb ?? -8,
          }).connect(chimeSpace);
          const notes = cue.notes ?? ['G5', 'C6', 'E6', 'G6'];
          const spread = cue.spread ?? 0.085;
          const at = cue.at ?? 0;
          const noteDur = cue.noteDuration ?? 1.5;
          notes.forEach((note, i) => {
            const t = at + i * spread;
            if (t < duration) {
              chime.triggerAttackRelease(note, noteDur, t, (cue.velocity ?? 0.62) * (1 - i * 0.04));
            }
          });
        } else if (cue.type === 'whoosh') {
          const start = cue.start ?? 0;
          const end = Math.min(duration, cue.end ?? start + 0.7);
          const noise = new Tone.Noise('pink');
          const filter = new Tone.Filter(cue.freqStart ?? 350, 'bandpass', -12);
          const gain = new Tone.Gain(0.0001).toDestination();
          noise.connect(filter);
          filter.connect(gain);
          const peak = dbToGain(cue.gainDb ?? -16);
          gain.gain.setValueAtTime(0.0001, start);
          gain.gain.exponentialRampToValueAtTime(peak, Math.max(start + 0.02, end - 0.07));
          gain.gain.exponentialRampToValueAtTime(0.0001, end + 0.03);
          filter.frequency.setValueAtTime(cue.freqStart ?? 350, start);
          filter.frequency.exponentialRampToValueAtTime(cue.freqEnd ?? 5000, end);
          noise.start(start);
          noise.stop(end + 0.04);
        } else if (cue.type === 'thump') {
          const thump = new Tone.MembraneSynth({
            pitchDecay: 0.06,
            octaves: 2.5,
            oscillator: { type: 'sine' },
            envelope: { attack: 0.002, decay: 0.32, sustain: 0, release: 0.2 },
            volume: cue.gainDb ?? -13,
          }).toDestination();
          thump.triggerAttackRelease(cue.note ?? 'C2', 0.34, cue.at ?? 0, cue.velocity ?? 0.8);
        }
      }
    });
    channels = rendered.channels;
  }

  // Add jsfxr retro cues directly into the SFX buffer (44100 Hz mono -> 48000 Hz stereo).
  cues
    .filter((c) => c.type === 'jsfxr')
    .forEach((cue, i) => {
      const { samples, sampleRate: srcRate } = generateJsfxr(cue, (seed + i * 7919) >>> 0);
      addMonoAt(channels, samples, srcRate, sampleRate, cue.at ?? 0, dbToGain(cue.gainDb ?? -12), cue.pan ?? 0);
    });

  return { channels, sampleRate, frames: channels[0].length };
}
