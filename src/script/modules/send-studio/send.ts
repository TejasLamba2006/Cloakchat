import { getSerializedSnapchatId, getSnapchatStore } from '../../utils/snapchat';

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
  bitmoji_avatar_id?: string;
  bitmoji_scene_id?: string;
  bitmoji_selfie_id?: string;
}

export interface Recipient {
  id: string;
  conversationId: unknown;
  name: string;
  avatar: string | null;
}

// Same URLs Snapchat builds for its own chat list: a scene render when the friend has one, otherwise a selfie render.
function bitmojiUrl(user?: PublicUser) {
  if (!user?.bitmoji_avatar_id) return null;
  if (user.bitmoji_scene_id) {
    return `https://images.bitmoji.com/3d/avatar/${user.bitmoji_scene_id}-${user.bitmoji_avatar_id}-v1.webp?ua=2`;
  }
  return user.bitmoji_selfie_id
    ? `https://cf-st.sc-cdn.net/3d/render/${user.bitmoji_selfie_id}-${user.bitmoji_avatar_id}-v1.webp?scale=0&ua=2`
    : null;
}

function publicUsers() {
  const users = new Map<string, PublicUser>();
  for (const [key, user] of store.getState().user.publicUsers.entries()) users.set(key.str, user);
  return users;
}

// Snapchat only loads a friend's profile when their row is drawn, so half of a long chat list is unknown at first.
export async function loadMissingUsers(): Promise<boolean> {
  const state = store.getState();
  const known = publicUsers();
  const missing = new Set<string>();
  for (const item of Object.values<FeedItem>(state.messaging.feed ?? {})) {
    const others = (item.participants ?? []).filter((p) => p.str !== state.auth.userId);
    if (others.length === 1 && !known.has(others[0]!.str)) missing.add(others[0]!.str);
  }
  if (missing.size === 0) return false;
  await state.user.fetchPublicInfo([...missing].map(getSerializedSnapchatId));
  return true;
}

// Every chat in the feed, newest first. My AI is left out: it is a bot, not someone to send a snap to.
export function listRecipients(): Recipient[] {
  const state = store.getState();
  const me: string = state.auth.userId;
  const users = publicUsers();

  const feed: Record<string, FeedItem> = state.messaging.feed ?? {};
  const recipients: (Recipient & { at: number })[] = [];
  for (const [id, item] of Object.entries(feed)) {
    if (item.conversationId == null) continue;
    const others = (item.participants ?? []).filter((p) => p.str !== me);
    const user = others.length === 1 ? users.get(others[0]!.str) : undefined;
    if (user?.username === 'snapchatai' || user?.display_name === 'My AI') continue;
    const name =
      item.conversationTitle || user?.display_name || user?.username || (others.length > 1 ? 'Group chat' : 'Loading…');
    recipients.push({
      id,
      conversationId: item.conversationId,
      name,
      avatar: bitmojiUrl(user),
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
