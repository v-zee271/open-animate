import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Write planar float channels ([-1, 1]) to a PCM WAV file.
 * @param {string} filePath
 * @param {Float32Array[]} channels
 * @param {number} sampleRate
 * @param {16|24} bitDepth
 */
export async function writeWav(filePath, channels, sampleRate, bitDepth = 24) {
  if (![16, 24].includes(bitDepth)) throw new Error(`Unsupported bit depth: ${bitDepth}`);
  if (!channels.length) throw new Error('No channels provided');

  const numChannels = channels.length;
  const numFrames = channels[0].length;
  for (const ch of channels) {
    if (ch.length !== numFrames) throw new Error('Channels must have equal length');
  }

  const bytesPerSample = bitDepth / 8;
  const dataSize = numFrames * numChannels * bytesPerSample;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16); // fmt chunk size
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * numChannels * bytesPerSample, 28); // byte rate
  buffer.writeUInt16LE(numChannels * bytesPerSample, 32); // block align
  buffer.writeUInt16LE(bitDepth, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);

  let offset = 44;
  if (bitDepth === 16) {
    for (let i = 0; i < numFrames; i++) {
      for (let c = 0; c < numChannels; c++) {
        const v = Math.max(-1, Math.min(1, channels[c][i]));
        buffer.writeInt16LE(Math.round(v * 32767), offset);
        offset += 2;
      }
    }
  } else {
    for (let i = 0; i < numFrames; i++) {
      for (let c = 0; c < numChannels; c++) {
        const v = Math.max(-1, Math.min(1, channels[c][i]));
        const n = Math.max(-8388608, Math.min(8388607, Math.round(v * 8388607)));
        buffer.writeIntLE(n, offset, 3);
        offset += 3;
      }
    }
  }

  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, buffer);
  return {
    filePath,
    sampleRate,
    bitDepth,
    numChannels,
    numFrames,
    duration: numFrames / sampleRate,
    sizeBytes: buffer.length,
  };
}
