import { ALL_FORMATS, BlobSource, Input } from 'mediabunny';

export interface Probe {
  duration: number;
  hasAudio: boolean;
  hasVideo: boolean;
  videoCodec: string | null;
}

// Reads the container, not the pixels, so it is cheap even for a long video. Returns null for a file it cannot parse.
export async function probe(file: Blob): Promise<Probe | null> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const [video, audio, duration] = await Promise.all([
      input.getPrimaryVideoTrack(),
      input.getPrimaryAudioTrack(),
      input.computeDuration(),
    ]);
    return {
      duration,
      hasAudio: audio != null,
      hasVideo: video != null,
      videoCodec: (await video?.getCodec()) ?? null,
    };
  } catch {
    return null;
  } finally {
    input.dispose();
  }
}
