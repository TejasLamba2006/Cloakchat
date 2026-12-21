import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Conversion,
  Input,
  Mp4OutputFormat,
  Output,
  canEncodeAudio,
} from 'mediabunny';
import { registerAacEncoder } from '@mediabunny/aac-encoder';

// Snapchat's mobile apps only play AAC voice notes. Chrome's MediaRecorder emits Opus-in-MP4 (fragmented), and on
// Linux there is no native AAC encoder at all, so re-encode to AAC-LC in a regular (non-fragmented) MP4.
let encoderReady: Promise<void> | null = null;

function ensureAacEncoder() {
  encoderReady ??= canEncodeAudio('aac').then((native) => {
    if (!native) registerAacEncoder();
  });
  return encoderReady;
}

export async function toAacMp4(blob: Blob, { discardVideo = false } = {}): Promise<Blob> {
  await ensureAacEncoder();

  const target = new BufferTarget();
  const conversion = await Conversion.init({
    input: new Input({ source: new BlobSource(blob), formats: ALL_FORMATS }),
    output: new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target }),
    audio: { codec: 'aac', bitrate: 64_000, forceTranscode: true },
    video: discardVideo ? { discard: true } : undefined,
  });
  if (!conversion.isValid) {
    throw new Error(`AAC conversion invalid: ${conversion.discardedTracks.map((t) => t.reason).join(', ')}`);
  }
  await conversion.execute();
  if (target.buffer == null) throw new Error('AAC conversion produced no output');
  return new Blob([target.buffer], { type: 'audio/mp4' });
}
