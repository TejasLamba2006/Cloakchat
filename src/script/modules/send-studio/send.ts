import { getSnapchatStore } from '../../utils/snapchat';

const store = getSnapchatStore();
const SNAP_TIMEOUT_MS = 90_000;

interface FeedItem {
  conversationId: unknown;
  conversationTitle?: string;
  participants?: { str: string }[];
  displayInfo?: { displayTimestamp?: string };
}
interface PublicUser {
  username?: string;
  display_name?: string;
}

export interface Recipient {
  id: string;
  conversationId: unknown;
  name: string;
}

// Every chat in the feed, newest first. My AI is left out: it is a bot, not someone to send a snap to.
export function listRecipients(): Recipient[] {
  const state = store.getState();
  const me: string = state.auth.userId;
  const users = new Map<string, PublicUser>();
  for (const [key, user] of state.user.publicUsers.entries()) users.set(key.str, user);

  const feed: Record<string, FeedItem> = state.messaging.feed ?? {};
  const recipients: (Recipient & { at: number })[] = [];
  for (const [id, item] of Object.entries(feed)) {
    if (item.conversationId == null) continue;
    const others = (item.participants ?? []).filter((p) => p.str !== me);
    const user = others.length === 1 ? users.get(others[0]!.str) : undefined;
    if (user?.username === 'snapchatai' || user?.display_name === 'My AI') continue;
    const name =
      item.conversationTitle ||
      user?.display_name ||
      user?.username ||
      (others.length > 1 ? 'Group chat' : 'Unknown friend');
    recipients.push({
      id,
      conversationId: item.conversationId,
      name,
      at: Number(item.displayInfo?.displayTimestamp ?? 0),
    });
  }
  return recipients.sort((a, b) => b.at - a.at);
}

const destination = (conversationId: unknown) => ({
  phoneNumbers: [],
  conversations: [conversationId],
  stories: [],
  massSnaps: [],
});

export interface SnapOptions {
  media: Blob;
  mediaType: 'Image' | 'Video';
  hasAudio: boolean;
  loopPlayback: boolean;
}

// Snapchat reports a failed snap through its error callback (without an Error), so turn that into a rejection.
export function sendSnapTo(conversationId: unknown, snap: SnapOptions): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('Timed out waiting for Snapchat')), SNAP_TIMEOUT_MS);
    const done = (finish: () => void) => () => {
      window.clearTimeout(timer);
      finish();
    };
    store.getState().messaging.sendSnap(
      destination(conversationId),
      { ...snap, overlayMedia: undefined, videoCodec: undefined },
      'Conversation',
      () => {},
      done(resolve),
      (error?: Error) => done(() => reject(error ?? new Error('Snapchat rejected the snap')))(),
      'camera',
    );
  });
}

export const sendVoiceTo = (conversationId: unknown, aac: Blob) =>
  store.getState().messaging.sendVoiceNote(destination(conversationId), aac, navigator.language);

export const sendMediaTo = (conversationId: unknown, file: File) =>
  store.getState().messaging.sendMediaMessage(destination(conversationId), [file]);
