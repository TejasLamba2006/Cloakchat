import Module from '../../lib/module';
import { logError } from '../../lib/debug';

// Phones record HEVC (H.265) by default. Chrome only plays it when the platform provides a decoder, which Linux
// builds usually do not, so Snapchat's player stays on a blank frame (MEDIA_ERR_SRC_NOT_SUPPORTED). Nothing in a
// page can decode HEVC without shipping a decoder, so say why and hand over the decrypted file instead.
const ATTR = 'data-cc-video-fallback';
const SNIFF_BYTES = 800_000;

async function isHevc(url: string): Promise<boolean> {
  try {
    const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer()).subarray(0, SNIFF_BYTES);
    const text = new TextDecoder('latin1').decode(bytes);
    return text.includes('hvc1') || text.includes('hev1');
  } catch {
    return false;
  }
}

function showFallback(video: HTMLVideoElement, hevc: boolean) {
  const parent = video.parentElement;
  if (parent == null || parent.querySelector(`[${ATTR}]`) != null) return;
  if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';

  const wrap = document.createElement('div');
  wrap.setAttribute(ATTR, '');
  wrap.style.cssText =
    'position:absolute;left:0;right:0;bottom:8px;display:flex;justify-content:center;z-index:5;pointer-events:none;';

  const bar = document.createElement('div');
  bar.style.cssText =
    'pointer-events:auto;max-width:calc(100% - 16px);display:flex;gap:10px;align-items:center;flex-wrap:wrap;' +
    'justify-content:center;background:rgba(0,0,0,.78);color:#fff;font:600 13px/1.3 system-ui,sans-serif;' +
    'padding:8px 12px;border-radius:12px;';

  const text = document.createElement('span');
  text.textContent = hevc
    ? 'This browser cannot play this video (HEVC / H.265).'
    : 'This browser cannot play this video format.';

  const link = document.createElement('a');
  link.href = video.currentSrc;
  link.download = 'video.mp4';
  link.textContent = 'Download video';
  link.style.cssText = 'color:#0fadff;text-decoration:underline;white-space:nowrap;';

  bar.append(text, link);
  wrap.append(bar);
  parent.append(wrap);

  video.addEventListener('loadeddata', () => wrap.remove(), { once: true });
}

async function onVideoError(video: HTMLVideoElement) {
  // MEDIA_ERR_DECODE = 3, MEDIA_ERR_SRC_NOT_SUPPORTED = 4. Network and abort errors are Snapchat's to handle.
  const code = video.error?.code;
  if ((code !== 3 && code !== 4) || !video.currentSrc.startsWith('blob:')) return;
  try {
    showFallback(video, await isHevc(video.currentSrc));
  } catch (error) {
    logError('Video fallback failed:', error);
  }
}

class VideoFallback extends Module {
  constructor() {
    super('Video Fallback');
  }

  load() {
    // `error` does not bubble, so listen in the capture phase to see every <video> on the page.
    document.addEventListener(
      'error',
      (event) => {
        if (event.target instanceof HTMLVideoElement) onVideoError(event.target);
      },
      true,
    );
    document.querySelectorAll('video').forEach((video) => video.error != null && onVideoError(video));
  }
}

export default new VideoFallback();
