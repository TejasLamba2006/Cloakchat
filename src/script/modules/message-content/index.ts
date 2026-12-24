import settings from '../../lib/settings';
import Module from '../../lib/module';
import { reportError } from '../../lib/report';
import { getSnapchatStore, getSnapchatWebpackModuleId, getSnapchatWebpackRequire } from '../../utils/snapchat';

const store = getSnapchatStore();

// MessageContent proto codec: the module whose only export is `v` (encode/decode).
let contentProto: any = null;

function getContentProto(): any {
  if (contentProto != null) return contentProto;
  const id = getSnapchatWebpackModuleId(
    (module) =>
      module.includes('n.d(t,{v:()=>') && module.includes('liveLocationShare') && module.includes('externalMedia'),
  );
  contentProto = id == null ? null : getSnapchatWebpackRequire()?.<any>(id)?.v;
  return contentProto;
}

// Re-encode externalMedia as a snapdoc. Byte-splicing breaks once a snapdoc is ≥128 bytes (multi-byte varint lengths).
function externalMediaToSnap(content: Uint8Array): Uint8Array | null {
  const proto = getContentProto();
  if (proto == null) return null;
  const decoded = proto.decode(content);
  const snapdoc = decoded.content?.$case === 'externalMedia' ? decoded.content.externalMedia.snapdoc?.[0] : null;
  if (snapdoc == null) return null;
  return proto.encode({ ...decoded, content: { $case: 'snapdoc', snapdoc } }).finish();
}

// Snapchat only accepts these upload types; adding video lets the composer + dropzone pass video files through.
const VIDEO_TYPES = ['video/mp4', 'video/quicktime', 'video/webm'];
const UPLOAD_ACCEPT = 'image/png, image/jpeg, image/jpg, image/gif';
let uploadTypes: Record<string, unknown> | null = null;
let inputObserver: MutationObserver | null = null;

function getUploadTypes(): Record<string, unknown> | null {
  if (uploadTypes != null) return uploadTypes;
  const id = getSnapchatWebpackModuleId(
    (module) => module.includes('"image/gif":[]') && module.includes('sendMediaMessage'),
  );
  const module = id == null ? null : getSnapchatWebpackRequire()?.<Record<string, any>>(id);
  uploadTypes = Object.values(module ?? {}).find(
    (value) => value?.['image/gif'] != null && value?.['image/png'] != null,
  );
  return uploadTypes;
}

function patchFileInputs() {
  for (const input of document.querySelectorAll<HTMLInputElement>(`input[type=file][accept="${UPLOAD_ACCEPT}"]`)) {
    input.accept = `${UPLOAD_ACCEPT}, ${VIDEO_TYPES.join(', ')}`;
  }
}

function setVideoUploads(enabled: boolean) {
  const types = getUploadTypes();
  if (types == null) return;
  for (const type of VIDEO_TYPES) {
    if (enabled) types[type] = [];
    else delete types[type];
  }

  if (enabled && inputObserver == null) {
    inputObserver = new MutationObserver(patchFileInputs);
    inputObserver.observe(document.body, { childList: true, subtree: true });
    patchFileInputs();
  }
  if (!enabled && inputObserver != null) {
    inputObserver.disconnect();
    inputObserver = null;
  }
}

let oldGetConversationManager: any = null;
let newGetConversationManager: any = null;

function patchSendMessageWithContent(mananger: any) {
  return new Proxy(mananger, {
    get(target, prop, receiver) {
      if (prop !== 'sendMessageWithContent') {
        return Reflect.get(target, prop, receiver);
      }

      return new Proxy(target[prop], {
        apply(targetFunc, thisArg, args) {
          const [, message] = args;

          if (settings.getSetting('UPLOAD_SNAPS') && message.contentType === 3) {
            try {
              const content = externalMediaToSnap(message.content);
              if (content != null) {
                message.contentType = 1;
                message.savePolicy = 2;
                message.platformAnalytics.metricsMessageType = 3;
                message.content = content;
              }
            } catch (error) {
              // Fall back to sending as normal chat media rather than dropping the upload.
              reportError('Couldn’t make it a snap, so it was sent as chat media', error);
            }
          }

          if (settings.getSetting('SEND_UNSAVEABLE_MESSAGES')) {
            message.savePolicy = 0;
          }

          return Reflect.apply(targetFunc, thisArg, args);
        },
      });
    },
  });
}

class MessageContent extends Module {
  constructor() {
    super('Message Content');
    store.subscribe((storeState: any) => storeState.messaging, this.load.bind(this));
    settings.on('UPLOAD_SNAPS.setting:update', () => this.load());
    settings.on('SEND_UNSAVEABLE_MESSAGES.setting:update', () => this.load());
  }

  load() {
    const messagingClient = store.getState().messaging;
    if (messagingClient?.client == null) {
      return;
    }

    const uploadSnapsEnabled = settings.getSetting('UPLOAD_SNAPS');
    const sendUnsaveableMessagesEnabled = settings.getSetting('SEND_UNSAVEABLE_MESSAGES');
    const enabled = uploadSnapsEnabled || sendUnsaveableMessagesEnabled;
    setVideoUploads(uploadSnapsEnabled);

    const changedValues: any = {};

    if (!enabled && oldGetConversationManager != null) {
      changedValues.getConversationManager = oldGetConversationManager;
      oldGetConversationManager = null;
      newGetConversationManager = null;
    }

    if (enabled && messagingClient.client.getConversationManager !== newGetConversationManager) {
      oldGetConversationManager = messagingClient.client.getConversationManager;

      newGetConversationManager = new Proxy(oldGetConversationManager, {
        apply: (targetFunc, thisArg, args) => {
          const conversationManager = Reflect.apply(targetFunc, thisArg, args);
          return patchSendMessageWithContent(conversationManager);
        },
      });

      changedValues.getConversationManager = newGetConversationManager;
    }

    if (Object.keys(changedValues).length === 0) {
      return;
    }

    store.setState({ messaging: { ...messagingClient, client: { ...messagingClient.client, ...changedValues } } });
  }
}

export default new MessageContent();
