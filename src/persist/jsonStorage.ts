import { StorageAdapter } from "../types/index.js";

/**
 * createJSONStorage wraps an underlying storage (which can be synchronous
 * like localStorage or asynchronous like an IndexedDB adapter) and returns a StorageAdapter.
 *
 * The provided storageFactory should return an object that implements getItem and setItem.
 * createJSONStorage will always JSON‑parse the result of getItem and JSON‑stringify
 * values in setItem.
 */
export function createJSONStorage(
  storageFactory: () => Storage
): StorageAdapter {
  return {
    // `async` so that synchronous failures (corrupt JSON, quota errors, a
    // throwing storageFactory) surface as rejected promises, which `persist`
    // routes to `onError`, instead of throwing out of the caller.
    async getItem(key: string) {
      const item = storageFactory().getItem(key);
      return item ? JSON.parse(item) : null;
    },
    async setItem(key: string, value: unknown) {
      storageFactory().setItem(key, JSON.stringify(value));
    },
  };
}
