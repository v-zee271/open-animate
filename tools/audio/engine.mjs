import 'node-web-audio-api/polyfill.js';
import { OfflineAudioContext } from 'node-web-audio-api';
import * as Tone from 'tone';

export { Tone };

/**
 * Render a Tone.js graph offline using node-web-audio-api's OfflineAudioContext.
 * Tone.Offline() itself is incompatible with node-web-audio-api's native bindings
 * (it goes through standardized-audio-context); wrapping the native context in
 * Tone.OfflineContext directly works.
 */
export async function renderTone({ duration, sampleRate = 48000, channels = 2 }, build) {
  const frames = Math.max(1, Math.round(duration * sampleRate));
  const nativeContext = new OfflineAudioContext(channels, frames, sampleRate);
  const context = new Tone.OfflineContext(nativeContext);
  Tone.setContext(context);

  await build({ Tone, context, duration, sampleRate });

  const rendered = await context.render();
  const out = [];
  for (let c = 0; c < channels; c++) {
    out.push(Float32Array.from(rendered.getChannelData(c)));
  }
  return {
    channels: out,
    sampleRate: rendered.sampleRate,
    frames: rendered.length,
    duration: rendered.duration,
  };
}
