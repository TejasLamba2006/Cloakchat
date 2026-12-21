import { h, render } from 'preact';
import settings from '../../lib/settings';
import Module from '../../lib/module';
import { generateTagName } from '../../utils/document';
import styles from './index.scss';
import Studio from './studio';

const BUTTON_ID = generateTagName();
const ACCEPT = 'image/*,video/*,audio/*';
const UPLOAD_ICON =
  '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/></svg>';

let enabled = false;
let observer: MutationObserver | null = null;
let host: HTMLElement | null = null;
let stage: HTMLElement | null = null;
let dropHint: HTMLElement | null = null;
let dropTimer = 0;

function ensureHost() {
  if (host != null) return;
  host = document.createElement('div');
  const root = host.attachShadow({ mode: 'closed' });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(styles);
  root.adoptedStyleSheets = [sheet];
  stage = document.createElement('div');
  root.append(stage);
  // Keys typed in the studio must not trigger Snapchat's own shortcuts; Escape still has to reach the studio.
  host.addEventListener('keydown', (event) => event.key !== 'Escape' && event.stopPropagation());
  dropHint = document.createElement('div');
  dropHint.className = 'drop';
  dropHint.innerHTML = '<p>Drop to open Send Studio<span>Photo, video or audio</span></p>';
  document.documentElement.append(host);
  root.append(dropHint);
  hideDrop();
}

function close() {
  if (stage != null) render(null, stage);
}

function pick() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = ACCEPT;
  input.addEventListener('change', () => input.files?.[0] && open(input.files[0]));
  input.click();
}

function open(file: File) {
  ensureHost();
  render(h(Studio, { file, onClose: close, onPick: pick }), stage!);
}

function showDrop() {
  ensureHost();
  dropHint!.style.display = '';
  // dragover repeats while a file is held over the page; when it stops, the drag has left or ended.
  window.clearTimeout(dropTimer);
  dropTimer = window.setTimeout(hideDrop, 400);
}

function hideDrop() {
  if (dropHint != null) dropHint.style.display = 'none';
}

const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') === true;

// Captured on window so Snapchat's own dropzone never sees a file drag while Send Studio is on.
function onDrag(event: DragEvent) {
  if (!hasFiles(event)) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (event.type !== 'dragleave') showDrop();
}

function onDrop(event: DragEvent) {
  if (!hasFiles(event)) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  hideDrop();
  const file = event.dataTransfer?.files[0];
  if (file != null) open(file);
}

function injectButton() {
  if (document.getElementById(BUTTON_ID) != null) return;
  const wrapper = document.querySelector('[role="textbox"]')?.parentElement?.parentElement;
  // ponytail: same anchor as the voice-note button (textbox > input-area > wrapper in the input row); re-anchor if Snapchat changes it
  const buttonClass = wrapper?.parentElement?.querySelector(':scope > button')?.className;
  if (wrapper == null || buttonClass == null) return;

  const button = document.createElement('button');
  button.id = BUTTON_ID;
  button.type = 'button';
  button.className = buttonClass;
  button.title = 'Send Studio: send a file as a snap, voice note or chat media';
  button.setAttribute('aria-label', 'Open Send Studio');
  button.innerHTML = UPLOAD_ICON;
  button.addEventListener('click', pick);
  wrapper.after(button);
}

class SendStudio extends Module {
  constructor() {
    super('Send Studio');
    settings.on('SEND_STUDIO.setting:update', () => this.load());
  }

  load() {
    const on = settings.getSetting('SEND_STUDIO');

    if (on && !enabled) {
      enabled = true;
      for (const type of ['dragenter', 'dragover', 'dragleave'] as const) window.addEventListener(type, onDrag, true);
      window.addEventListener('drop', onDrop, true);
      observer = new MutationObserver(injectButton);
      observer.observe(document.body, { childList: true, subtree: true });
      injectButton();
    }

    if (!on && enabled) {
      enabled = false;
      for (const type of ['dragenter', 'dragover', 'dragleave'] as const)
        window.removeEventListener(type, onDrag, true);
      window.removeEventListener('drop', onDrop, true);
      observer?.disconnect();
      observer = null;
      close();
      hideDrop();
      document.getElementById(BUTTON_ID)?.remove();
    }
  }
}

export default new SendStudio();
