<p align="center">
  <img src="public/logo128.png" alt="Cloakchat logo" width="96" height="96">
</p>

<h1 align="center">Cloakchat</h1>

<p align="center">
  Snapchat Web, unlocked. Keep deleted messages, send voice notes, save media and more.
</p>

<p align="center">
  <a href="https://tejas.is-a.dev/Cloakchat">Website</a> ·
  <a href="https://discord.gg/msEkYDWpXM">Discord</a> ·
  <a href="https://github.com/sponsors/TejasLamba2006">Sponsor</a>
</p>

> [!IMPORTANT]
> Cloakchat is an independent browser extension and is **NOT affiliated with, sponsored by, or endorsed by Snap Inc. in any way**. Snap-related terms are used for description only. All trademarks and brand names belong to their respective owners.

## Features

**Privacy and presence**
- 👤 **Presence**: stay active when you leave the tab, and hide your Bitmoji or appear on mobile.
- 📱 **Mobile**: appear to be on mobile; snaps sent from web carry no web link or sticker.
- 📸 **Screenshots**: bypass screenshot detection.
- 🫣 **Peeking notification**: get notified when someone is peeking at a conversation.

**Messages and media**
- 🗑️ **Anti-Delete**: messages other people delete stay visible with a "Deleted by sender" label, and survive a reload. Edits keep their earlier versions.
- 📤 **Send Studio**: drop any photo, video or audio file, pick snap, voice note or chat media, tick as many chats as you like, send.
- 🎙️ **Voice notes**: record, pause, preview and send. Audio is converted to AAC so it plays on phones.
- 👀 **Snap Peek (experimental)**: look at a snap without opening the chat. Not guaranteed undetectable.
- 💾 **Media saving, auto-save messages, unrestricted file sizes**, and upload images or videos as snaps.
- 🧩 **Sticker support**: Snapchat's own stickers render instead of "Not Supported on Web".

**Extras**
- 🔥 **Streak Keeper** (off by default): sends a tiny snap when a streak is about to expire.
- 🗂️ **Multiple tabs**, story replies, ad blocking, and more in the settings menu.

## Install

> [!WARNING]
> This extension is provided "as is", with no warranty of any kind. You use it at your own risk; the author is not liable for lost data, account actions or other consequences.

Store listings are not live yet. Download the build for your browser from the [latest release](https://github.com/TejasLamba2006/Cloakchat/releases/latest) and follow the [install guide](https://tejas.is-a.dev/Cloakchat#install). To build from source instead:

1. Clone `git@github.com:TejasLamba2006/Cloakchat.git` and run `npm install`.
2. `npm run build:chrome` (or `build:firefox`, `build:userscript`).
3. **Chrome:** open `chrome://extensions`, enable Developer mode, choose **Load unpacked** and select `public/`.
4. **Userscript:** install `public/build/userscript.js` with [Tampermonkey](https://www.tampermonkey.net/). Set Security > Content Script API to `UserScripts API Dynamic` so it injects reliably.
5. Open <https://www.snapchat.com/web>.

## Contributing

1. Fork and clone the repository, then run `npm install`.
2. `npm start` runs the dev server with hot reload.
3. Load `public/` unpacked at `chrome://extensions` and disable any other Cloakchat install.
4. Open `https://www.snapchat.com/web`; changes under `src/script` reload automatically.

Read [AGENTS.md](AGENTS.md) for the architecture and conventions, and [docs/snapchat-web-internals.md](docs/snapchat-web-internals.md) for what is known about Snapchat's bundle.

## Support the project

Cloakchat is free and built in spare time. If it saves you time, you can chip in:

- [GitHub Sponsors](https://github.com/sponsors/TejasLamba2006)
- [PayPal](https://paypal.me/tejaslamba)
- Scan the QR code:

<p align="center">
  <img src="docs/assets/donate-qr.png" alt="Donation QR code" width="180">
</p>

Need help? Join the [Discord](https://discord.gg/msEkYDWpXM).

## Licence and credits

[MIT](LICENSE). Copyright notices are in the licence file.
