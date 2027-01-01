import { renderTone } from './engine.mjs';

const STYLES = {
  // Warm, hopeful explainer bed: soft pad, plucked arpeggio, sub bass, gentle kick and shaker.
  uplift: {
    bpm: 100,
    beatsPerBar: 4,
    progression: [
      {
        pad: ['C3', 'G3', 'E4', 'G4', 'B4', 'D5'],
        arp: ['E4', 'G4', 'B4', 'D5'],
        arpStepBeats: 1,
        bass: 'C3',
      },
      {
        pad: ['G2', 'D3', 'A3', 'B3', 'D4', 'G4'],
        arp: ['D4', 'G4', 'A4', 'B4', 'D5', 'B4', 'A4', 'G4'],
        arpStepBeats: 0.5,
        bass: 'G2',
      },
      {
        pad: ['F2', 'C3', 'E3', 'A3', 'C4', 'G4'],
        arp: ['F4', 'A4', 'C5', 'E5', 'G5', 'E5', 'C5', 'A4'],
        arpStepBeats: 0.5,
        bass: 'F2',
      },
      {
        pad: ['C3', 'G3', 'E4', 'G4', 'C5', 'D5'],
        arp: ['E4', 'G4', 'C5', 'D5', 'E5', 'D5', 'C5', 'G4'],
        arpStepBeats: 0.5,
        bass: 'C3',
      },
    ],
    pad: { volumeDb: -22 },
    arp: { volumeDb: -11 },
    bass: { volumeDb: -16 },
    kick: { volumeDb: -16 },
    shaker: { volumeDb: -28 },
    delay: { delayTime: 0.28, feedback: 0.32, wet: 0.2 },
  },
};

export function listMusicStyles() {
  return Object.keys(STYLES);
}

export async function renderMusic(musicCue, { duration, sampleRate = 48000 }) {
  const styleName = musicCue?.style ?? 'uplift';
  const style = STYLES[styleName];
  if (!style) throw new Error(`Unknown music style: ${styleName}. Available: ${listMusicStyles().join(', ')}`);

  const bpm = musicCue.bpm ?? style.bpm;
  const beatsPerBar = style.beatsPerBar;
  const beat = 60 / bpm;
  const bar = beat * beatsPerBar;
  const progression = musicCue.progression ?? style.progression;
  const bars = [];
  for (let i = 0, start = 0; start < duration - 0.05; i++, start += bar) {
    bars.push({ start, chord: progression[i % progression.length], index: i });
  }

  return renderTone({ duration, sampleRate, channels: 2 }, async ({ Tone }) => {
    const space = new Tone.PingPongDelay(style.delay).toDestination();

    const padFilter = new Tone.Filter(1200, 'lowpass', -24).toDestination();
    padFilter.frequency.setValueAtTime(1000, 0);
    padFilter.frequency.linearRampToValueAtTime(2100, duration);

    const pad = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'fatsawtooth', count: 3, spread: 22 },
      envelope: { attack: 0.6, decay: 0.8, sustain: 0.72, release: 1.3 },
      volume: style.pad.volumeDb,
    }).connect(padFilter);

    const arp = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'triangle' },
      envelope: { attack: 0.004, decay: 0.36, sustain: 0.06, release: 0.75 },
      volume: style.arp.volumeDb,
    }).connect(space);

    const bass = new Tone.Synth({
      oscillator: { type: 'triangle' },
      envelope: { attack: 0.03, decay: 0.35, sustain: 0.72, release: 0.55 },
      volume: style.bass.volumeDb,
    }).toDestination();

    const kick = new Tone.MembraneSynth({
      pitchDecay: 0.05,
      octaves: 3,
      oscillator: { type: 'sine' },
      envelope: { attack: 0.001, decay: 0.24, sustain: 0, release: 0.12 },
      volume: style.kick.volumeDb,
    }).toDestination();

    const shakerFilter = new Tone.Filter(6500, 'highpass', -24).toDestination();
    const shakerPan = new Tone.Panner(0).connect(shakerFilter);
    const shaker = new Tone.NoiseSynth({
      noise: { type: 'white' },
      envelope: { attack: 0.001, decay: 0.035, sustain: 0 },
      volume: style.shaker.volumeDb,
    }).connect(shakerPan);

    // Build energy gradually; bar 0 is lighter, landing and hold are fuller.
    bars.forEach(({ start, chord, index }) => {
      const chordDuration = Math.min(bar * 0.94, Math.max(0.2, duration - start));
      pad.triggerAttackRelease(chord.pad, chordDuration, start, 0.62);

      bass.triggerAttackRelease(chord.bass, chordDuration, start, 0.8);

      const arpGain = Math.min(1, 0.86 + index * 0.06);
      chord.arp.forEach((note, n) => {
        const t = start + n * chord.arpStepBeats * beat;
        if (t >= duration - 0.05) return;
        const accent = n % 4 === 0 ? 1 : n % 2 === 0 ? 0.86 : 0.72;
        arp.triggerAttackRelease(note, 0.32, t, 0.58 * accent * arpGain);
      });

      if (start < duration - 0.1) {
        kick.triggerAttackRelease('C2', 0.24, start, 0.85);
        const beat3 = start + 2 * beat;
        if (beat3 < duration - 0.2) kick.triggerAttackRelease('C2', 0.24, beat3, 0.7);
      }
    });

    // Shaker enters with the lift at 2.4 s (bar 1) and alternates accents/pan.
    const shakerStart = bar;
    for (let t = shakerStart, n = 0; t < duration - 0.55; t += beat / 2, n++) {
      const accent = n % 2 === 0;
      shakerPan.pan.setValueAtTime(accent ? 0.18 : -0.12, t);
      shaker.triggerAttackRelease(0.03, t, accent ? 0.32 : 0.15);
    }
  });
}
