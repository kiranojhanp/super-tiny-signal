import type { StorageAdapter } from "../types/index.js";

interface ClosableStorageAdapter extends StorageAdapter {
  close(): void;
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    transaction.onerror = () => reject(transaction.error);
  });
}

/**
 * Creates an IndexedDB storage adapter.
 *
 * One connection is cached per adapter and reused for every operation. Writes
 * resolve only after the transaction completes, and `close()` releases the
 * connection. `removeItem` deletes a single key.
 */
export function createIndexedDBStorage(
  dbName: string,
  storeName: string,
  version = 1
): StorageAdapter & { close(): void } {
  let database: Promise<IDBDatabase> | null = null;

  const getDatabase = (): Promise<IDBDatabase> => {
    if (!database) {
      database = openDB(dbName, storeName, version);
    }
    return database;
  };

  const adapter: ClosableStorageAdapter = {
    async getItem(key: string): Promise<unknown | null> {
      const db = await getDatabase();
      return await new Promise<unknown | null>((resolve, reject) => {
        const transaction = db.transaction(storeName, "readonly");
        const request = transaction.objectStore(storeName).get(key);
        request.onsuccess = () => resolve(request.result ?? null);
        request.onerror = () => reject(request.error);
      });
    },

    async setItem(key: string, value: unknown): Promise<void> {
      const db = await getDatabase();
      const transaction = db.transaction(storeName, "readwrite");
      transaction.objectStore(storeName).put(value, key);
      await transactionDone(transaction);
    },

    async removeItem(key: string): Promise<void> {
      const db = await getDatabase();
      const transaction = db.transaction(storeName, "readwrite");
      transaction.objectStore(storeName).delete(key);
      await transactionDone(transaction);
    },

    close(): void {
      if (!database) return;
      void database.then((db) => db.close());
      database = null;
    },
  };

  return adapter;
}

/**
 * Open (or create) an IndexedDB database with the specified store.
 */
function openDB(
  dbName: string,
  storeName: string,
  version: number
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName, version);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(storeName)) {
        db.createObjectStore(storeName);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
