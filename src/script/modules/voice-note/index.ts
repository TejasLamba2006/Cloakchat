import settings from '../../lib/settings';
import Module from '../../lib/module';
import { logError } from '../../lib/debug';
import { showNotice } from '../../lib/notice';
import { reportError } from '../../lib/report';
import { generateTagName } from '../../utils/document';
import { getSnapchatStore } from '../../utils/snapchat';

// Snapchat's sendVoiceNote reads duration via `new Audio()`; WebM reports Infinity, MP4 works.
const MIME_TYPE = 'audio/mp4';
const CONTAINER_ID = generateTagName();
const RED = '#ff3b30';
const svg = (path: string) =>
  `<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${path}"/></svg>`;
const ICONS = {
  mic: svg(
    'M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z',
  ),
  trash: svg('M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z'),
  pause: svg('M6 19h4V5H6v14zm8-14v14h4V5h-4z'),
  resume: svg('M8 5v14l11-7z'),
  send: svg('M2.01 21 23 12 2.01 3 2 10l15 2-15 2z'),
  stop: svg('M6 6h12v12H6z'),
};

type AfterStop = 'discard' | 'send' | 'review';
interface Preview {
  blob: Blob;
  audio: HTMLAudioElement;
  url: string;
}

const store = getSnapchatStore();
let observer: MutationObserver | null = null;
let recorder: MediaRecorder | null = null;
let buttonClass = '';
let afterStop: AfterStop = 'discard';
let preview: Preview | null = null;
let elapsed = 0;
let segmentStart = 0;
let timer = 0;

function getConversationId() {
  const uuid = location.pathname.split('/').pop();
  return uuid ? store.getState().messaging.conversations[uuid]?.conversation?.conversationId : null;
}

function iconButton(icon: string, label: string, onClick: () => void, color = '') {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = buttonClass;
  button.innerHTML = icon;
  button.title = label;
  button.setAttribute('aria-label', label);
  button.style.color = color;
  button.addEventListener('click', onClick);
  return button;
}

function formatTime(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function recordedMs() {
  return elapsed + (recorder?.state === 'recording' ? Date.now() - segmentStart : 0);
}

function timeLabel(color = 'inherit') {
  const time = document.createElement('span');
  time.setAttribute('role', 'timer');
  time.style.cssText = `align-self:center;min-width:3.5em;text-align:center;font-variant-numeric:tabular-nums;color:${color}`;
  return time;
}

function clearPreview() {
  if (preview == null) return;
  preview.audio.pause();
  URL.revokeObjectURL(preview.url);
  preview = null;
}

function renderPreview(container: HTMLElement, { audio, blob }: Preview) {
  const time = timeLabel();
  const tick = () =>
    (time.textContent = audio.paused
      ? formatTime(elapsed)
      : `${formatTime(audio.currentTime * 1000)} / ${formatTime(elapsed)}`);
  tick();
  audio.ontimeupdate = tick;
  audio.onplay = audio.onpause = audio.onended = () => render();

  container.replaceChildren(
    iconButton(ICONS.trash, 'Discard voice note (Esc)', () => {
      clearPreview();
      render();
    }),
    audio.paused
      ? iconButton(ICONS.resume, 'Play preview', () => audio.play())
      : iconButton(ICONS.pause, 'Pause preview', () => audio.pause()),
    time,
    iconButton(
      ICONS.send,
      'Send voice note',
      () => {
        clearPreview();
        render();
        sendVoiceNote(blob);
      },
      '#0fadff',
    ),
  );
}

function render() {
  const container = document.getElementById(CONTAINER_ID);
  clearInterval(timer);
  if (container == null) return;

  if (preview != null) {
    renderPreview(container, preview);
    return;
  }

  if (recorder == null) {
    container.replaceChildren(iconButton(ICONS.mic, 'Record voice note', startRecording));
    return;
  }

  const paused = recorder.state === 'paused';
  const time = timeLabel(paused ? 'inherit' : RED);
  const tick = () => (time.textContent = `${paused ? 'Paused' : '●'} ${formatTime(recordedMs())}`);
  tick();
  if (!paused) timer = window.setInterval(tick, 500);

  container.replaceChildren(
    iconButton(ICONS.trash, 'Discard voice note (Esc)', () => stopRecording('discard')),
    time,
    paused
      ? iconButton(ICONS.resume, 'Resume recording', togglePause)
      : iconButton(ICONS.pause, 'Pause recording', togglePause),
    iconButton(ICONS.stop, 'Stop and preview', () => stopRecording('review')),
    iconButton(ICONS.send, 'Send voice note', () => stopRecording('send'), '#0fadff'),
  );
}

function togglePause() {
  if (recorder?.state === 'recording') {
    elapsed += Date.now() - segmentStart;
    recorder.pause();
  } else if (recorder?.state === 'paused') {
    segmentStart = Date.now();
    recorder.resume();
  }
  render();
}

function stopRecording(action: AfterStop) {
  if (recorder == null) return;
  if (recorder.state === 'recording') elapsed += Date.now() - segmentStart;
  afterStop = action;
  recorder.stop();
}

async function sendVoiceNote(blob: Blob) {
  // Resolved at send time: the note goes to whichever chat is open when Send is pressed.
  const conversationId = getConversationId();
  if (conversationId == null) {
    showNotice({ title: 'No chat is open', message: 'Open a chat, then send the voice note.' });
    return;
  }
  const destination = { phoneNumbers: [], conversations: [conversationId], stories: [], massSnaps: [] };
  try {
    // ponytail: esbuild inlines this into the single bundle (+1.7 MB parsed per page load), but it only
    // initialises on first send. Split into a lazily fetched web_accessible_resource if load time matters.
    const { toAacMp4 } = await import('./aac');
    const aac = await toAacMp4(blob);
    await store.getState().messaging.sendVoiceNote(destination, aac, navigator.language);
  } catch (error) {
    reportError('voice note failed to send', error);
  }
}

async function startRecording() {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (error) {
    logError('Microphone unavailable:', error);
    showNotice({
      title: 'Cloakchat cannot use your microphone',
      message:
        'Allow microphone access for snapchat.com in your browser, check that a microphone is connected, and try again.',
    });
    return;
  }

  const chunks: Blob[] = [];
  const mediaRecorder = new MediaRecorder(stream, { mimeType: MIME_TYPE });
  mediaRecorder.ondataavailable = (event) => chunks.push(event.data);
  mediaRecorder.onstop = () => {
    stream.getTracks().forEach((track) => track.stop());
    recorder = null;
    const blob = new Blob(chunks, { type: mediaRecorder.mimeType });
    if (chunks.length > 0 && afterStop === 'review') {
      const url = URL.createObjectURL(blob);
      preview = { blob, url, audio: new Audio(url) };
    }
    render();
    if (chunks.length > 0 && afterStop === 'send') sendVoiceNote(blob);
  };

  clearPreview();
  recorder = mediaRecorder;
  afterStop = 'discard';
  elapsed = 0;
  segmentStart = Date.now();
  mediaRecorder.start();
  render();
}

function onKeyDown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return;
  if (recorder != null) stopRecording('discard');
  else if (preview != null) {
    clearPreview();
    render();
  }
}

function injectButton() {
  if (document.getElementById(CONTAINER_ID) != null) return;
  const textbox = document.querySelector('[role="textbox"]');
  // ponytail: assumes textbox > input-area > wrapper sits in the input row; re-anchor if Snapchat changes the layout
  const wrapper = textbox?.parentElement?.parentElement;
  if (wrapper == null) return;

  const sibling = wrapper.nextElementSibling;
  if (sibling instanceof HTMLButtonElement) buttonClass = sibling.className;
  const container = document.createElement('div');
  container.id = CONTAINER_ID;
  container.style.display = 'contents';
  wrapper.after(container);
  render();
}

class VoiceNote extends Module {
  constructor() {
    super('Voice Note');
    settings.on('VOICE_NOTE_ENABLED.setting:update', () => this.load());
  }

  load() {
    const enabled = settings.getSetting('VOICE_NOTE_ENABLED') && MediaRecorder.isTypeSupported(MIME_TYPE);

    if (enabled && observer == null) {
      observer = new MutationObserver(injectButton);
      observer.observe(document.body, { childList: true, subtree: true });
      document.addEventListener('keydown', onKeyDown);
      injectButton();
    }

    if (!enabled && observer != null) {
      observer.disconnect();
      observer = null;
      document.removeEventListener('keydown', onKeyDown);
      stopRecording('discard');
      clearPreview();
      document.getElementById(CONTAINER_ID)?.remove();
    }
  }
}

export default new VoiceNote();
