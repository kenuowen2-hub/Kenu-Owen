import type { OfflineQueueItem } from '../types/dars';

const DB_NAME = 'dars2_offline_store';
const DB_VERSION = 1;
const STORE_QUEUE = 'sync_queue';
const STORE_CACHE = 'record_cache';
const STORE_META = 'sync_meta';

function openIndexedDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this environment.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        db.createObjectStore(STORE_QUEUE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_CACHE)) {
        db.createObjectStore(STORE_CACHE, { keyPath: 'cacheKey' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openIndexedDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve((req.result as T[]) ?? []);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB read failed'));
  });
}

async function idbPut<T>(storeName: string, value: T): Promise<void> {
  const db = await openIndexedDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
  });
}

async function idbDelete(storeName: string, key: string): Promise<void> {
  const db = await openIndexedDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB delete failed'));
  });
}

async function idbGet<T>(storeName: string, key: string): Promise<T | null> {
  const db = await openIndexedDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve((req.result as T) ?? null);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB get failed'));
  });
}

export const offlineStorage = {
  isDesktop(): boolean {
    return typeof window !== 'undefined' && Boolean(window.darsDesktop?.isDesktop);
  },

  backendName(): 'electron-sqlite' | 'indexeddb' {
    return this.isDesktop() ? 'electron-sqlite' : 'indexeddb';
  },

  async getSyncQueue(userId: string): Promise<OfflineQueueItem[]> {
    if (window.darsDesktop) {
      return window.darsDesktop.getSyncQueue(userId);
    }
    try {
      const items = await idbGetAll<OfflineQueueItem>(STORE_QUEUE);
      return items.filter((item) => item.userId === userId);
    } catch {
      return [];
    }
  },

  async saveSyncItem(item: OfflineQueueItem): Promise<void> {
    if (window.darsDesktop) {
      await window.darsDesktop.enqueueSyncItem(item);
      return;
    }
    await idbPut(STORE_QUEUE, item);
  },

  async removeSyncItem(id: string): Promise<void> {
    if (window.darsDesktop) {
      await window.darsDesktop.removeSyncItem(id);
      return;
    }
    await idbDelete(STORE_QUEUE, id);
  },

  async saveCachedRecords(
    collectionName: string,
    userId: string,
    records: Record<string, unknown>[]
  ): Promise<void> {
    if (window.darsDesktop) {
      await window.darsDesktop.saveCachedRecords(collectionName, userId, records);
      return;
    }
    try {
      await idbPut(STORE_CACHE, {
        cacheKey: `${userId}::${collectionName}`,
        records,
        updatedAt: new Date().toISOString(),
      });
    } catch {
      // Ignore cache write errors in restricted private-mode contexts
    }
  },

  async loadCachedRecords(
    collectionName: string,
    userId: string
  ): Promise<Record<string, unknown>[]> {
    if (window.darsDesktop) {
      return window.darsDesktop.loadCachedRecords(collectionName, userId);
    }
    try {
      const entry = await idbGet<{ records: Record<string, unknown>[] }>(
        STORE_CACHE,
        `${userId}::${collectionName}`
      );
      return entry?.records ?? [];
    } catch {
      return [];
    }
  },

  async getMeta(key: string): Promise<string | null> {
    if (window.darsDesktop) {
      return window.darsDesktop.getSyncMeta(key);
    }
    try {
      const row = await idbGet<{ key: string; value: string }>(STORE_META, key);
      return row?.value ?? null;
    } catch {
      return null;
    }
  },

  async setMeta(key: string, value: string): Promise<void> {
    if (window.darsDesktop) {
      await window.darsDesktop.setSyncMeta(key, value);
      return;
    }
    try {
      await idbPut(STORE_META, { key, value });
    } catch {
      // Ignore
    }
  },
};
