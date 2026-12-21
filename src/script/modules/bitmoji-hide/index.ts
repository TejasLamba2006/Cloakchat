import { BitmojiPresence } from '../../lib/constants';
import settings from '../../lib/settings';
import Module from '../../lib/module';
import { getSnapchatStore } from '../../utils/snapchat';

const store = getSnapchatStore();

let oldCreatePresenceSession: any = null;
let newCreatePresenceSession: any = null;

class BitmojiHide extends Module {
  constructor() {
    super('Bitmoji Hide');
    // ponytail: presence object is subscribed since it holds createPresenceSession
    store.subscribe((storeState: any) => storeState.presence, this.load.bind(this));
    settings.on(`BITMOJI_PRESENCE.setting:update`, () => this.load());
  }

  load(presenceClient?: any) {
    presenceClient = presenceClient ?? store.getState().presence;
    if (presenceClient == null) {
      return;
    }

    const bitmojiPresence = settings.getSetting('BITMOJI_PRESENCE');
    const enabled = bitmojiPresence === BitmojiPresence.HIDE;
    const changedValues: any = {};

    if (enabled && presenceClient.createPresenceSession !== newCreatePresenceSession) {
      oldCreatePresenceSession = presenceClient.createPresenceSession;

      newCreatePresenceSession = new Proxy(oldCreatePresenceSession, {
        apply: async function (target: any, thisArg: any, args: any[]) {
          const presenceSession = (await Reflect.apply(target, thisArg, args)) as any;
          if (presenceSession?.activate) {
            presenceSession.activate = () => {};
          }
          return presenceSession;
        },
      });

      changedValues.createPresenceSession = newCreatePresenceSession;
    }

    if (!enabled && oldCreatePresenceSession != null) {
      changedValues.createPresenceSession = oldCreatePresenceSession;
      oldCreatePresenceSession = null;
      newCreatePresenceSession = null;
    }

    if (Object.keys(changedValues).length === 0) {
      return;
    }

    store.setState({ presence: { ...presenceClient, ...changedValues } });
  }
}

export default new BitmojiHide();
