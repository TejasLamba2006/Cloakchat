import settings from '../../lib/settings';
import Module from '../../lib/module';
import { SettingId } from '../../lib/constants';
import { getCofStore } from '../../utils/snapchat';

// Snapchat reads flags as `(await getClientCofValue(key, default)).value`.
const COF_OVERRIDES: { setting: SettingId; key: string; value: unknown }[] = [
  // When true, sent snaps get a "sent from Snapchat Web" webPage attachment + upsell sticker; force it off.
  { setting: 'SNAP_AS_MOBILE', key: 'DWEB_SNAP_SENDING_CONTEXT', value: false },
  // Seconds before the idle page force-reloads; fed to setTimeout(ms), which overflows past 2^31-1 ms (~24.8 days).
  { setting: 'PREVENT_AUTO_RELOAD', key: 'DWEB_REFRESH_DURATION', value: 2_000_000 },
  { setting: 'STORY_REPLIES', key: 'DWEB_STORIES_REPLY', value: true },
  { setting: 'BLOCK_ADS', key: 'DWEB_ENABLE_ADS', value: 'disabled' },
  // "enabled" captures snaps as WebP at 0.99 quality instead of JPEG.
  { setting: 'HIGH_QUALITY_SNAPS', key: 'DWEB_CAMERA_QUALITY', value: 'enabled' },
  // EU-only (DSA) switch; shows "Why am I seeing this content?" → personalization opt-out on Spotlight everywhere.
  { setting: 'PERSONALIZATION_OPT_OUT', key: 'EU_DSA_PERSONALIZATION_ELIGIBLE', value: true },
];

const store = getCofStore();

let oldGetClientCofValue: any = null;
let newGetClientCofValue: any = null;

class ConditionOnsetFlags extends Module {
  constructor() {
    super('Condition Onset Flags');
    store.subscribe(({ getClientCofValue }: any) => getClientCofValue, this.load.bind(this));
    for (const { setting } of COF_OVERRIDES) settings.on(`${setting}.setting:update`, this.load.bind(this));
  }

  load() {
    const storeState = store.getState();
    if (storeState?.getClientCofValue == null) {
      return;
    }

    const enabled = COF_OVERRIDES.some(({ setting }) => settings.getSetting(setting));
    const changedValues: any = {};

    if (enabled && storeState.getClientCofValue !== newGetClientCofValue) {
      oldGetClientCofValue = storeState.getClientCofValue;

      newGetClientCofValue = new Proxy(oldGetClientCofValue, {
        apply(target: any, thisArg: any, args: any[]) {
          const original = Reflect.apply(target, thisArg, args);
          const override = COF_OVERRIDES.find(({ key, setting }) => key === args[0] && settings.getSetting(setting));
          if (override == null) {
            return original;
          }
          // Keep logExposure and any other fields; only swap the value.
          return Promise.resolve(original)
            .catch(() => ({}))
            .then((result: any) => ({ ...result, value: override.value }));
        },
      });

      changedValues.getClientCofValue = newGetClientCofValue;
    }

    if (!enabled && oldGetClientCofValue != null) {
      changedValues.getClientCofValue = oldGetClientCofValue;
      oldGetClientCofValue = null;
      newGetClientCofValue = null;
    }

    if (Object.keys(changedValues).length === 0) {
      return;
    }

    store.setState(changedValues);
  }
}

export default new ConditionOnsetFlags();
