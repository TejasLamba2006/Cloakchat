import settings from '../../lib/settings';
import Module from '../../lib/module';

class MediaRestrictions extends Module {
  constructor() {
    super('Media Restrictions');
    settings.on(`UNLIMITED_FILE_SIZE.setting:update`, this.load);
  }

  load() {
    if (settings.getSetting('UNLIMITED_FILE_SIZE')) {
      Object.defineProperty(window.File.prototype, 'size', { get: () => 500, configurable: true });
    } else {
      // The real getter is inherited from Blob, so removing ours brings it back.
      Reflect.deleteProperty(window.File.prototype, 'size');
    }
  }
}

export default new MediaRestrictions();
