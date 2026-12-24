import React, { useEffect, useMemo, useRef, useState } from 'react';
import { logError } from '../../lib/debug';
import { reportError } from '../../lib/report';
import { toAacMp4 } from '../voice-note/aac';
import { probe, type Probe } from './probe';
import { listRecipients, loadMissingUsers, sendMediaTo, sendSnapTo, sendVoiceTo } from './send';

type Mode = 'snap' | 'voice' | 'media';
type Status = 'sending' | 'sent' | 'failed';

const MODES: Record<Mode, { label: string; hint: string }> = {
  snap: { label: 'Snap', hint: 'Opens once, like a snap from the camera.' },
  voice: { label: 'Voice note', hint: 'Plays in the chat as a voice note.' },
  media: { label: 'Chat media', hint: 'Stays in the chat as a normal photo.' },
};
// The chat composer only accepts these, so plain chat media is limited to them too.
const CHAT_IMAGES = ['image/png', 'image/jpeg', 'image/jpg', 'image/gif'];

function modesFor(file: File): Mode[] {
  if (file.type.startsWith('image/')) return CHAT_IMAGES.includes(file.type) ? ['snap', 'media'] : ['snap'];
  if (file.type.startsWith('video/')) return ['snap', 'voice'];
  if (file.type.startsWith('audio/')) return ['voice'];
  return [];
}

const formatSize = (bytes: number) =>
  bytes < 1_048_576 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1_048_576).toFixed(1)} MB`;
const formatTime = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

interface Props {
  file: File;
  onClose: () => void;
  onPick: () => void;
}

export default function Studio({ file, onClose, onPick }: Props) {
  const modes = useMemo(() => modesFor(file), [file]);
  const [mode, setMode] = useState<Mode>(modes[0] ?? 'snap');
  const [info, setInfo] = useState<Probe | null>(null);
  const [playable, setPlayable] = useState(true);
  const [loop, setLoop] = useState(false);
  const [sound, setSound] = useState(true);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState<Record<string, Status>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  // "Unrestricted Files" makes every File report a size of 500 bytes; a Blob slice keeps the real size, which the
  // media tools read. Chat media goes out as the File itself so Snapchat's own checks still see the patched size.
  const raw = useMemo(() => file.slice(0, undefined, file.type), [file]);
  const url = useMemo(() => URL.createObjectURL(raw), [raw]);
  const [recipients, setRecipients] = useState(listRecipients);
  const shown = recipients.filter((r) => r.name.toLowerCase().includes(query.trim().toLowerCase()));

  useEffect(() => () => URL.revokeObjectURL(url), [url]);

  useEffect(() => {
    loadMissingUsers()
      .then((loaded) => loaded && setRecipients(listRecipients()))
      .catch((error) => logError('Send Studio: could not load friend names:', error));
  }, []);

  useEffect(() => {
    setMode(modes[0] ?? 'snap');
    setPlayable(true);
    setInfo(null);
    setStatus({});
    setErrors({});
    probe(raw).then(setInfo);
  }, [raw, modes]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const isVideo = file.type.startsWith('video/');
  const isImage = file.type.startsWith('image/');
  const isAudio = file.type.startsWith('audio/');
  const noAudioTrack = info != null && !info.hasAudio;
  const blocked = modes.length === 0 ? 'This file type cannot be sent.' : '';
  const warning =
    isVideo && !playable
      ? "This browser can't play this video (probably HEVC), so sending may fail. H.264 MP4 is the safe choice."
      : '';

  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const allShownSelected = shown.length > 0 && shown.every((r) => selected.has(r.id));
  const toggleAll = () =>
    setSelected((current) => {
      const next = new Set(current);
      for (const r of shown) allShownSelected ? next.delete(r.id) : next.add(r.id);
      return next;
    });

  const targets = recipients.filter((r) => selected.has(r.id) && status[r.id] !== 'sent');
  const sentCount = recipients.filter((r) => status[r.id] === 'sent').length;
  const finished = sentCount > 0 && targets.length === 0 && !busy;

  async function send() {
    if (busy || targets.length === 0 || blocked) return;
    setBusy(true);
    setNotice('');
    let voice: Blob | null = null;
    if (mode === 'voice') {
      setNotice('Converting the audio to AAC so phones can play it…');
      try {
        voice = await toAacMp4(raw, { discardVideo: isVideo });
      } catch (error) {
        reportError('Send Studio could not convert the audio', error);
        setNotice('Could not read the audio in this file.');
        setBusy(false);
        return;
      }
      setNotice('');
    }
    for (const target of targets) {
      setStatus((s) => ({ ...s, [target.id]: 'sending' }));
      try {
        if (mode === 'snap') {
          await sendSnapTo(target.conversationId, {
            media: raw,
            mediaType: isVideo ? 'Video' : 'Image',
            hasAudio: isVideo && sound && !noAudioTrack,
            loopPlayback: isVideo && loop,
          });
        } else if (mode === 'voice' && voice != null) {
          await sendVoiceTo(target.conversationId, voice);
        } else {
          await sendMediaTo(target.conversationId, file);
        }
        setStatus((s) => ({ ...s, [target.id]: 'sent' }));
      } catch (error) {
        reportError(`Send Studio could not send the ${mode}`, error);
        setStatus((s) => ({ ...s, [target.id]: 'failed' }));
        setErrors((e) => ({ ...e, [target.id]: error instanceof Error ? error.message : 'Snapchat refused it' }));
      }
    }
    setBusy(false);
  }

  const label = busy ? 'Sending…' : finished ? 'Done' : targets.length === 0 ? 'Send' : `Send to ${targets.length}`;

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Send Studio">
      <div className="studio">
        <section className="stage" aria-label="Preview">
          <header className="bar">
            <button ref={closeRef} type="button" className="icon" onClick={onClose} disabled={busy} aria-label="Close">
              ✕
            </button>
            <span className="title">Send Studio</span>
            <button type="button" className="pill" onClick={onPick} disabled={busy}>
              Choose another file
            </button>
          </header>
          <div className="preview">
            {isImage && <img src={url} alt="Preview of the file you are sending" />}
            {isVideo && (
              <video
                src={url}
                controls
                playsInline
                loop={loop}
                muted={!sound}
                onError={() => setPlayable(false)}
                aria-label="Preview of the video you are sending"
              />
            )}
            {isAudio && <audio src={url} controls aria-label="Preview of the audio you are sending" />}
            {!isImage && !isVideo && !isAudio && <p className="muted">No preview for this file.</p>}
          </div>
          <p className="chips">
            <span title={file.name}>{file.name}</span>
            <span>{formatSize(raw.size)}</span>
            {info != null && info.duration > 0 && <span>{formatTime(info.duration)}</span>}
            {info?.videoCodec && <span>{info.videoCodec}</span>}
          </p>
        </section>

        <aside className="side">
          <div className="group" role="radiogroup" aria-label="Send as">
            <p className="head">Send as</p>
            <div className="seg">
              {(Object.keys(MODES) as Mode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={mode === m}
                  disabled={!modes.includes(m) || busy}
                  className={mode === m ? 'on' : ''}
                  onClick={() => setMode(m)}
                >
                  {MODES[m].label}
                </button>
              ))}
            </div>
            <p className="muted">{modes.includes(mode) ? MODES[mode].hint : 'This file cannot be sent that way.'}</p>
            {mode === 'snap' && isVideo && (
              <div className="opts">
                <label>
                  <input
                    type="checkbox"
                    checked={sound && !noAudioTrack}
                    disabled={noAudioTrack || busy}
                    onChange={() => setSound(!sound)}
                  />
                  Sound{noAudioTrack ? ' (no audio in this file)' : ''}
                </label>
                <label>
                  <input type="checkbox" checked={loop} disabled={busy} onChange={() => setLoop(!loop)} />
                  Loop
                </label>
              </div>
            )}
          </div>

          <div className="group grow">
            <p className="head">To</p>
            <div className="find">
              <input
                type="search"
                placeholder="Search chats"
                aria-label="Search chats"
                value={query}
                onInput={(event) => setQuery((event.target as HTMLInputElement).value)}
              />
              <button type="button" className="pill" onClick={toggleAll} disabled={busy || shown.length === 0}>
                {allShownSelected ? 'Clear' : 'Select all'}
              </button>
            </div>
            <ul className="list">
              {shown.map((r) => {
                const s = status[r.id];
                return (
                  <li key={r.id}>
                    <label className={selected.has(r.id) ? 'row on' : 'row'}>
                      <input
                        type="checkbox"
                        checked={selected.has(r.id)}
                        disabled={busy || s === 'sent'}
                        onChange={() => toggle(r.id)}
                      />
                      <span className="avatar" aria-hidden="true">
                        {r.avatar != null ? <img src={r.avatar} alt="" loading="lazy" /> : r.name[0]?.toUpperCase()}
                      </span>
                      <span className="name">{r.name}</span>
                      {s != null && (
                        <span className={`state ${s}`} role="status" title={errors[r.id]}>
                          {s === 'sending' ? 'Sending…' : s === 'sent' ? 'Sent' : 'Failed'}
                        </span>
                      )}
                    </label>
                  </li>
                );
              })}
              {shown.length === 0 && <li className="muted pad">No chat matches “{query}”.</li>}
            </ul>
          </div>

          <footer className="foot">
            <p className="note" role="status">
              {blocked ||
                notice ||
                warning ||
                (sentCount > 0
                  ? `Sent to ${sentCount} of ${recipients.filter((r) => status[r.id] != null || selected.has(r.id)).length}`
                  : `${selected.size} selected`)}
            </p>
            <button
              type="button"
              className="send"
              disabled={busy || (!finished && (targets.length === 0 || !!blocked))}
              onClick={finished ? onClose : send}
            >
              {label}
            </button>
          </footer>
        </aside>
      </div>
    </div>
  );
}
