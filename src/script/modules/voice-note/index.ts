import settings from '../../lib/settings';
import Module from '../../lib/module';
import { logError } from '../../lib/debug';
import { showNotice } from '../../lib/notice';
import { reportError } from '../../lib/report';
import { generateTagName, getChatBar } from '../../utils/document';
import { getSnapchatStore } from '../../utils/snapchat';
import styles from './index.scss';

// Snapchat's sendVoiceNote reads duration via `new Audio()`; WebM reports Infinity, MP4 works.
const MIME_TYPE = 'audio/mp4';
const CONTAINER_ID = generateTagName();
const RED = '#ff3b30';
const PURPLE = '#8f6ff2';
const WAVE_STEP = 6;
const svg = (path: string) =>
  `<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${path}"/></svg>`;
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
let analyser: AnalyserNode | null = null;
/** Loudness of the recording so far, 0 to 1, one entry per tick. */
let levels: number[] = [];
let bar: ShadowRoot | null = null;
let afterStop: AfterStop = 'discard';
let preview: Preview | null = null;
let elapsed = 0;
let segmentStart = 0;
let timer = 0;

function getConversationId() {
  const uuid = location.pathname.split('/').pop();
  return uuid ? store.getState().messaging.conversations[uuid]?.conversation?.conversationId : null;
}

function iconButton(icon: string, label: string, onClick: () => void, className = '') {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.innerHTML = icon;
  button.title = label;
  button.setAttribute('aria-label', label);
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

function timeLabel() {
  const time = document.createElement('span');
  time.setAttribute('role', 'timer');
  return time;
}

function currentLevel() {
  if (analyser == null) return 0;
  const samples = new Float32Array(analyser.fftSize);
  analyser.getFloatTimeDomainData(samples);
  const rms = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
  // Square root because speech is quiet: on a linear scale the bars barely move.
  return Math.min(1, Math.sqrt(rms) * 2);
}

/** Draws bars up to `played` (0 to 1) in `color` and the rest faded. */
function drawWave(canvas: HTMLCanvasElement, bars: number[], color: string, played: number) {
  const { clientWidth: width, clientHeight: height } = canvas;
  canvas.width = width * devicePixelRatio;
  canvas.height = height * devicePixelRatio;
  const context = canvas.getContext('2d')!;
  context.scale(devicePixelRatio, devicePixelRatio);
  const textColor = getComputedStyle(canvas).color;
  bars.forEach((level, index) => {
    const barHeight = Math.max(3, level * height);
    const isPlayed = index < played * bars.length;
    context.globalAlpha = isPlayed ? 1 : 0.35;
    context.fillStyle = isPlayed ? color : textColor;
    context.fillRect(index * WAVE_STEP, (height - barHeight) / 2, WAVE_STEP / 2, barHeight);
  });
}

/** The whole recording squeezed or stretched to fill the canvas. */
function fitLevels(canvas: HTMLCanvasElement) {
  const count = Math.floor(canvas.clientWidth / WAVE_STEP);
  return Array.from({ length: count }, (_, index) => levels[Math.floor((index / count) * levels.length)] ?? 0);
}

function clearPreview() {
  if (preview == null) return;
  preview.audio.pause();
  URL.revokeObjectURL(preview.url);
  preview = null;
}

function renderPreview({ audio, blob }: Preview) {
  const time = timeLabel();
  const wave = document.createElement('canvas');
  audio.onplay = audio.onpause = audio.onended = () => render();

  showBar(
    iconButton(ICONS.trash, 'Discard voice note (Esc)', () => {
      clearPreview();
      render();
    }),
    audio.paused
      ? iconButton(ICONS.resume, 'Play preview', () => audio.play())
      : iconButton(ICONS.pause, 'Pause preview', () => audio.pause(), 'accent'),
    wave,
    time,
    iconButton(
      ICONS.send,
      'Send voice note',
      () => {
        clearPreview();
        render();
        sendVoiceNote(blob);
      },
      'send',
    ),
  );

  const bars = fitLevels(wave);
  const tick = () => {
    const position = audio.ended ? 0 : audio.currentTime * 1000;
    time.textContent = position > 0 ? `${formatTime(position)} / ${formatTime(elapsed)}` : formatTime(elapsed);
    drawWave(wave, bars, PURPLE, position / elapsed);
  };
  tick();
  if (!audio.paused) timer = window.setInterval(tick, 100);
}

/** Puts the recording bar in the place of Snapchat's text box; `showMic` puts the text box back. */
function showBar(...children: HTMLElement[]) {
  const container = document.getElementById(CONTAINER_ID);
  const chatBar = getChatBar();
  if (container == null || chatBar == null) return;

  if (bar == null || bar.host.parentElement !== container) {
    const host = document.createElement('div');
    host.style.cssText = 'flex:1;min-width:0';
    bar = host.attachShadow({ mode: 'closed' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(styles);
    bar.adoptedStyleSheets = [sheet];
    container.replaceChildren(host);
  }
  chatBar.textBox.style.display = 'none';
  // Replacing the buttons drops keyboard focus, so hand it to the button that took the old one's place.
  const focused = Array.from(bar.children).indexOf(bar.activeElement!);
  bar.replaceChildren(...children);
  if (focused >= 0) children[Math.min(focused, children.length - 1)]?.focus();
}

function showMic() {
  const container = document.getElementById(CONTAINER_ID);
  const chatBar = getChatBar();
  if (container == null || chatBar == null) return;
  chatBar.textBox.style.display = '';
  container.replaceChildren(iconButton(ICONS.mic, 'Record voice note', startRecording, chatBar.rightButton.className));
}

function render() {
  clearInterval(timer);

  if (preview != null) {
    renderPreview(preview);
    return;
  }

  if (recorder == null) {
    showMic();
    return;
  }

  const paused = recorder.state === 'paused';
  const time = timeLabel();
  if (!paused) time.className = 'recording';
  const wave = document.createElement('canvas');

  showBar(
    iconButton(ICONS.trash, 'Discard voice note (Esc)', () => stopRecording('discard')),
    time,
    wave,
    paused
      ? iconButton(ICONS.mic, 'Resume recording', togglePause, 'raised')
      : iconButton(ICONS.pause, 'Pause recording', togglePause),
    iconButton(ICONS.stop, 'Stop and preview', () => stopRecording('review')),
    iconButton(ICONS.send, 'Send voice note', () => stopRecording('send'), 'send'),
  );

  const tick = () => {
    if (!paused) levels.push(currentLevel());
    time.textContent = `${paused ? 'Paused ' : ''}${formatTime(recordedMs())}`;
    drawWave(wave, levels.slice(-Math.floor(wave.clientWidth / WAVE_STEP)), RED, paused ? 0 : 1);
  };
  tick();
  if (!paused) timer = window.setInterval(tick, 100);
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
    reportError('Voice note didn’t send', error);
  }
}

async function startRecording() {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (error) {
    logError('Microphone unavailable:', error);
    showNotice({
      title: 'Can’t use your microphone',
      message:
        'Allow microphone access for snapchat.com in your browser, check that a microphone is connected, and try again.',
    });
    return;
  }

  const audioContext = new AudioContext();
  analyser = audioContext.createAnalyser();
  audioContext.createMediaStreamSource(stream).connect(analyser);

  const chunks: Blob[] = [];
  const mediaRecorder = new MediaRecorder(stream, { mimeType: MIME_TYPE });
  mediaRecorder.ondataavailable = (event) => chunks.push(event.data);
  mediaRecorder.onstop = () => {
    stream.getTracks().forEach((track) => track.stop());
    audioContext.close();
    analyser = null;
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
  levels = [];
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
  const chatBar = getChatBar();
  if (chatBar == null) return;

  const container = document.createElement('div');
  container.id = CONTAINER_ID;
  container.style.display = 'contents';
  chatBar.textBox.after(container);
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
      showMic();
      document.getElementById(CONTAINER_ID)?.remove();
    }
  }
}

export default new VoiceNote();
