import { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output } from 'mediabunny';
import { registerAacEncoder } from '@mediabunny/aac-encoder';

// Snapchat's mobile apps only play AAC voice notes. Chrome's MediaRecorder emits Opus-in-MP4 (fragmented), and on
// Linux there is no native AAC encoder at all, so re-encode to AAC-LC in a regular (non-fragmented) MP4.
export async function toAacMp4(blob: Blob, { discardVideo = false } = {}): Promise<Blob> {
  // Always the bundled encoder: Chrome on Windows has a native one, but it rejects 64 kbps (only 96/128/160/192).
  registerAacEncoder();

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
