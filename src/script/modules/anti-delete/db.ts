// IndexedDB store for messages other people delete, so they survive reloads.
// Message objects are structured-clonable (bigint ids, Uint8Array content), so they're stored as-is.

const DB_NAME = 'cloakchat';
const LEGACY_DB_NAME = 'betterchat';
const MIGRATED_KEY = 'cc_legacy_db_migrated';
const STORE = 'deleted-messages';

export interface SavedMessage {
  key: string; // `${conversationUuid}:${messageId}`
  conversationUuid: string;
  message: any;
  deletedAt: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(STORE, { keyPath: 'key' });
      store.createIndex('conversationUuid', 'conversationUuid');
    };
    request.onsuccess = () => {
      const db = request.result;
      migrateLegacyDb(db).then(
        () => resolve(db),
        () => resolve(db),
      );
    };
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

function readLegacyDb(): Promise<SavedMessage[]> {
  return new Promise((resolve) => {
    const request = indexedDB.open(LEGACY_DB_NAME);
    // An upgrade here means the old database never existed; abort so we do not create an empty one.
    request.onupgradeneeded = () => request.transaction?.abort();
    request.onerror = () => resolve([]);
    request.onsuccess = () => {
      const legacy = request.result;
      if (!legacy.objectStoreNames.contains(STORE)) {
        legacy.close();
        resolve([]);
        return;
      }
      const all = legacy.transaction(STORE).objectStore(STORE).getAll();
      all.onsuccess = () => {
        legacy.close();
        resolve(all.result);
      };
      all.onerror = () => {
        legacy.close();
        resolve([]);
      };
    };
  });
}

// One-time copy of saved deleted messages from the old database. The old database is left untouched.
async function migrateLegacyDb(db: IDBDatabase): Promise<void> {
  if (localStorage.getItem(MIGRATED_KEY)) {
    return;
  }
  const entries = await readLegacyDb();
  if (entries.length > 0) {
    const tx = db.transaction(STORE, 'readwrite');
    for (const entry of entries) tx.objectStore(STORE).put(entry);
    await done(tx);
  }
  localStorage.setItem(MIGRATED_KEY, '1');
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export async function saveDeleted(entries: SavedMessage[]): Promise<void> {
  const tx = (await open()).transaction(STORE, 'readwrite');
  for (const entry of entries) tx.objectStore(STORE).put(entry);
  return done(tx);
}

export async function loadDeleted(conversationUuid: string): Promise<SavedMessage[]> {
  const request = (await open())
    .transaction(STORE)
    .objectStore(STORE)
    .index('conversationUuid')
    .getAll(conversationUuid);
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
