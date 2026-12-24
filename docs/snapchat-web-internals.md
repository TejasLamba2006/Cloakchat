# Snapchat Web internals — research notes

Everything we've found while building Cloakchat's features, in one place. Snapchat ships a minified bundle,
so **module ids and short names (`T.pn`, `Ke.t`, `84702`) change on every Snapchat deploy**. Code should find
things by a stable string inside the module source (see `src/script/utils/snapchat.ts`), never by id. Ids
below are from the build `Snapchat v14.33.0 (prod 18668c99)`, for reference only.

Status key: **Verified** = observed live in the browser. **Code-only** = read in the bundle, not exercised.
**Dead end** = tried and ruled out.

---

## 1. Getting in

| What | How | Where |
|---|---|---|
| webpack `require` | push a fake chunk into `window.webpackChunk_snapchat_web_calling_app` | `utils/snapchat.ts` |
| Main app store (zustand + Immer) | module containing `broadcastTypingActivity`, export with `getState` + `setState` | `getSnapchatStore()` |
| Feature-flag (COF) store | module containing `cof_targeting_query_attempt` | `getCofStore()` |
| Message content codec | module whose exports are only `{v}` and that mentions `liveLocationShare` + `externalMedia` | `message-content`, `unsupported-messages` |

Store slices: `auth, localSettings, messaging, notifications, user, wasm, talk, presence, media, cameraKit,
updates, tweaks, bugReport, urlPreview, feed, blizzard, emoji, friendStories, spotlight, mediaPlayer, plaza, games`.

**The store is Immer-frozen.** Mutating a value you got from `getState()` throws `[Immer] minified error nr: 2`.
Always write through `store.setState(draft => { ... })`.

---

## 2. Architecture: two halves

- **Page JavaScript** renders the UI and owns the store.
- **Messaging engine**: a ~13.8 MB WebAssembly binary running in a Web Worker named `messaging-wasm-worker`. It
  does sync, end-to-end encryption, and sends/receives messages. It talks to the page through Comlink.

The engine sends over two channels:
- gRPC-web `fetch` to `web.snapchat.com/messagingcoreservice.MessagingCoreService/<Method>`
  (methods seen: `CreateContentMessage`, `UpdateContentMessage`, `QueryMessageWindow`, `DeltaSync`,
  `BatchDeltaSync`, `SyncConversations`, `GetGroups`, `SendTypingNotification`, ...).
- WebSocket `wss://aws.duplex.snapchat.com/snapchat.gateway.Gateway/WebSocketConnect` (presence, live events).

**Message bodies are encrypted inside the engine before they leave.** You cannot read message text in transit.

### Getting code into the worker
Snapchat creates the worker from a tiny blob (`importScripts("<chunk url>")`) and revokes the blob URL right
after `new Worker()`. To inject code: wrap `URL.createObjectURL` to read small JS blobs synchronously (sync XHR
on a `blob:` URL works), then wrap `window.Worker` and, for `{ name: 'messaging-wasm-worker' }`, build a new blob
with our prelude + the original text. This must run as a **patch** (before
Snapchat's code); modules load too late.

---

## 3. Messages

### Shape (Verified)
`messaging.conversations[uuid].messages` is a `Map<bigint, message>`. A message:
```
{ descriptor: { conversationId: { id: Uint8Array, str }, messageId: bigint },
  senderId: { id, str },
  messageContent: { content: Uint8Array (protobuf), contentType, remoteMediaReferences, messageTypeMetadata, ... },
  metadata: { seenBy, openedBy, savedBy, screenShottedBy, screenRecordedBy, replayedByUsers, reactions,
              tombstone, createdAt: bigint, readAt: bigint, isEdited, isErasable, isSaveable, playableSnapState, ... },
  state, orderKey: bigint }
```
Messages are `structuredClone`-able (bigint + Uint8Array), so they store in IndexedDB as-is.

`contentType` enum (module `20606`, export `cM`): `SNAP 1, CHAT 2, EXTERNAL_MEDIA 3, SHARE 4, NOTE 5,
STICKER 6, STATUS 7, LOCATION 8, ... CREATIVE_TOOL_ITEM 15, ... POLL 31`.

### Updates from the engine (Verified)
Module `48017` builds the `messaging` slice. The engine calls
`onConversationUpdated(conversationId, conversation, updatedMessages, removedMessages)`; the store merges
`updatedMessages` and runs `messages.delete(id)` for each of `removedMessages`.
`onConversationRemoved(id)` deletes a whole conversation from the store (this is why a chat **vanishes** on web
when someone un-adds you).

Snapchat also sets `messages = undefined` when you leave a chat (`purgeConversationMessagesIfNotActive`), which
is not a deletion.

### Deletes leave a status message (Verified)
When someone deletes a message, a STATUS message `statusMessage.messageErase = { userId, messageType }` is added.
It says who deleted and what kind (1 = snap, 2 = chat), but not which message.

### Sending (Verified)
`messaging.sendTextMessage(conversationId, text)`, `sendVoiceNote(destination, blob, locale)`,
`sendSnap(destination, snap, cameraFeature, onStart, onOk, onErr, source)`, `sendMediaMessage(destination, blobs)`.
`destination = { conversations: [conversationId], stories: [], phoneNumbers: [], massSnaps: [] }`.
`sendSnap` reports failure through `onErr` and does not throw. A snap's media object is
`{ media: Blob, mediaType: 'Image'|'Video', hasAudio, loopPlayback, overlayMedia: undefined, videoCodec: undefined }`;
the camera-feature argument can be `'Conversation'` and the last argument (metrics `source`) any string.
`sendMediaMessage(destination, [File])` is chat media. A destination only needs `conversations: [conversationId]`;
`conversationId` objects come from `messaging.feed[uuid].conversationId`, participants are `{ id, str }` and names
come from `user.publicUsers` (a Map keyed by `{ id, str }`), `auth.userId` is a plain string. Send Studio uses these.
A video Snapchat cannot decode (HEVC on a browser with no decoder) fails in the player with
`MEDIA_ERR_SRC_NOT_SUPPORTED`; the file is an MP4 whose sample entry is `hvc1`.

### Voice notes (Verified)
Snapchat reads duration via `new Audio()`, so the file must be MP4 (WebM reports `Infinity`). Phones only play
**AAC**; Chrome records Opus, and Linux Chrome has no AAC encoder at all, so we re-encode with
`@mediabunny/aac-encoder` (WASM). Always use the bundled encoder: Chrome on Windows has a native one, but
`AudioEncoder.isConfigSupported` accepts only 96/128/160/192 kbps there (Chromium `audio_encoder.cc`), so our 64 kbps
failed with `no_encodable_target_codec`. Voice notes carry
`messageTypeMetadata.audioNoteMetadata = { allowsTranscription, transcriptions: [] }`.

### "Not Supported on Web" (Verified)
The bubble renderer (`z7` in `84702`) handles: text, sticker, externalMedia, familyCenterInvite, statusMessage,
note, share, snapReply, creativeToolItem, botResponse, snapdoc. Anything else throws `UnsupportedMessageError`
and shows the box. Snapchat's own sticker packs (`creativeToolItem → snapSticker`) were the case we hit; we
rewrite them into the `bitmojiSticker` shape at decode time.

### Snaps (Verified)
Media is downloaded and AES-CBC-decrypted by Snapchat's own helpers (`importKey` in the module with
`crypto.subtle.importKey`, download in the module with `media_download_total_latency`). Snaps with text,
stickers or drawings arrive as a **ZIP** (`media~` + `overlay~` PNG) even when the snapdoc says `zipped: false`;
unzip with export `qe` of the module containing `get_audio_info_attempt`.
Uploading chat media as a snap: decode `externalMedia`, re-encode as `snapdoc`. Splicing bytes breaks once the
snapdoc is ≥128 bytes (multi-byte length).

---

## 4. "IS USING SNAPCHAT FOR WEB" (Verified: added by the server, cannot be blocked from the page)

The first time you message a chat from web, the chat gets a STATUS message `statusMessage.dwebUpsell = {}`
(5 plaintext bytes, `42 03 8a 01 00`). The other person sees "IS USING SNAPCHAT FOR WEB".

**What was tried and why it failed.** An extension build (1.5.1) injected a `fetch` wrapper into the messaging
worker and dropped `CreateContentMessage` requests whose envelope field 4.2 equalled 7. It never dropped anything:
(1) the engine calls `fetch(new Request(...))`, so the body is on the Request, not in `init`; (2) envelope field 4.2
is not the content type (text reads 1, a voice note's first request reads 4). The notice then disappeared from the
local chat only because a store filter deleted it, which looked like success. The phone still showed it.

**What the traffic shows** (worker-side recorder, `fetch` + `WebSocket.send` of every request, Chrome 159 on Linux,
client header `x-snap-client-user-agent: SnapchatWeb/14.33.0 PROD (linux ...)`):

- Chat with no notice, first text sent: one `CreateContentMessage` (the text) and its 200 response. Afterwards the
  engine made `SendTypingNotification`, `UpdateConversation`, presence WebSocket frames and a telemetry POST.
  No second message request. The chat then held the text and the notice with consecutive ids (490/491 live, 3/4 after
  a reload), created within the same second, and the notice survived the reload.
- A later text in a chat that already has the notice: the same single request, no new notice.
- Message content is end-to-end encrypted in the engine; only an envelope is plaintext. The envelope of a text reads
  top-level fields `1 (18B), 2 (varint), 3 (key material), 4 (103B), 8 (20B)` and, inside 4, `{2:1, 3:71B, 4:<len>, 7:2}`.
  Field 4.4 is the encrypted content: 16 bytes more than the plaintext.

**Conclusion.** The browser sends no request that carries the notice. Snapchat's servers create it when they see a
first message from a client that identifies as Snapchat Web. Dropping the one request would drop the user's own
message. Not possible from the page.

**Untested idea, not shipped.** The server probably keys off the client identity header. Spoofing it might stop the
notice, but it could also break delivery or flag the account, and it cannot be tried without a chat that has never
been messaged from web (each such chat can be used once).

Re-recording: the worker-injection technique in section 2 can wrap `fetch` and `WebSocket.prototype.send` inside the
messaging worker and post what it sees to the page over a `BroadcastChannel`. The helper that did this was removed
with the feature.

Related: `HAS_USED_DWEB` is a server user property (key `DWEB_SEEN = 674`, overrides in localStorage `sup_overrides`).
It only drives the page's first-time UI. **Dead end** for blocking.

---

## 5. Feature flags (COF)

Read as `(await getClientCofValue(name, default)).value`. Overriding: wrap `getClientCofValue` and return a
promise of `{ ...original, value }`. The store's own `overrides` field is compiled out (`l=void t().overrides`),
so it does nothing. Live values come from `_targetingResponse.configResults` (58 configs for this account;
each has `configId`, `value`, `studyName`, `experimentId`). Country is in
`_targetingResponse.iso3166Alpha2CountryCodeFromRequestIp`.

| Flag | Default | Effect | Status |
|---|---|---|---|
| `DWEB_SNAP_SENDING_CONTEXT` | false | when true, snaps get a "sent from Snapchat Web" link + tappable sticker | Verified; we force **false** |
| `DWEB_REFRESH_DURATION` | 86400 s | idle page force-reload timer (setTimeout overflows past ~24.8 days) | Verified |
| `DWEB_STORIES_REPLY` | false | reply box on friends' stories | Code-only |
| `DWEB_ENABLE_ADS` | "disabled"/"enabled" | ads on web | Verified flag value |
| `DWEB_CAMERA_QUALITY` | "disabled" | "enabled" captures snaps as WebP @ 0.99 | Code-only |
| `EU_DSA_PERSONALIZATION_ELIGIBLE` | false | shows "Why am I seeing this content?" → personalization opt-out on Spotlight | Flag verified; menu not opened |
| `DWEB_GAMES_ENABLED` | "FALSE" | games tab | Code-only |
| `DWEB_POST_SNAP_CAPTURE` | off | post-snap-to-story picker | Code-only |
| `DWEB_VIDEO_SNAPS` | "enabled" | webcam video snaps | Verified value |
| `ADL_IGNORE_INCOMING_DUPLEX_CALL_REQUESTS` | false | ignore incoming calls instead of ringing | Code-only (read via the calling code's own `cofWrapper`, may not pass through our override) |
| `ADL_ENABLE_HEVC_DWEB2` | experiment, off here | HEVC video in calls | **Dead end**: Linux Chrome has no HEVC encode/decode and WebRTC offers no HEVC |
| `SNOWFALL_EASTER_EGG` | false | snowfall, 16–31 Dec only | Code-only |
| `DWEB_PRIVATE_STORIES_VIEWING`, `DWEB_SNAP_VIEWING` | — | no longer exist in the bundle | Removed |

Full list of flags the web bundle reads: module `48688` has the array of all COF names it fetches.

---

## 6. Server user properties (SUP)

Per-account properties stored on Snapchat's server, read in the page via `Ji(gt.<NAME>)` → `[value, setter]`.
Defined in `84702` (`const gt={HAS_USED_DWEB:...}`): `HAS_USED_DWEB`, `EU_DSA_PERSONALIZATION_OPT_OUT`,
`MERLIN_*_JIT_ACCEPTED_VERSION`, `PLUS_CUSTOM_ICON`, `BIPA_DISCLAIMER_ACCEPTED_POLICY_VERSION`,
`TOS_PROMPT_ACKED_VERSION`, `BITMOJI_PLAZA_SHOW_ACTIVITY_STATUS`, `HIDE_STREAKS`, `HIDE_STREAKS_PARENT_OVERRIDE`.
Local overrides: localStorage `sup_overrides`. Separately, `auth.setCoreUserPropertyOverride` overrides
`auth.me` fields (e.g. `snapchatPlusActiveTier`) in the UI only.

---

## 7. Messaging engine tweaks (Verified harness)

At startup the page calls `wasm.workerProxy.createMessagingSession(config, ...)`. `config.tweaks.tweaks` is a
`Map<number, string>` keyed by enum `QB` (module `20606`, ~100 entries). Web sets these:

| id | name | web value |
|---|---|---|
| 1 | END_TO_END_ENCRYPTION_KEY | `noop` |
| 17 | ARROYO_BACKEND_ENDPOINT_SELECTOR_KEY | `CUSTOM` |
| 18 | API_GATEWAY_CUSTOM_ENDPOINT_KEY | `https://web.snapchat.com` |
| 29 | FLOW_ORCHESTRATOR_STEP_TIMEOUT_MS_KEY | `30000` |
| 31 | MIN_MESSAGES_RETURNED_FROM_INITIAL_CONV_FETCH_KEY | `100` |
| 45 | FORCE_STEP_FAILURE_KEY | `0` |
| 69 | ENABLE_INACTIVE_CONV_DELEGATE_UPDATES | `false` |
| 143 / 144 | CALLBACK_QUERY / SYNC_ON_FEED_DELEGATE | `true` |
| 145 | FEED_PAGINATION_V4_ENABLED | `true` |
| 157 | ENABLE_FEED_SYNC_V4_CORRECTION | `true` |
| 164 | KRAKEN_CLIENT_CONFIG_COF_OVERRIDE64 | base64 of COF `KRAKEN_CLIENT_CONFIG` (empty: `DEFAULT`) |

**Harness:** `modules/engine-tweaks` wraps the Comlink proxy and merges entries from localStorage
`cc_engine_tweaks` (JSON `{"<id>": "<value>"}`) into the map. Applies on the next reload. The final map is
exposed as `window.__ccEngineTweaks` for checking. Wrapping works because the engine starts well after
`DOMContentLoaded` (WASM fetched at ~600 ms, page DOMContentLoaded at ~340 ms).

### Tested (2026-12-08, account country IN)

| id | name | set to | Engine accepted | Visible effect |
|---|---|---|---|---|
| 31 | MIN_MESSAGES_RETURNED_FROM_INITIAL_CONV_FETCH_KEY | 500 | yes | none measurable: no chat had >12 messages |
| 69 | ENABLE_INACTIVE_CONV_DELEGATE_UPDATES | true | yes | none seen; no errors |
| 130 | SURFACE_MEDIA_REFERENCE_URL | true | yes | none: media references still had no `url` |
| 137 | SPONSORED_SNAPS_ENABLED | false | yes | none: feed had 0 sponsored items before or after |
| 95 | ENABLE_VOICE_NOTE_TRANSCRIPTION | true | yes | none: `transcriptions` stayed empty (likely server-side) |
| 117 | ENABLE_TOP_GROUPS | true | yes | none: account has no groups |
| 160 | ENABLE_PUBLIC_GROUPS | true | yes | none seen |
| 89 | LIMIT_PINNED_CONVERSATION | 10 | yes | not exercised |

Messaging kept working with every combination; no console errors.

### Not tested, and why
- **Sends or changes things other people see:** `92 ENABLE_AUTO_READ_WATERMARK`, `93 ENABLE_AUTO_RELEASE_WATERMARK`
  (read-receipt timing), `88 CREATE_CONVOS_WITH_24HR_RETENTION`, `90 ENABLE_MIGRATING_ONE_ON_ONE_CONVOS_TO_24HR_RETENTION`
  (can change real chats' retention), `107 SNAP_REPLAY_DURATION_MS`. Need a test account and a second device.
- **Network/debug:** `3 CUSTOM_SERVER_CERTIFICATE_ROOT_KEY`, `4 GRPC_PROXY_KEY`, `47 USE_INSECURE_GRPC_CHANNEL_TYPE`,
  `18/20 *_CUSTOM_ENDPOINT_KEY`. Redirect or weaken the engine's connection; not useful as features.
- **Test-only by name:** `42/43 TEST_*_TIMEOUT_SECONDS_KEY`, `114 FAIL_DECRYPT_FOR_DUPLEX_SNAPS_TEST_ONLY`,
  `45/46/175 FORCE_*_FAILURE*`.
- **Ads internals:** `161, 168–172, 177, 178`.

---

## 8. Other findings

- **Streaks:** `feed[uuid].streakMetadata = { count, expirationTimestampMs, isFrozen }`. Every chat reports
  `count: 0` for this account, and the chat list's 🔥 badge reads the same field, so web either isn't sent
  streaks for this account or there are none.
- **Best friends:** `user.bestFriends` (array of `{ id, str }`), names via `user.publicUsers`.
- **Last active (Bitmoji Plaza):** `POST /ai-playground/api/getLastActiveUsers { user_id, user_ids }` returns
  `last_active` per user. Disabled in web by a hard-coded `false`. Users have a hide-activity property
  (`BITMOJI_PLAZA_SHOW_ACTIVITY_STATUS`); check it's respected before building anything on this. Code-only.
- **Game scores:** `POST /ai-playground/api/submitScore { user_id, game_id, score }`; no client-side check seen.
  Code-only; not built (cheating, easy to detect).
- **Viewing a snap without opening:** downloading media did not flip `openedBy` in tests; one test snap showed
  opened later for an unexplained reason. Not guaranteed undetectable.
- **Security policy:** Snapchat's CSP allows `blob:` workers and WebAssembly but blocks `fetch` to localhost.

- **Snaps web cannot open ("only for mobile"):** Verified on one real chat. The message sits in the store as
  `contentType: 1` with `content` of 0 bytes and `remoteMediaReferences: []`, so Snap Peek has nothing to download.
  The worker's `BatchDeltaSync` response carries the same event as wire content type `21` (the engine maps it to
  store type 1). Its envelope is `2=21 6[0] 7=1 9[..]` with no encrypted payload fields. Every other message in the
  same sync (text, media) carries `3[71]` and `4[24..211]`; the empty `6` is normal and means nothing. So the server
  sent a payload-less event. Ruled out: the client user agent. Rewriting `x-snap-client-user-agent` to an iOS value
  on the worker's gRPC calls returned HTTP 200 and byte-identical sync responses. The sync requests carry no content
  type capability list (`SyncConversations`: user id + one fixed32; `BatchDeltaSync`: per-conversation ids and sync
  tokens). The engine binary has no snap-content fetch RPC. Not checked: the `mcs-cof-ids-bin` request header.

### Dead ends
- HEVC calls (see flags).
- Blocking `dwebUpsell` via `HAS_USED_DWEB`, via dropping a request, or via a store filter (see section 4).
- Reading message text in transit (encrypted in the engine).
- `tweaks` store slice: an empty stub (`updateTweak: () => {}`).
- Showing a mobile-only snap (content type 21): the server sends no payload, whatever user agent is used.
