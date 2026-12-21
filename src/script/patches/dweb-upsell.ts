// Block the "IS USING SNAPCHAT FOR WEB" status message (dwebUpsell).
//
// The WASM messaging engine sends a STATUS/dwebUpsell message the first time you message a chat from web.
// It's encrypted before it leaves, so we can't match the content in transit. Instead we attack two layers:
//
// 1. TRANSPORT: Wrap the Worker constructor so the messaging-wasm-worker gets a patched `fetch` that inspects
//    CreateContentMessage gRPC requests. The unencrypted proto envelope has a `content_type` field (field 4,
//    subfield 2 as a varint). STATUS messages use content_type=7. We drop those silently.
//    Risk: drops ALL outgoing status messages (streak reminders, chat wallpaper changes, etc.), not just the
//    upsell. In practice, web doesn't create those — only the upsell.
//
// 2. STORE: The module in `unsupported-messages` already patches the MessageContent proto decoder. Here we
//    also filter dwebUpsell from the store so it never appears in the chat even if it arrives from the server
//    (e.g. from a previous session, or if the transport block fails).

import settings from '../lib/settings';
import { getSnapchatStore, getSnapchatWebpackModuleId, getSnapchatWebpackRequire } from '../utils/snapchat';

const STATUS_CONTENT_TYPE = 7;

// ── Layer 1: Transport block (Worker fetch interceptor) ──────────────────────

// ponytail: wrapping Worker is fragile if Snapchat changes the blob-URL pattern or worker name.
// If the extension breaks on load, check here first.
(() => {
  // Snapchat creates the messaging worker from a blob: `importScripts("<chunk url>")`.
  // The blob URL is revoked immediately after `new Worker()`, so we must read it synchronously
  // before the original constructor runs.
  const origCreateObjectURL = URL.createObjectURL;
  const blobText = new Map<string, string>();

  URL.createObjectURL = function (obj: Blob | MediaSource) {
    const url = origCreateObjectURL.apply(this, arguments as any);
    try {
      if (obj instanceof Blob && obj.size < 2000 && /javascript/.test(obj.type)) {
        const xhr = new XMLHttpRequest();
        xhr.open('GET', url, false);
        xhr.send();
        blobText.set(url, xhr.responseText);
      }
    } catch {
      // Non-critical: if reading fails, the worker runs without the patch.
    }
    return url;
  };

  // The injected code runs inside the worker before the messaging chunk loads.
  // It wraps fetch() to intercept CreateContentMessage gRPC calls.
  const WORKER_PRELUDE = `(() => {
    const origFetch = self.fetch;
    // Read a varint from a Uint8Array at position i. Returns [value, newPosition].
    function readVarint(buf, pos) {
      let result = 0, shift = 0;
      while (pos < buf.length) {
        const b = buf[pos++];
        result |= (b & 0x7f) << shift;
        if (!(b & 0x80)) return [result, pos];
        shift += 7;
      }
      return [result, pos];
    }
    // Parse top-level protobuf fields from a gRPC frame (skip 5-byte header).
    function parseTopFields(buf) {
      const fields = {};
      let i = 5; // skip gRPC header
      while (i < buf.length) {
        const [tag, p1] = readVarint(buf, i); i = p1;
        const fieldNum = tag >>> 3, wireType = tag & 7;
        if (wireType === 2) { const [len, p2] = readVarint(buf, i); i = p2; fields[fieldNum] = buf.slice(i, i + len); i += len; }
        else if (wireType === 0) { const [val, p2] = readVarint(buf, i); i = p2; fields[fieldNum] = val; }
        else break;
      }
      return fields;
    }
    // Parse subfields of a length-delimited field.
    function parseSubFields(buf) {
      const fields = {};
      let i = 0;
      while (i < buf.length) {
        const [tag, p1] = readVarint(buf, i); i = p1;
        const fieldNum = tag >>> 3, wireType = tag & 7;
        if (wireType === 2) { const [len, p2] = readVarint(buf, i); i = p2; fields[fieldNum] = buf.slice(i, i + len); i += len; }
        else if (wireType === 0) { const [val, p2] = readVarint(buf, i); i = p2; fields[fieldNum] = val; }
        else break;
      }
      return fields;
    }
    function isStatusMessage(body) {
      try {
        const bytes = body instanceof ArrayBuffer ? new Uint8Array(body) : body instanceof Uint8Array ? body : null;
        if (!bytes || bytes.length < 10) return false;
        const top = parseTopFields(bytes);
        // Field 4 is the message content envelope.
        if (!top[4]) return false;
        const content = parseSubFields(top[4]);
        // Field 2 in the content envelope is the content_type enum. STATUS = 7.
        return content[2] === ${STATUS_CONTENT_TYPE};
      } catch { return false; }
    }
    self.fetch = function(input, init) {
      try {
        const url = typeof input === 'string' ? input : input instanceof Request ? input.url : '';
        if (url.includes('/CreateContentMessage')) {
          const body = init?.body;
          const bytes = body instanceof ArrayBuffer ? new Uint8Array(body)
            : ArrayBuffer.isView(body) ? new Uint8Array(body.buffer, body.byteOffset, body.byteLength)
            : null;
          if (bytes && isStatusMessage(bytes)) {
            // Return a fake successful gRPC response so the WASM engine doesn't retry.
            // A minimal gRPC-web response: 0-byte data frame + trailers with grpc-status: 0.
            const trailers = new TextEncoder().encode('grpc-status: 0\\r\\n');
            const frame = new Uint8Array(5 + trailers.length);
            frame[0] = 0x80; // trailer frame
            const len = trailers.length;
            frame[1] = (len >> 24) & 0xff; frame[2] = (len >> 16) & 0xff; frame[3] = (len >> 8) & 0xff; frame[4] = len & 0xff;
            frame.set(trailers, 5);
            return Promise.resolve(new Response(frame, { status: 200, headers: { 'content-type': 'application/grpc-web+proto' } }));
          }
        }
      } catch {}
      return origFetch.apply(self, arguments);
    };
  })();\n`;

  const OrigWorker = window.Worker;

  window.Worker = function (url: string | URL, opts?: WorkerOptions) {
    let finalUrl = url;
    try {
      const urlStr = String(url);
      if (opts?.name === 'messaging-wasm-worker' && blobText.has(urlStr)) {
        finalUrl = origCreateObjectURL.call(
          URL,
          new Blob([WORKER_PRELUDE + blobText.get(urlStr)!], { type: 'application/javascript' }),
        );
      }
    } catch {
      // If patching fails, fall through to unpatched worker.
    }
    return new OrigWorker(finalUrl, opts);
  } as any;
  (window.Worker as any).prototype = OrigWorker.prototype;
})();

// ── Layer 2: Store filter (hide dwebUpsell from the UI) ──────────────────────

// Wait for the messaging store to initialise, then wrap `onConversationUpdated`.
// This runs as a module (DOMContentLoaded) rather than at patch time, because the store
// isn't available until Snapchat's code loads.
(() => {
  function isDwebUpsell(message: any): boolean {
    if (message?.messageContent?.contentType !== STATUS_CONTENT_TYPE) return false;
    try {
      const id = getSnapchatWebpackModuleId(
        (m) => m.includes('n.d(t,{v:()=>') && m.includes('liveLocationShare') && m.includes('externalMedia'),
      );
      const proto = id == null ? null : getSnapchatWebpackRequire()?.<any>(id)?.v;
      if (!proto) return false;
      const decoded = proto.decode(message.messageContent.content);
      return decoded.content?.statusMessage?.status?.$case === 'dwebUpsell';
    } catch {
      return false;
    }
  }

  function patchStore() {
    const store = getSnapchatStore();
    if (!store) return;

    // The messaging slice passes a callbacks object `b` to createMessagingSession.
    // `b.onConversationUpdated` receives new messages. We subscribe to the messaging state
    // and intercept the messages Map to strip dwebUpsell entries.
    // ponytail: always on when setting is true; check lazily because settings may not have loaded at patch time
    if (!settings.getSetting('HIDE_WEB_LABEL')) return;

    // The store uses Immer (frozen state). Mutating directly throws.
    // Use setState with a producer instead.
    store.subscribe(
      (state: any) => state.messaging.conversations,
      () => {
        store.setState((draft: any) => {
          for (const conv of Object.values(draft.messaging.conversations) as any[]) {
            if (!conv?.messages) continue;
            for (const [msgId, msg] of conv.messages) {
              if (isDwebUpsell(msg)) {
                conv.messages.delete(msgId);
              }
            }
          }
        });
      },
    );
  }

  // The store may not exist yet at patch time. Retry until it does.
  if (document.readyState === 'complete') {
    patchStore();
  } else {
    document.addEventListener('DOMContentLoaded', () => setTimeout(patchStore, 3000), { once: true });
  }
})();
