# Repository Guidelines

## Project Overview

Cloakchat is a browser extension that patches Snapchat Web: screenshot/presence bypass, media saving, voice notes, anti-delete, snap peek, and more. It ships as a Chrome MV3 extension, a Firefox MV2 addon, and a userscript, all built from one TypeScript source tree. It runs inside Snapchat's own page (MAIN world) and monkey-patches Snapchat's internals. It is not affiliated with Snap Inc.

`docs/snapchat-web-internals.md` holds the research on Snapchat's bundle, store, messaging engine and feature flags. Read the latter before touching Snapchat internals, and add to it when you learn something new.

## Architecture & Data Flow

```
Snapchat page loads
 └─ src/script/index.ts   (host guard: web.snapchat.com, www.snapchat.com/web*)
     ├─ patches/*.ts       run immediately, synchronously, before Snapchat's code
     └─ modules/**/index.ts  run on DOMContentLoaded
```

- **Patches vs modules.** Patches (`src/script/patches/`) wrap globals that Snapchat uses early (`BroadcastChannel`, `Worker`, `URL.createObjectURL`, the user agent on Firefox). Modules wait for `DOMContentLoaded` so Snapchat's store exists. **If the page is already `complete`, patches are skipped and modules load at once**, so anything that must run early belongs in a patch and cannot be assumed to run on late injection.
- **Two halves in Snapchat.** Page JavaScript renders UI and owns a zustand-style store (Immer-frozen). A 13.8 MB WebAssembly messaging engine runs in a Web Worker (`messaging-wasm-worker`) and does sync, encryption, and sending. Message bodies are encrypted inside the engine, so features act on the store, on callbacks, or on the worker's network calls, not on message text in transit.
- **Reaching Snapchat internals** (`src/script/utils/snapchat.ts`): push a fake chunk into `window.webpackChunk_snapchat_web_calling_app` to get webpack's `require`, then find modules by **substring-matching their stringified source** (e.g. `'broadcastTypingActivity'`). Helpers: `getSnapchatStore()`, `getCofStore()`, `getSnapchatWebpackRequire()`, `getConversation()`, `getSnapchatPublicUser()`. Never use module ids; they change on every Snapchat deploy. These string predicates are the fragile part: when a feature breaks after a Snapchat deploy, check them first.
- **Typical feature**: save the original store function in a module-level variable, replace it (through `store.setState`), restore it when the setting is turned off. See `modules/presence-detection/index.ts`.
- **Feature flags** (COF): wrap `getClientCofValue` and return `{ ...original, value }`. See `modules/condition-onset-flags/index.ts`. The store's own `overrides` field is compiled out and does nothing.
- **Worker code injection** is possible (wrap `URL.createObjectURL` and `Worker`, prepend a prelude to the `messaging-wasm-worker` blob) but nothing uses it now. `docs/snapchat-web-internals.md` section 2 says how, and section 4 records the one thing we tried it for.
- **Engine tweaks**: `modules/engine-tweaks` merges `localStorage.cc_engine_tweaks` (`{"<id>":"<value>"}`) into the engine's startup tweak map. Research tool, no UI.

## Key Directories

- `src/script/patches/`: early patches (cross-tab, firefox).
- `src/script/modules/<kebab-name>/`: one feature each, `index.ts` exports `new X()`.
- `src/script/modules/settings-menu/`: settings UI (Preact), `components/settings/*.tsx` is one file per setting.
- `src/script/lib/`: `module.ts` (base class), `settings.ts`, `constants.ts` (IDs and defaults).
- `src/script/utils/`: Snapchat access helpers.
- `src/types/`: shared types (`client.ts` has `SettingModule`).
- `src/inject/`: Firefox-only script-tag injector. `src/hot-reload/`: dev-only service worker.
- `scripts/`: esbuild scripts per target. `public/`: icons and static assets (build output goes to `public/build/`).
- `docs/`: research notes.

## Development Commands

| Action | Command |
|---|---|
| Dev (Chrome, watch + hot reload) | `npm start` |
| Build | `npm run build:chrome` / `build:firefox` / `build:userscript` |
| Package zips | `npm run package:chrome` / `package:firefox` |
| Lint / fix | `npm run lint` / `npm run lint:fix` |
| Firefox manifest lint | `npm run manifest-lint` (after a Firefox build) |
| Type check | `npx tsc --noEmit` (not part of any script or CI) |

- Every build runs `rm -rf public/build/` and rewrites `public/manifest.json`. Only one target's output exists at a time. Both are gitignored.
- Manifests are written inline in each `scripts/*.js` file. Change them there, never in `public/manifest.json`.
- `npm start` builds unminified, watches `src/script`, and runs a WebSocket server on `HMR_PORT`. The dev manifest has no content script: the `hot-reload` service worker injects `build/script.js` into the MAIN world and reloads Snapchat tabs after a rebuild. Load `/public` unpacked at `chrome://extensions`, open `https://www.snapchat.com/web`, and disable any other Cloakchat install.
- **HMR port:** `.env` sets `HMR_PORT=9292`. Without `.env`, `scripts/dev.js` falls back to 8080 while `src/hot-reload` falls back to 9292, so they would not connect. Keep `.env`.

## Code Conventions & Common Patterns

- **Formatting:** Prettier, 120 columns, single quotes, trailing commas. `npm run lint` ignores `src/**/*.{ts,tsx}` in ESLint, so on source files it is effectively Prettier only. `bitmoji-hide/index.ts` currently fails the Prettier check (pre-existing).
- **Naming:** kebab-case feature directories, PascalCase classes and components, camelCase functions. Setting IDs are `SCREAMING_SNAKE` strings.
- **Module contract** (`lib/module.ts`): subclasses set `name` and implement `load()`. The base constructor calls `load()` **before subclass field initializers run**, so the first `load()` must not read instance fields. Re-run `load()` from `settings.on('<ID>.setting:update', ...)` and store `subscribe`. Errors in the first `load()` are caught and logged; later calls are not.
- **Settings:** IDs and `defaultSettingValues` live in `lib/constants.ts`. `settings.getSetting()` writes the default when missing. Storage key is `cc_settings` (localStorage, cookie fallback); keys saved under the old `bs_` prefix are copied once on first load (`lib/storage.ts`). Do not build on `@deprecated` IDs (`BITMOJI_PRESENCE`, `CHAT_HANDLING`).
- **Adding a feature:** (1) add the ID and default to `lib/constants.ts`; (2) create `modules/<name>/index.ts` exporting `new X()`; (3) add `modules/settings-menu/components/settings/<Name>.tsx` default-exporting `{ name, description, component }` using `useSettingState('<ID>')`. The menu glob-imports every file there and Fuse.js searches name/description.
- **Store writes:** the state is Immer-frozen. Mutating a value from `getState()` throws `[Immer] minified error nr: 2`. Always use `store.setState(draft => { ... })`.
- **UI:** JSX is standard React, compiled against Preact (`react` and `react-dom` aliased to `preact/compat`). The settings UI mounts in a **closed** shadow root, so DOM queries and clicks from outside it fail; use the in-UI search box or storage. `.scss` imports resolve to CSS **text strings** that you inject yourself, not CSS modules.
- **Async/errors:** plain `async/await`; cache promises for one-time setup (see `anti-delete/db.ts` caching its IndexedDB open promise). Guards sit at boundaries (webpack lookup, parsing, network); internal code trusts its types. Reading a Snapchat value that may be missing should fail soft and log, not crash the page.
- **Comments:** only the why that code cannot show. Mark deliberate shortcuts with `shortcut: <limit>, <when to upgrade>`.

## Important Files

- `src/script/index.ts`: load order and host guard.
- `src/script/utils/snapchat.ts`: all webpack/store lookups.
- `src/script/lib/constants.ts`, `lib/settings.ts`, `lib/module.ts`: settings and module core.
- `src/script/patches/cross-tab.ts`: lets several Snapchat tabs stay open.
- `src/script/modules/voice-note/`: record/pause/preview/send, AAC re-encode in `aac.ts`.
- `scripts/chrome.js`, `firefox.js`, `userscript.js`, `dev.js`: separate esbuild configs, duplicated by design; keep them in step.
- `CHANGELOG.md`, `docs/snapchat-web-internals.md`: update both when you ship or learn something.

## Runtime/Tooling Preferences

- **Node 20** (`.node-version` 20.10.0) and **npm** (lockfile v3). No `engines` or `packageManager` field. CI uses Node 20 and runs `npm install --no-package-lock`, so it ignores the committed lockfile.
- esbuild with import-glob, esbuild-sass-plugin and LightningCSS; targets `chrome58` and `firefox58`. No sourcemaps.
- `npm install` may report esbuild's postinstall as blocked; builds still work.
- Heavy dependencies: `mediabunny` and `@mediabunny/aac-encoder` (FFmpeg AAC as WebAssembly, MPL-2.0) added about 1.7 MB to `script.js` (now about 2 MB). It matters for Firefox add-on review, which flags the encoder's `eval`-based worker start.
- The repository is not a git checkout here, so do not rely on `git` commands.
- Version comes from `package.json` (currently 1.5.1, matching `CHANGELOG.md`); bump it together with the changelog heading. No release procedure is documented.

## Testing & QA

- **There are no tests**, no test framework, and no test step in CI. Do not add any unless asked.
- CI (`.github/workflows/node.js.yml`, push to `master`): lint, build Chrome, build Firefox plus `manifest-lint`, build userscript. It does not run `tsc`.
- Nothing type-checks automatically (esbuild strips types). `tsconfig.json` has `strict` and `noUncheckedIndexedAccess`; run `npx tsc --noEmit` yourself after edits.
- Verify behaviour in a real browser: build, load `/public` unpacked, open Snapchat Web, and check the feature. Many features touch other people's chats (sending messages, snaps, read state), so test against your own accounts or chats, and never auto-send real messages to friends.
- After a Snapchat deploy, re-check string-matched module lookups first.
