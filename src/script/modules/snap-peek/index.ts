import settings from '../../lib/settings';
import Module from '../../lib/module';
import { logError } from '../../lib/debug';
import { reportError } from '../../lib/report';
import { generateTagName } from '../../utils/document';
import { getSnapchatStore, getSnapchatWebpackModuleId, getSnapchatWebpackRequire } from '../../utils/snapchat';

// Downloads + decrypts an unopened snap's media with Snapchat's own helpers and shows it in our own overlay.
// Fetching media is not what marks a snap opened (mobile prefetches too); the viewed receipt is a separate
// message-update sent by Snapchat's player, which we never invoke. Verified: openedBy/playableSnapState unchanged.

const CONTAINER_ID = generateTagName();
const store = getSnapchatStore();

function findExport(needles: string[], key: string): any {
  const id = getSnapchatWebpackModuleId((module) => needles.every((needle) => module.includes(needle)));
  return id == null ? null : getSnapchatWebpackRequire()?.<any>(id)?.[key];
}

let helpers: {
  getSnapDoc: (message: any) => any;
  toMediaReference: (reference: any) => any;
  getMediaLayers: (snapDoc: any) => any[];
  importKey: (key: Uint8Array, iv: Uint8Array) => Promise<CryptoKey>;
  downloadAndDecrypt: (contentObject: Uint8Array, context: string, key: CryptoKey) => Promise<ArrayBuffer>;
  unzipSnap: (data: ArrayBuffer) => Promise<{ mediaArrayBuffer: ArrayBuffer; overlayArrayBuffer?: ArrayBuffer } | null>;
} | null = null;

function getHelpers() {
  if (helpers != null) return helpers;
  const found = {
    getSnapDoc: findExport(['chat_snap_play_once_missing_duration', 'ViewableOnWeb'], '_Q'),
    toMediaReference: findExport(['Please ensure video uses H264 encoding', 'get_audio_info_attempt'], 'pU'),
    getMediaLayers: findExport(['snapdoc_media_missing_list_id'], 'z'),
    importKey: findExport(['crypto.subtle.importKey', 'AES-CBC'], 'Am'),
    downloadAndDecrypt: findExport(['media_download_total_latency', 'forceRefresh=True'], 'V'),
    unzipSnap: findExport(['Please ensure video uses H264 encoding', 'get_audio_info_attempt'], 'qe'),
  };
  const missing = Object.entries(found).filter(([, fn]) => typeof fn !== 'function');
  if (missing.length > 0) {
    logError('Snap Peek: Snapchat internals not found:', missing.map(([name]) => name).join(', '));
    return null;
  }
  helpers = found;
  return helpers;
}

function isUnopenedIncomingSnap(message: any) {
  const myId = store.getState().auth?.userId;
  return (
    message?.messageContent?.contentType === 1 &&
    message.messageContent.remoteMediaReferences?.length > 0 &&
    message.metadata?.openedBy?.length === 0 &&
    String(message.senderId?.str ?? message.senderId) !== String(myId?.str ?? myId)
  );
}

function getUnopenedSnaps(conversationUuid: string) {
  const messages = store.getState().messaging.conversations[conversationUuid]?.messages;
  return messages == null ? [] : [...messages.values()].filter(isUnopenedIncomingSnap);
}

interface SnapMedia {
  url: string;
  isVideo: boolean;
  overlayUrl?: string;
}

// "PK\x03\x04": snaps with text/stickers/drawings arrive as a zip of `media~` + `overlay~` (PNG), even when
// the snapdoc says zipped=false.
function isZip(buffer: ArrayBuffer) {
  const head = new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength));
  return head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
}

async function decryptSnap(message: any): Promise<SnapMedia[]> {
  const h = getHelpers();
  if (h == null) throw new Error('Snapchat internals not found');

  const snapDoc = h.getSnapDoc(message);
  const remote = message.messageContent.remoteMediaReferences[0];
  const resolved = { ...snapDoc, mediaReferences: remote.mediaReferences.map(h.toMediaReference) };

  return Promise.all(
    h.getMediaLayers(resolved).map(async ({ mediaMetadata, mediaReference }) => {
      const { key, iv } = mediaMetadata.encryptionInfo;
      const cryptoKey = await h.importKey(key, iv);
      let buffer = await h.downloadAndDecrypt(mediaReference.contentObject, 'chat_snap', cryptoKey);
      let overlay: ArrayBuffer | undefined;
      if (isZip(buffer)) {
        const unzipped = await h.unzipSnap(buffer);
        if (unzipped == null) throw new Error('Could not unzip snap');
        buffer = unzipped.mediaArrayBuffer;
        overlay = unzipped.overlayArrayBuffer;
      }
      const isVideo = mediaMetadata.type === 'Video';
      return {
        url: URL.createObjectURL(new Blob([buffer], { type: isVideo ? 'video/mp4' : 'image/jpeg' })),
        isVideo,
        overlayUrl: overlay && URL.createObjectURL(new Blob([overlay], { type: 'image/png' })),
      };
    }),
  );
}

function closeOverlay() {
  const overlay = document.getElementById(`${CONTAINER_ID}-overlay`);
  overlay
    ?.querySelectorAll<HTMLImageElement | HTMLVideoElement>('img, video')
    .forEach((el) => URL.revokeObjectURL(el.src));
  overlay?.remove();
}

function onKeyDown(event: KeyboardEvent) {
  if (event.key === 'Escape') closeOverlay();
}

// Feed rows whose status shows an unopened snap ("New Snap", "Received" with the snap icon, etc.).
function rowShowsNewSnap(status: Element) {
  return /\bNew Snaps?\b/i.test(status.textContent ?? '');
}

async function loadSnaps(conversationUuid: string) {
  const messaging = store.getState().messaging;
  if (messaging.conversations[conversationUuid]?.messages == null) {
    const conversationId = Object.values(messaging.feed ?? {}).find(
      (item: any) => item.conversationId?.str === conversationUuid,
    ) as any;
    // Fetches + stores messages only; read receipts are a separate call (displayedMessages) we never make.
    if (conversationId != null) await messaging.paginateMessages(conversationId.conversationId);
  }
  return getUnopenedSnaps(conversationUuid);
}

// `getSnaps` loads lazily so the overlay can show "Loading…" first.
async function peek(getSnaps: () => Promise<any[]>) {
  closeOverlay();
  const overlay = document.createElement('div');
  overlay.id = `${CONTAINER_ID}-overlay`;
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-label', 'Snap preview');
  overlay.style.cssText =
    'position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.85);display:flex;gap:12px;align-items:center;justify-content:center;overflow:auto;padding:24px;color:#fff;font:14px sans-serif';
  overlay.textContent = 'Loading snap…';
  overlay.addEventListener('click', (event) => event.target === overlay && closeOverlay());
  document.body.appendChild(overlay);

  try {
    const snaps = await getSnaps();
    if (snaps.length === 0) {
      overlay.textContent = 'No unopened snaps found in this chat.';
      return;
    }
    const media = (await Promise.all(snaps.map(decryptSnap))).flat();
    overlay.textContent = '';
    for (const { url, isVideo, overlayUrl } of media) {
      const frame = document.createElement('div');
      frame.style.cssText = 'position:relative;display:inline-flex;max-height:90vh;max-width:90vw';
      const el = document.createElement(isVideo ? 'video' : 'img');
      el.src = url;
      el.style.cssText = 'max-height:90vh;max-width:90vw;border-radius:12px;display:block';
      if (el instanceof HTMLVideoElement) {
        el.controls = true;
        el.autoplay = true;
        el.loop = true;
      } else {
        el.alt = 'Snap preview';
      }
      frame.appendChild(el);
      if (overlayUrl != null) {
        // Text/stickers/drawing layer; pointer-events:none keeps the video controls usable.
        const layer = document.createElement('img');
        layer.src = overlayUrl;
        layer.alt = '';
        layer.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;border-radius:12px';
        frame.appendChild(layer);
      }
      overlay.appendChild(frame);
    }
  } catch (error) {
    reportError('Snap Peek could not load this snap', error);
    overlay.textContent = 'Cloakchat: could not load this snap.';
  }
}

function createPeekButton(onPeek: () => void, style: string) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.ccPeek = '';
  button.textContent = 'Peek';
  button.title = 'View this snap without marking it opened';
  button.setAttribute('aria-label', 'Peek at snap without opening');
  button.style.cssText = style;
  // Feed rows / snap cards act on pointer/mouse down, before `click` fires; swallow those too.
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
    button.addEventListener(type, (event) => event.stopPropagation());
  }
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    event.preventDefault();
    onPeek();
  });
  return button;
}

const FEED_BUTTON_STYLE =
  'margin-left:6px;padding:0 6px;border:1px solid currentColor;border-radius:8px;background:none;color:#0fadff;font:inherit;cursor:pointer';

// The in-chat snap card is React component J7({ baseMessage, snapMessage, ... }); `baseMessage` is the raw message
// (`snapMessage` is a derived view-state summary). Read it off the fiber tree.
function getCardSnapMessage(card: Element): any {
  const fiberKey = Object.keys(card).find((key) => key.startsWith('__reactFiber$'));
  // ponytail: depth cap of 15 fibers; raise if Snapchat nests the card deeper
  let fiber = fiberKey ? (card as any)[fiberKey] : null;
  for (let depth = 0; fiber != null && depth < 15; depth++, fiber = fiber.return) {
    const message = fiber.memoizedProps?.baseMessage;
    if (message?.messageContent != null) return message;
  }
  return null;
}

function injectChatButtons() {
  // ponytail: `.vwM69` is Snapchat's minified snap-envelope class; re-find it via the "New Snap" string if it changes
  for (const card of document.querySelectorAll<HTMLElement>('.vwM69')) {
    const existing = card.querySelector('[data-cc-peek]');
    const message = getCardSnapMessage(card);
    if (!isUnopenedIncomingSnap(message)) {
      existing?.remove();
      continue;
    }
    if (existing != null) continue;
    // Inline after the "New Snap" title; the card's right edge holds Snapchat's reply/replay/save actions.
    const title = card.querySelector('.mZgqh');
    if (title == null) continue;
    title.after(createPeekButton(() => peek(async () => [message]), FEED_BUTTON_STYLE));
  }
}

function injectButtons() {
  injectChatButtons();
  for (const row of document.querySelectorAll<HTMLElement>('[role="button"][aria-labelledby^="title-"]')) {
    const uuid = row.getAttribute('aria-labelledby')?.match(/^title-([0-9a-f-]{36})/)?.[1];
    const status = uuid ? row.querySelector(`[id="status-${uuid}"]`) : null;
    const existing = row.querySelector(`[data-cc-peek]`);
    const hasSnap = uuid != null && status != null && (rowShowsNewSnap(status) || getUnopenedSnaps(uuid).length > 0);

    if (!hasSnap) {
      existing?.remove();
      continue;
    }
    if (existing != null || status == null || uuid == null) continue;

    status.after(createPeekButton(() => peek(() => loadSnaps(uuid)), FEED_BUTTON_STYLE));
  }
}

let observer: MutationObserver | null = null;

class SnapPeek extends Module {
  constructor() {
    super('Snap Peek');
    settings.on('SNAP_PEEK.setting:update', () => this.load());
  }

  load() {
    const enabled = settings.getSetting('SNAP_PEEK');

    if (enabled && observer == null) {
      observer = new MutationObserver(injectButtons);
      observer.observe(document.body, { childList: true, subtree: true });
      document.addEventListener('keydown', onKeyDown);
      injectButtons();
    }

    if (!enabled && observer != null) {
      observer.disconnect();
      observer = null;
      document.removeEventListener('keydown', onKeyDown);
      closeOverlay();
      document.querySelectorAll('[data-cc-peek]').forEach((el) => el.remove());
    }
  }
}

export default new SnapPeek();
