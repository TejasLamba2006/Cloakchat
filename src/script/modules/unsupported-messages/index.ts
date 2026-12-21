import Module from '../../lib/module';
import { logError } from '../../lib/debug';
import { getSnapchatWebpackModuleId, getSnapchatWebpackRequire } from '../../utils/snapchat';

// Snapchat Web's sticker renderer handles gfycat/customSticker/bitmojiSticker but not snapSticker (Snapchat's own
// sticker packs), so those show "Not Supported on Web". The bitmoji path renders
// `metadata.bitmojiStickerMetadata.mediaContent.contentUrl` as a plain <img>, so we rewrite snapSticker into that
// shape at decode time. Patching the shared MessageContent codec reaches every renderer without touching the UI.

// Only trust Snapchat CDNs; the URL comes from message content another user controls.
function isSnapchatCdn(url: string) {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' && (hostname.endsWith('.sc-cdn.net') || hostname.endsWith('.snapchat.com'));
  } catch {
    return false;
  }
}

function rewriteSnapSticker(message: any) {
  const creativeToolItem = message?.content?.$case === 'creativeToolItem' ? message.content.creativeToolItem : null;
  const entity = creativeToolItem?.item?.entity?.entityOneof;
  if (entity?.$case !== 'snapSticker') return;

  const mediaContent = entity.snapSticker?.mediaContent;
  if (!isSnapchatCdn(mediaContent?.contentUrl ?? '')) return;

  creativeToolItem.item.entity.entityOneof = { $case: 'bitmojiSticker', bitmojiSticker: { comicId: '' } };
  creativeToolItem.metadata = {
    metadataType: { $case: 'bitmojiStickerMetadata', bitmojiStickerMetadata: { mediaContent } },
  };
}

class UnsupportedMessages extends Module {
  constructor() {
    super('Unsupported Messages');
  }

  load() {
    const id = getSnapchatWebpackModuleId(
      (module) =>
        module.includes('n.d(t,{v:()=>') && module.includes('liveLocationShare') && module.includes('externalMedia'),
    );
    const codec = id == null ? null : getSnapchatWebpackRequire()?.<any>(id)?.v;
    if (typeof codec?.decode !== 'function') {
      logError('Unsupported Messages: MessageContent codec not found');
      return;
    }

    const decode = codec.decode;
    // ponytail: always on, no setting; it only changes how messages render locally. Add a toggle if it ever misfires.
    codec.decode = function (...args: unknown[]) {
      const message = decode.apply(this, args);
      try {
        rewriteSnapSticker(message);
      } catch (error) {
        logError('Unsupported Messages: rewrite failed', error);
      }
      return message;
    };
  }
}

export default new UnsupportedMessages();
