import settings from '../../lib/settings';
import Module from '../../lib/module';
import { logError, logInfo } from '../../lib/debug';
import { getSnapchatStore } from '../../utils/snapchat';

const store = getSnapchatStore();
const CHECK_INTERVAL_MS = 30 * 60 * 1000;
const EXPIRY_THRESHOLD_MS = 4 * 60 * 60 * 1000;

let timer = 0;
const sentThisSession = new Set<string>();

// ponytail: 1x1 black JPEG via canvas.toDataURL; ~600 bytes, smallest valid JPEG snap
let blackPixel: Blob | null = null;
function getBlackPixel(): Blob {
  if (blackPixel != null) return blackPixel;
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 1, 1);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.1);
  const binary = atob(dataUrl.split(',')[1]!);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  blackPixel = new Blob([bytes], { type: 'image/jpeg' });
  return blackPixel;
}

async function checkStreaks() {
  const feed = store.getState().messaging.feed;
  if (feed == null) return;

  const now = Date.now();
  for (const [uuid, item] of Object.entries(feed) as [string, any][]) {
    const streak = item.streakMetadata;
    if (streak == null || streak.count <= 0 || streak.isFrozen) continue;

    const expiry = Number(streak.expirationTimestampMs);
    if (!expiry || expiry <= now || expiry - now > EXPIRY_THRESHOLD_MS) continue;
    if (sentThisSession.has(uuid)) continue;

    const conversationId = item.conversationId;
    if (conversationId == null) continue;

    sentThisSession.add(uuid);
    const title = item.conversationTitle || uuid.slice(0, 8);
    logInfo(
      `Streak Keeper: sending to ${title} (streak ${streak.count}, expires in ${Math.round((expiry - now) / 3600000)}h)`,
    );

    try {
      const dest = { conversations: [conversationId], stories: [], phoneNumbers: [], massSnaps: [] };
      const snap = {
        media: getBlackPixel(),
        mediaType: 'Image' as const,
        hasAudio: false,
        loopPlayback: false,
        overlayMedia: undefined,
        videoCodec: undefined,
      };
      await new Promise<void>((resolve, reject) => {
        store.getState().messaging.sendSnap(
          dest,
          snap,
          'Conversation',
          () => {},
          () => resolve(),
          (err: any) => reject(err),
          'camera',
        );
      });
      logInfo(`Streak Keeper: sent to ${title}`);
    } catch (error) {
      logError(`Streak Keeper: failed for ${title}:`, error);
      sentThisSession.delete(uuid); // allow retry next check
    }
  }
}

class StreakKeeper extends Module {
  constructor() {
    super('Streak Keeper');
    settings.on('STREAK_KEEPER.setting:update', () => this.load());
  }

  load() {
    const enabled = settings.getSetting('STREAK_KEEPER');

    if (enabled && timer === 0) {
      checkStreaks();
      timer = window.setInterval(checkStreaks, CHECK_INTERVAL_MS);
    }

    if (!enabled && timer !== 0) {
      clearInterval(timer);
      timer = 0;
      sentThisSession.clear();
    }
  }
}

export default new StreakKeeper();
