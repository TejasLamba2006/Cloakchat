# Repository Guidelines

## Project Overview

Cloakchat is a browser extension that patches Snapchat Web: screenshot/presence bypass, media saving, voice notes, Send Studio (drop a file, send it as a snap, voice note or chat media), anti-delete, snap peek, and more. It ships as a Chrome MV3 extension, a Firefox MV2 addon, and a userscript, all built from one TypeScript source tree. It runs inside Snapchat's own page (MAIN world) and monkey-patches Snapchat's internals. It is not affiliated with Snap Inc.

`docs/snapchat-web-internals.md` holds the research on Snapchat's bundle, store, messaging engine and feature flags. Read it before touching Snapchat internals, and add to it when you learn something new. Sections: 1 getting in (webpack, store), 2 page/worker architecture, 3 messages and media, 4 the "using Snapchat for Web" notice, 5 feature flags (COF), 6 server user properties, 7 engine tweaks, 8 other findings and dead ends.

## Architecture & Data Flow

```
Snapchat page loads
 └─ src/script/index.ts   (host guard: web.snapchat.com, www.snapchat.com/web*)
     ├─ patches/*.ts       imported immediately, to run before Snapchat's code
     └─ modules/**/index.ts  run on DOMContentLoaded
```

- **Patches vs modules.** Patches (`src/script/patches/`) wrap globals that Snapchat uses early (today: `BroadcastChannel` for cross-tab; the user agent and camera/mic permission query on Firefox). Modules wait for `DOMContentLoaded` so Snapchat's store exists. **If the page is already `complete`, patches are skipped and modules load at once**, so anything that must run early belongs in a patch and cannot be assumed to run on late injection.
- **Two halves in Snapchat.** Page JavaScript renders UI and owns a zustand-style store (Immer-frozen). A 13.8 MB WebAssembly messaging engine runs in a Web Worker (`messaging-wasm-worker`) and does sync, encryption, and sending. Message bodies are encrypted inside the engine, so features act on the store, on callbacks, or on the worker's network calls, not on message text in transit.
- **Reaching Snapchat internals** (`src/script/utils/snapchat.ts`): push a fake chunk into `window.webpackChunk_snapchat_web_calling_app` to get webpack's `require`, then find modules by **substring-matching their stringified source** (e.g. `'broadcastTypingActivity'`). Helpers: `getSnapchatStore()`, `getCofStore()`, `getSnapchatWebpackRequire()`, `getConversation()`, `getSnapchatPublicUser()`. Never use module ids; they change on every Snapchat deploy. These string predicates are the fragile part: when a feature breaks after a Snapchat deploy, check them first.
- **Typical feature**: save the original store function in a module-level variable, replace it (through `store.setState`), restore it when the setting is turned off. See `modules/presence-detection/index.ts`.
- **Feature flags** (COF): wrap `getClientCofValue` and return `{ ...original, value }`. See `modules/condition-onset-flags/index.ts`. The store's own `overrides` field is compiled out and does nothing.
- **Worker code injection** is possible (wrap `URL.createObjectURL` and `Worker`, prepend a prelude to the `messaging-wasm-worker` blob) but nothing uses it now. `docs/snapchat-web-internals.md` section 2 says how, and section 4 records the one thing we tried it for.
- **Known dead ends** (do not retry without new evidence): hiding the "is using Snapchat for Web" notice from recipients (the server adds it, section 4), and loading snaps marked mobile-only (the server sends no media to web, section 8).
- **Isolated content script**: `src/update-check` runs outside the page world, because Snapchat's CSP blocks `api.github.com` for page code. Chrome and Firefox only; the userscript updates through `@updateURL`. Anything else that needs a non-Snapchat host belongs there too.
- **Engine tweaks**: `modules/engine-tweaks` merges `localStorage.cc_engine_tweaks` (`{"<id>":"<value>"}`) into the engine's startup tweak map. Research tool, no UI.

## Key Directories

- `src/script/patches/`: early patches (cross-tab, firefox).
- `src/script/modules/<kebab-name>/`: one feature each, `index.ts` exports `new X()`.
- `src/script/modules/settings-menu/`: settings UI (Preact). `settings.ts` is the table of every setting, `menu.tsx` draws it.
- `src/script/lib/`: `module.ts` (base class), `settings.ts`, `constants.ts` (IDs and defaults), `notice.ts` (message card), `report.ts` (error card with "Report on Discord").
- `src/script/utils/`: Snapchat access helpers.
- Modules whose name hides what they do: `condition-onset-flags` (all feature-flag settings), `message-content` (media upload as snap, video upload, save policy), `provenance-constants` (send snaps as mobile), `unsupported-messages` (sticker rendering), `media-restrictions` (file size limit).
- `src/types/`: shared types (`client.ts` has `SettingModule`).
- `src/inject/`: Firefox-only script-tag injector. `src/hot-reload/`: dev-only service worker.
- `scripts/`: esbuild scripts per target. `public/`: icons and static assets (build output goes to `public/build/`).
- `docs/`: research notes.

## Development Commands

| Action | Command |
|---|---|
| Dev (Chrome, watch + hot reload) | `npm start` |
| Build | `npm run build:chrome` / `build:firefox` / `build:userscript` |
| Package zips | `npm run package:chrome` / `package:firefox` (needs the `zip` binary) |
| Lint / fix | `npm run lint` / `npm run lint:fix` |
| Firefox manifest lint | `npm run manifest-lint` (after a Firefox build) |
| Type check | `npx tsc --noEmit` (not part of any script or CI) |

- Every build runs `rm -rf public/build/` and rewrites `public/manifest.json`. Only one target's output exists at a time. Both are gitignored.
- Manifests are written inline in each `scripts/*.js` file. Change them there, never in `public/manifest.json`.
- `npm start` builds unminified, watches `src/script`, and runs a WebSocket server on `HMR_PORT`. The dev manifest has no content script: the `hot-reload` service worker injects `build/script.js` into the MAIN world and reloads Snapchat tabs after a rebuild. Load `/public` unpacked at `chrome://extensions`, open `https://www.snapchat.com/web`, and disable any other Cloakchat install.
- **HMR port:** `.env` sets `HMR_PORT=9292`. Without `.env`, `scripts/dev.js` falls back to 8080 while `src/hot-reload` falls back to 9292, so they would not connect. Keep `.env`.

## Code Conventions & Common Patterns

- **Formatting:** Prettier, 120 columns, single quotes, trailing commas. `npm run lint` ignores `src/**/*.{ts,tsx}` in ESLint, so on source files it is effectively Prettier only. `lint:fix` runs Prettier only.
- **Naming:** kebab-case feature directories, PascalCase classes and components, camelCase functions. Setting IDs are `SCREAMING_SNAKE` strings.
- **Module contract** (`lib/module.ts`): subclasses call `super('<Name>')` and implement `load()`. The base constructor calls `load()` **before subclass field initializers run**, so the first `load()` must not read instance fields. Re-run `load()` from `settings.on('<ID>.setting:update', ...)` and store `subscribe`. Errors in the first `load()` are caught and shown through `reportError`; later calls are not caught.
- **Settings:** IDs and `defaultSettingValues` live in `lib/constants.ts`. `settings.getSetting()` writes the default when missing. Storage key is `cc_settings` (localStorage, cookie fallback); keys saved under the old `bs_` prefix are copied once on first load (`lib/storage.ts`). Do not build on `@deprecated` IDs (`HIDE_BITMOJI`, `MOBILE_BITMOJI`, `AUTO_SAVE_CHATS`, `PREVENT_CHAT_READ_RECEIPTS`); use `BITMOJI_PRESENCE` and `CHAT_HANDLING`. `ChatHandling.NO_READ_RECEIPTS` has no implementation, so do not advertise reading chats without a receipt.
- **Adding a feature:** (1) add the ID and default to `lib/constants.ts`; (2) create `modules/<name>/index.ts` exporting `new X()`; (3) add an entry to `SETTINGS` in `modules/settings-menu/settings.ts`: a section, a plain name and description, and search keywords. It becomes a switch unless you give it `options`. Name it by what turning it on does.
- **Buttons in the chat bar:** place them with `getChatBar()` (`utils/document.ts`) and copy its `rightButton` class. Snapchat's class fills every `path` in the button, so outline icons need `style="fill:none"` on the path.
- **Store writes:** the state is Immer-frozen. Mutating a value from `getState()` throws `[Immer] minified error nr: 2`. Go through `store.setState`, with a draft callback (`draft => { ... }`) or a new slice object.
- **UI:** JSX is standard React, compiled against Preact (`react` and `react-dom` aliased to `preact/compat`). The settings UI mounts in a **closed** shadow root, so DOM queries and clicks from outside it fail; use the in-UI search box or storage. `.scss` imports resolve to CSS **text strings** that you inject yourself, not CSS modules.
- **Async/errors:** plain `async/await`; cache promises for one-time setup (see `anti-delete/db.ts` caching its IndexedDB open promise). Guards sit at boundaries (webpack lookup, parsing, network); internal code trusts its types. Reading a Snapchat value that may be missing should fail soft and log, not crash the page.
- **Telling the user something failed:** never `alert()`. Use `reportError(title, error)` when an action the user asked for failed, `showNotice` for things they can fix themselves (no chat open, microphone blocked), and `logError` for background failures. Reports are pasted in a public Discord, so never put names or message text in the title.
- **Comments:** only the why that code cannot show. Mark deliberate shortcuts with `shortcut: <limit>, <when to upgrade>`.

## Important Files

- `src/script/index.ts`: load order and host guard.
- `src/script/utils/snapchat.ts`: all webpack/store lookups.
- `src/script/lib/constants.ts`, `lib/settings.ts`, `lib/module.ts`: settings and module core.
- `src/script/patches/cross-tab.ts`: lets several Snapchat tabs stay open.
- `src/script/modules/voice-note/`: record/pause/preview/send. `aac.ts` re-encodes to AAC and is shared with Send Studio. It always uses the bundled encoder, because Chrome's native one on Windows rejects our 64 kbps.
- `src/script/modules/send-studio/`: `studio.tsx` (UI), `send.ts` (recipients and sending), `probe.ts` (file inspection).
- `src/script/modules/anti-delete/db.ts`: IndexedDB `cloakchat`, with a one-time copy from the old `betterchat` database.
- `scripts/chrome.js`, `firefox.js`, `userscript.js`, `dev.js`: separate esbuild configs, duplicated by design; keep them in step.
- `CHANGELOG.md`, `docs/snapchat-web-internals.md`: update both when you ship or learn something.

## Runtime/Tooling Preferences

- **Node 20** (`.node-version` 20.10.0) and **npm** (lockfile v3). No `engines` or `packageManager` field. CI uses Node 20 and `npm ci`, so keep `package-lock.json` in step with `package.json`.
- esbuild with import-glob, esbuild-sass-plugin and LightningCSS; targets `chrome58` and `firefox58`. No sourcemaps.
- `npm install` may report esbuild's postinstall as blocked; builds still work.
- Heavy dependencies: `mediabunny` and `@mediabunny/aac-encoder` (FFmpeg AAC as WebAssembly, MPL-2.0) added about 1.7 MB to `script.js` (now about 2 MB). It matters for Firefox add-on review, which flags the encoder's `eval`-based worker start.
- Git: default branch `main`, remote `TejasLamba2006/Cloakchat` (public). Push or change a release only when asked.
- Version comes from `package.json` (currently 1.6.0); bump it together with `package-lock.json` and the changelog heading. Unreleased work goes under `## [Unreleased]`.
- Tag releases exactly `v<major>.<minor>.<patch>`; the update notice ignores any other tag. After a release, bump `VERSION` and the sizes in the website's `src/app/Cloakchat/site.ts` (portfolio-v3), because the notice sends people there.
- Releases are GitHub release assets: `cloakchat-chrome-v<version>.zip`, `cloakchat-firefox-v<version>.zip` (the contents of `public/`) and `cloakchat.user.js` (from `public/build/userscript.js`). Build and zip one target at a time, since each build wipes the previous one.

## Testing & QA

- **There are no tests**, no test framework, and no test step in CI. Do not add any unless asked.
- CI (`.github/workflows/node.js.yml`): lint, build Chrome, build Firefox plus `manifest-lint`, build userscript. It does not run `tsc`. It triggers on pushes to `main`.
- Nothing type-checks automatically (esbuild strips types). `tsconfig.json` has `strict` and `noUncheckedIndexedAccess`; run `npx tsc --noEmit` yourself after edits (currently 0 errors).
- Browser and OS differ in codecs: Chrome on Linux has no native AAC encoder and Chrome on Windows has a restricted one. Check media code against both; stubbing `AudioEncoder.isConfigSupported` is enough to simulate Windows.
- Verify behaviour in a real browser: build, load `/public` unpacked, open Snapchat Web, and check the feature. Many features touch other people's chats (sending messages, snaps, read state), so test against your own accounts or chats, and never auto-send real messages to friends.
- After a Snapchat deploy, re-check string-matched module lookups first.
