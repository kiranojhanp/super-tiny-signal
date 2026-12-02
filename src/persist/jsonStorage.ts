import { StorageAdapter } from "../types/index.js";

/**
 * Wraps a synchronous `Storage`-like object (localStorage, sessionStorage, or
 * a compatible memory shim) as an async storage adapter.
 *
 * Serialization belongs to `persist`: this adapter passes the serialized
 * string through exactly once, so values are not double-encoded.
 */
export function createJSONStorage(
  storageFactory: () => Storage
): StorageAdapter {
  return {
    async getItem(key: string) {
      return storageFactory().getItem(key);
    },
    async setItem(key: string, value: unknown) {
      storageFactory().setItem(key, String(value));
    },
    async removeItem(key: string) {
      storageFactory().removeItem(key);
    },
  };
}
