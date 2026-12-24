# Changelog

All notable changes to Cloakchat will be documented in this file.

## [1.6.0] - 2026-12-24

### Changed

- **New settings panel** — settings are grouped into Privacy, Messages, Sending, Browsing, Alerts and Cloakchat, with plainer names and a search that still finds the old ones. Privacy opens with what friends can't see and what they still can. Your saved settings carry over. Typing and story settings now read "Hide …", so on means hidden.
- **New recording bar** — recording a voice note replaces the text box with a bar that shows your voice as a waveform, with clear recording, paused and playback states.
- **New icon**, and update and error cards that match it. The settings button moved down the right edge so it no longer covers Snapchat's own tray.

### Fixed

- **Chat bar buttons** — the voice note and Send Studio buttons are now the same size and evenly spaced with Snapchat's emoji and image buttons, and the upload icon is no longer a solid blob.
- **Send files of any size** — turning it off failed with an error and left the size check disabled until a reload.

## [1.5.2] - 2026-12-24

### Added

- **Update notice** — once a day Cloakchat checks GitHub for a newer release and, if there is one, shows a card with a button to the install guide. "Later" hides it for 3 days. The userscript updates itself through Tampermonkey instead.
- **Report on Discord** — when something in Cloakchat fails, a card says what failed and offers "Report on Discord". It copies the version, browser and error (shown on the card, with chat and user ids removed) and opens the Discord server so you can paste it. Nothing is sent on its own.
- **Send Studio** — drop a photo, video or audio file on Snapchat Web (or use the new upload button next to the voice-note button) and a studio opens: preview it, choose how to send it (snap, voice note or chat media), tick any number of chats with search and Select all, and send. Snaps go through Snapchat's own `sendSnap`, voice notes through the voice-note path (audio is extracted from a video and re-encoded to AAC), chat media through `sendMediaMessage`. Each chat reports Sent or Failed on its own. HEVC video is flagged because this browser cannot play it. On by default; the switch is in the menu and the module takes over file drags while it is on.
- **Video fallback** — when a video in a chat will not play (typically HEVC from a phone, which Chrome without a platform decoder cannot play), a bar says why and links to the decrypted file instead of leaving a blank frame.

### Fixed

- **Voice notes failed to send on Windows** — "Cloakchat: voice note failed to send." appeared on every recording, and Send Studio voice notes failed the same way. Chrome on Windows has its own AAC encoder but only accepts 96, 128, 160 or 192 kbps, and voice notes are encoded at 64 kbps. The encoder bundled with Cloakchat is now used on every system.

### Removed

- **Hide "Using Snapchat Web"** — removed. It only hid the "IS USING SNAPCHAT FOR WEB" notice in your own chat view; the people you message still saw it. The transport block I wrote matched requests on a field that is not the content type and read the body from the wrong place, so it never dropped anything. Recording the real traffic showed why it cannot work from the browser: in a chat with no notice, one text produced exactly one message request, and the notice appeared in the same second with the next server message id, still there after a reload. Snapchat's servers add it when the first message comes from "Snapchat Web". Details in `docs/snapchat-web-internals.md` section 4.

## [1.5.1] - 2025-08-10

### Changed

- **Renamed to Cloakchat** — new name, icon, links and MIT licence (original copyright kept in `LICENSE`). Settings saved under the old `bs_` prefix and deleted messages saved in the old `betterchat` IndexedDB are copied over once on first load; the old data is left in place. `bc_engine_tweaks` is now `cc_engine_tweaks`, `BETTER_CHAT_DEV` is now `CLOAKCHAT_DEV`.

### Fixed

- **Bitmoji Hide** — was broken after Snapchat bundle update. The presence session factory moved from `talk.client.createPresenceSession` to `presence.createPresenceSession`. Patched to target the new location. Also fixed async handling — `createPresenceSession` is now an async method, so the proxy chains through the promise before neutering `activate`.
- **Presence Logging** — uncaught promise rejection when `peekingParticipants` or `typingParticipants` was undefined. Added null coalescing to both loops.
- **Voice notes unplayable on phones** — Chrome records Opus-in-MP4 (and Linux Chrome has no AAC encoder), but Snapchat's mobile apps only play AAC. Recordings are now re-encoded to AAC-LC in a regular MP4 via `mediabunny` + `@mediabunny/aac-encoder` (FFmpeg AAC as WASM) before sending. Adds ~1.7 MB to the bundle.
- **Upload as Snaps** — converted chat media to a snap by splicing protobuf bytes (`slice(2)`, byte 0 → `0x5a`). That only works while the snapdoc is <128 bytes; real snapdocs (~330 bytes) use multi-byte varint lengths, so the result was corrupt. Now decodes with Snapchat's own `MessageContent` codec and re-encodes as `snapdoc`.
- **Send Snaps as Mobile** — `DWEB_SNAP_SENDING_CONTEXT` is what *adds* the "sent from Snapchat Web" link + tappable sticker to snaps, so the override is now `false` (it previously returned a bare `true`, which Snapchat read as `undefined` and so happened to work). COF overrides now return a promise of `{ ...original, value }`.

### Removed

- **Private Stories** setting — the `DWEB_PRIVATE_STORIES_VIEWING` flag no longer exists in the Snapchat bundle; web story code handles `isPrivate` natively.

### Added

- **Dev logging** — set `CLOAKCHAT_DEV=true` when building to enable verbose `[Cloakchat]` console output. The dev server (`npm start`) enables this automatically. Production builds strip info/warn logs but keep errors visible.
- **Voice Notes** — mic button in the chat input row. While recording: discard (trash or Esc), pause/resume, live timer, stop-and-preview (play back before sending), send. Records `audio/mp4` via MediaRecorder and sends through Snapchat's own `messaging.sendVoiceNote`.
- **Video snaps** — "Upload Media as Snaps" (was "Upload Images as Snaps") now also accepts MP4/MOV/WebM: adds video types to Snapchat's upload allow-list and the file input's `accept`.
- **Snap stickers on web** — stickers from Snapchat's own packs (`creativeToolItem` → `snapSticker`) showed "Not Supported on Web" because the web sticker renderer has no `snapSticker` case. New `unsupported-messages` module wraps the shared `MessageContent.decode` and rewrites them into the `bitmojiSticker` shape, which renders `mediaContent.contentUrl` as an image. URLs restricted to `*.sc-cdn.net` / `*.snapchat.com`.
- **Snap Peek (experimental)** — "Peek" button on feed rows with a new snap. Downloads + decrypts the snap's media via Snapchat's own helpers and shows it in an overlay without playing it in Snapchat's viewer. Not guaranteed undetectable: one test snap later showed `openedBy: 1` for unconfirmed reasons; another peek left the snap unopened.
- **Hide "Using Snapchat Web"** — shipped in 1.5.1 but it never worked and has been removed (see Unreleased). It hid the notice only on your own screen.
- **Anti-Delete Messages** — messages other people delete are kept with a "Deleted by sender" label, and saved to IndexedDB (`cloakchat` / `deleted-messages`) so they come back after a reload. Edited messages show "Edited (N earlier versions)" (edit history is memory-only). Your own deletes are left alone.
- **Personalization Opt-Out** — forces `EU_DSA_PERSONALIZATION_ELIGIBLE` on, showing the EU-only "Why am I seeing this content?" menu on Spotlight everywhere. On by default.
- **Streak Keeper** (opt-in) — sends a 1×1 black snap to any streak expiring within 4 hours, checked every 30 minutes.
- **Web unlocks** (COF flag overrides in `condition-onset-flags`): Prevent Auto Reload (`DWEB_REFRESH_DURATION`, default on), Story Replies (`DWEB_STORIES_REPLY`), Block Ads (`DWEB_ENABLE_ADS`, default on), High Quality Snaps (`DWEB_CAMERA_QUALITY` → WebP @ 0.99, default on).

### Investigated

- **Voice notes** — found the full implementation path: `messaging.sendVoiceNote` wraps `XC` from module `56639`, which calls `ue(conversationId, options, audioBlob, userLocale, extra)`. It internally calls `URL.createObjectURL(audioBlob)`, then uses a decoder (`y.$i`) to extract duration. The feature gate appears to be the `DWEB_SNAP_SENDING_CONTEXT` COF flag — when enabled, web can send snaps with attachments. The underlying proto uses `voiceNoteContent` with `boltUrl`, `contentObject` (encrypted audio bytes), `key`, and `iv` fields. Sending works from in-page code; the `createObjectURL` failure observed during MCP testing is a cross-context limitation of the DevTools protocol, not a Snapchat restriction.

- **HEVC calls** (`ADL_ENABLE_HEVC_DWEB2`) — dead end. It's an A/B test (`ADL_ENABLE_HEVC_ON_WEB_TO_MOBILE`, off for this account), and Chrome on Linux has no HEVC encoder, decoder or WebRTC codec, so forcing it on would break calls.
- **Engine tweaks harness** — `engine-tweaks` module merges localStorage `cc_engine_tweaks` into the messaging engine's startup tweak map. Eight tweaks tested; all accepted, none produced a visible change on this account. Results in `docs/snapchat-web-internals.md`.
- **`KRAKEN_CLIENT_CONFIG`** — a base64 blob forwarded to the messaging engine as tweak `KRAKEN_CLIENT_CONFIG_COF_OVERRIDE64`; currently empty (`DEFAULT`). The engine also takes ~100 numbered tweaks (enum `QB`, module 20606), e.g. `ENABLE_AUTO_READ_WATERMARK`, `SNAP_REPLAY_DURATION_MS`, `ENABLE_VOICE_NOTE_TRANSCRIPTION`, `SPONSORED_SNAPS_ENABLED`, set in `initializeClient` (module 48017). Unexplored.

### Technical Notes

- Snapchat refactored their presence system: `PresenceServiceImpl` is now a class instead of a plain store object. Methods like `setAwayState`, `setScreenshotDetected`, and `broadcastTypingActivity` are now on the presence state directly, not nested under `talk.client`.
- `createPresenceSession` is an async method on the presence service that returns a promise — proxying it requires handling the resolved session, not the raw return value.
- Location spoofing module (`4401`) and notification module (`6018`) exist in the bundle but aren't exposed through the main store — could be hooked if needed for future features.
- `sendVoiceNote` signature: `(conversationId, _null, audioBlob, userLocale, _null)` → internally creates object URL, decodes audio duration, encrypts with `voiceNoteContent` proto, then calls `me(conversationId, null, {content, contentType: NOTE, ...})` to send.
- Voice note content proto (`tJ`) has fields: `boltUrl` (string), `contentObject` (bytes), `key` (bytes), `iv` (bytes).
- Module `56639` exports `XC` (the sendVoiceNote implementation) among many other client methods (`pn`, `wb`, `pe`, etc.).
