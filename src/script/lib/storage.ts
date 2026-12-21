import cookies from 'cookies-js';

const PREFIX = 'cc_';
const LEGACY_PREFIX = 'bs_';
const MIGRATED_FLAG = `${PREFIX}legacy_keys_migrated`;

class Storage {
  localStorageSupport: boolean;

  constructor() {
    this.localStorageSupport = true;

    try {
      window.localStorage.setItem('local_storage_test', 'it works!');
      window.localStorage.removeItem('local_storage_test');
    } catch (e) {
      this.localStorageSupport = false;
    }

    if (this.localStorageSupport) {
      this.migrateLegacyKeys();
    }
  }

  // Copies settings saved under the old `bs_` prefix once. Old keys stay so a still-installed old build keeps working.
  // shortcut: users on the cookie fallback are not migrated, upgrade if that path ever matters.
  private migrateLegacyKeys() {
    try {
      const ls = window.localStorage;
      if (ls.getItem(MIGRATED_FLAG)) {
        return;
      }
      for (const key of Object.keys(ls)) {
        if (!key.startsWith(LEGACY_PREFIX)) {
          continue;
        }
        const next = `${PREFIX}${key.slice(LEGACY_PREFIX.length)}`;
        const value = ls.getItem(key);
        if (value != null && ls.getItem(next) == null) {
          ls.setItem(next, value);
        }
      }
      ls.setItem(MIGRATED_FLAG, '1');
    } catch (e) {
      // Retry on the next load.
    }
  }

  get(_id: string, prefix: string = PREFIX) {
    let id = _id;

    if (prefix != null) {
      id = `${prefix}${id}`;
    }

    try {
      const value = this.localStorageSupport ? window.localStorage.getItem(id) : cookies.get(id);
      if (value == null) {
        return null;
      }
      return JSON.parse(value);
    } catch (e) {
      return null;
    }
  }

  set(_id: string, value: any, prefix: string = PREFIX) {
    let id = _id;

    if (prefix != null) {
      id = `${prefix}${id}`;
    }

    const stringifiedValue = JSON.stringify(value);

    if (this.localStorageSupport) {
      window.localStorage.setItem(id, stringifiedValue);
    } else {
      cookies.set(id, value, { expires: Infinity });
    }
  }
}

export default new Storage();
