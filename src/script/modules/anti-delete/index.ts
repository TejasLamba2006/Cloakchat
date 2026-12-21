import settings from '../../lib/settings';
import Module from '../../lib/module';
import { logError, logInfo } from '../../lib/debug';
import { getSnapchatStore } from '../../utils/snapchat';
import { loadDeleted, saveDeleted } from './db';

// Keep messages the sender deletes, across reloads; keep previous versions of edited messages.
//
// The WASM engine reports erasures through `onConversationUpdated(conv, meta, updated, removed)`, and the store
// then runs `messages.delete(id)` for each removed one. We cache every message we've seen, re-insert any that
// vanish while the conversation is still loaded, and save them to IndexedDB. When a chat loads later, saved
// copies are put back.
//
// What is NOT a deletion: Snapchat drops `messages` wholesale (`purgeConversationMessagesIfNotActive` sets it to
// undefined) when you leave a chat; those conversations are skipped because `conv.messages` is missing.
// Message ids are bigint and the store's Map is keyed by bigint, so keys stay bigint end to end.
// ponytail: edit history is memory-only; persist it the same way if users want it across reloads.

const store = getSnapchatStore();

// conversationUuid → (messageId → message ref). Refs are Immer-frozen, so holding them is safe.
const cache = new Map<string, Map<bigint, any>>();
// String(messageId) → previous messageContent versions, oldest first.
const editHistory = new Map<string, any[]>();
// `${uuid}:${messageId}` of every message we put back (live or from disk).
const restored = new Set<string>();
// Conversations whose saved deletions were already loaded from disk this session.
const hydrated = new Set<string>();

let unsubscribe: (() => void) | null = null;
let domObserver: MutationObserver | null = null;
let styleEl: HTMLStyleElement | null = null;

const keyOf = (uuid: string, msgId: bigint) => `${uuid}:${msgId}`;

function cacheConversation(uuid: string, messages: Map<bigint, any>) {
  let convCache = cache.get(uuid);
  if (convCache == null) {
    convCache = new Map();
    cache.set(uuid, convCache);
  }
  for (const [msgId, msg] of messages) {
    if (restored.has(keyOf(uuid, msgId))) continue;
    const previous = convCache.get(msgId);
    if (previous != null && msg.metadata?.isEdited && previous.messageContent !== msg.messageContent) {
      const key = String(msgId);
      const history = editHistory.get(key) ?? [];
      if (history.at(-1) !== previous.messageContent) history.push(previous.messageContent);
      editHistory.set(key, history);
    }
    convCache.set(msgId, msg);
  }
}

function putBack(entries: { uuid: string; msgId: bigint; msg: any }[]) {
  for (const { uuid, msgId } of entries) restored.add(keyOf(uuid, msgId));
  store.setState((draft: any) => {
    for (const { uuid, msgId, msg } of entries) draft.messaging.conversations[uuid]?.messages?.set(msgId, msg);
  });
}

function restoreDeleted() {
  const state = store.getState();
  const conversations = state.messaging.conversations;
  const myId = String(state.auth?.userId?.str ?? state.auth?.userId);
  const toRestore: { uuid: string; msgId: bigint; msg: any }[] = [];

  for (const [uuid, convCache] of cache) {
    const messages = conversations[uuid]?.messages;
    if (messages == null) continue; // purged on chat close, not deleted
    for (const [msgId, msg] of convCache) {
      // Your own deletes stay deleted; only keep what someone else removed.
      if (!messages.has(msgId) && String(msg.senderId?.str ?? msg.senderId) !== myId) {
        toRestore.push({ uuid, msgId, msg });
      }
    }
  }
  if (toRestore.length === 0) return;

  putBack(toRestore);
  logInfo(`Anti-Delete: kept ${toRestore.length} deleted message(s)`);
  const deletedAt = Date.now();
  saveDeleted(
    toRestore.map(({ uuid, msgId, msg }) => ({
      key: keyOf(uuid, msgId),
      conversationUuid: uuid,
      message: msg,
      deletedAt,
    })),
  ).catch((error) => logError('Anti-Delete: could not save deleted messages', error));
}

// When a chat's messages load, put back anything saved from an earlier session.
function hydrate(uuid: string) {
  if (hydrated.has(uuid)) return;
  hydrated.add(uuid);
  loadDeleted(uuid)
    .then((saved) => {
      const messages = store.getState().messaging.conversations[uuid]?.messages;
      if (messages == null) {
        hydrated.delete(uuid); // chat closed before the read finished; retry next time it loads
        return;
      }
      const missing = saved
        .filter(({ message }) => !messages.has(message.descriptor.messageId))
        .map(({ message }) => ({ uuid, msgId: message.descriptor.messageId as bigint, msg: message }));
      if (missing.length > 0) putBack(missing);
      for (const { message } of saved) restored.add(keyOf(uuid, message.descriptor.messageId));
    })
    .catch((error) => logError('Anti-Delete: could not load deleted messages', error));
}

function onConversationsChanged() {
  const conversations = store.getState().messaging.conversations;
  for (const [uuid, conv] of Object.entries(conversations) as [string, any][]) {
    if (conv?.messages == null) continue;
    cacheConversation(uuid, conv.messages);
    hydrate(uuid);
  }
  restoreDeleted();
}

// ── Badges ───────────────────────────────────────────────────────────────────

const BADGE_ATTR = 'data-cc-antidelete';
const CSS = `
  [${BADGE_ATTR}]::after { display: block; font-size: 11px; opacity: 0.85; margin-top: 2px; }
  [${BADGE_ATTR}="deleted"]::after { content: 'Deleted by sender'; color: #ff453a; }
  [${BADGE_ATTR}="edited"]::after { content: attr(data-cc-edit-label); color: #ff9f0a; }
`;

// The `message` prop sits a few fibers BELOW each chat <li>, not above it.
function getMessageForLi(li: Element): any {
  const fiberKey = Object.keys(li).find((key) => key.startsWith('__reactFiber$'));
  const root = fiberKey ? (li as any)[fiberKey] : null;
  const queue: [any, number][] = root ? [[root, 0]] : [];
  // ponytail: BFS capped at depth 8; message props measured at depth 1–5
  while (queue.length > 0) {
    const [fiber, depth] = queue.shift()!;
    const msg = fiber.memoizedProps?.message;
    if (msg?.messageContent != null && msg.descriptor != null) return msg;
    if (depth < 8) for (let child = fiber.child; child != null; child = child.sibling) queue.push([child, depth + 1]);
  }
  return null;
}

function badgeMessages() {
  for (const li of document.querySelectorAll('li')) {
    // A message group <li> wraps per-message <li>s; label only the innermost to avoid a doubled badge.
    if (li.querySelector('li') != null) continue;
    const msg = getMessageForLi(li);
    if (msg == null) continue;
    const uuid = msg.descriptor.conversationId?.str;
    const msgId = msg.descriptor.messageId;
    const history = editHistory.get(String(msgId));

    if (uuid != null && restored.has(keyOf(uuid, msgId))) {
      li.setAttribute(BADGE_ATTR, 'deleted');
    } else if (history != null) {
      li.setAttribute(BADGE_ATTR, 'edited');
      li.setAttribute(
        'data-cc-edit-label',
        `Edited (${history.length} earlier version${history.length > 1 ? 's' : ''})`,
      );
    } else if (li.hasAttribute(BADGE_ATTR)) {
      li.removeAttribute(BADGE_ATTR);
      li.removeAttribute('data-cc-edit-label');
    }
  }
}

class AntiDelete extends Module {
  constructor() {
    super('Anti Delete');
    settings.on('ANTI_DELETE.setting:update', () => this.load());
  }

  load() {
    const enabled = settings.getSetting('ANTI_DELETE');

    if (enabled && unsubscribe == null) {
      onConversationsChanged();
      unsubscribe = store.subscribe((state: any) => state.messaging.conversations, onConversationsChanged);
      styleEl = document.createElement('style');
      styleEl.textContent = CSS;
      document.head.appendChild(styleEl);
      domObserver = new MutationObserver(badgeMessages);
      domObserver.observe(document.body, { childList: true, subtree: true });
      badgeMessages();
    }

    if (!enabled && unsubscribe != null) {
      unsubscribe();
      unsubscribe = null;
      cache.clear();
      editHistory.clear();
      restored.clear();
      hydrated.clear();
      domObserver?.disconnect();
      domObserver = null;
      styleEl?.remove();
      styleEl = null;
      document.querySelectorAll(`[${BADGE_ATTR}]`).forEach((el) => {
        el.removeAttribute(BADGE_ATTR);
        el.removeAttribute('data-cc-edit-label');
      });
    }
  }
}

export default new AntiDelete();
