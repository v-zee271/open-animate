export function dbToGain(db) {
  return 10 ** (db / 20);
}

export function peakOf(channels) {
  let peak = 0;
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) {
      const a = Math.abs(ch[i]);
      if (a > peak) peak = a;
    }
  }
  return peak;
}

export function rmsOf(channels) {
  let sumSq = 0;
  let count = 0;
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) {
      sumSq += ch[i] * ch[i];
      count++;
    }
  }
  return count ? Math.sqrt(sumSq / count) : 0;
}

export function toDb(v) {
  return v > 0 ? 20 * Math.log10(v) : -Infinity;
}

export function scaleChannels(channels, gain) {
  return channels.map((ch) => {
    const out = new Float32Array(ch.length);
    for (let i = 0; i < ch.length; i++) out[i] = ch[i] * gain;
    return out;
  });
}

export function sumChannels(stems, frames, numChannels = 2) {
  const out = Array.from({ length: numChannels }, () => new Float32Array(frames));
  for (const stem of stems) {
    for (let c = 0; c < numChannels; c++) {
      const src = stem[Math.min(c, stem.length - 1)];
      const dst = out[c];
      const n = Math.min(frames, src.length);
      for (let i = 0; i < n; i++) dst[i] += src[i];
    }
  }
  return out;
}

/** Measure RMS of a section (seconds) for calibration. */
export function sectionRmsDb(channels, sampleRate, startSec, endSec) {
  const a = Math.max(0, Math.floor(startSec * sampleRate));
  const b = Math.min(channels[0].length, Math.ceil(endSec * sampleRate));
  let sumSq = 0;
  let count = 0;
  for (const ch of channels) {
    for (let i = a; i < b; i++) {
      sumSq += ch[i] * ch[i];
      count++;
    }
  }
  const rms = count ? Math.sqrt(sumSq / count) : 0;
  return toDb(rms);
}
