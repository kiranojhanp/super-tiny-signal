import { describe, expect, test } from "bun:test";

import { createIndexedDBStorage } from "../../src/persist/indexedDBStorage.js";

class FakeRequest {
  result: unknown = undefined;
  error: unknown = null;
  onsuccess: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onupgradeneeded: (() => void) | null = null;
}

function createFakeIndexedDB() {
  const data = new Map<string, unknown>();
  let opens = 0;
  let closes = 0;
  let transactions = 0;

  const makeDatabase = () => ({
    objectStoreNames: { contains: () => true },
    createObjectStore() {},
    close() {
      closes++;
    },
    transaction() {
      transactions++;
      const request = new FakeRequest();
      const objectStore = {
        get(key: string) {
          queueMicrotask(() => {
            request.result = data.get(key);
            request.onsuccess?.();
          });
          return request;
        },
        put(value: unknown, key: string) {
          queueMicrotask(() => {
            data.set(key, value);
            request.result = value;
            request.onsuccess?.();
          });
          return request;
        },
      };
      return { objectStore: () => objectStore };
    },
  });

  const indexedDB = {
    open() {
      opens++;
      const request = new FakeRequest();
      queueMicrotask(() => {
        request.result = makeDatabase();
        request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request;
    },
  };

  return {
    indexedDB,
    data,
    stats: () => ({ opens, closes, transactions }),
  };
}

async function withFakeIndexedDB<T>(
  run: (fake: ReturnType<typeof createFakeIndexedDB>) => Promise<T>
): Promise<T> {
  const fake = createFakeIndexedDB();
  const globals = globalThis as unknown as { indexedDB?: unknown };
  const previous = globals.indexedDB;
  globals.indexedDB = fake.indexedDB;
  try {
    return await run(fake);
  } finally {
    if (previous === undefined) delete globals.indexedDB;
    else globals.indexedDB = previous;
  }
}

describe("reliability: IndexedDB adapter", () => {
  test("reads and writes values", async () => {
    await withFakeIndexedDB(async (fake) => {
      const adapter = createIndexedDBStorage("db", "store", 1);
      await adapter.setItem("key", { n: 1 });
      await expect(adapter.getItem("key")).resolves.toEqual({ n: 1 });
      expect(fake.data.get("key")).toEqual({ n: 1 });
    });
  });

  test.failing("reuses and closes the IndexedDB connection", async () => {
    await withFakeIndexedDB(async (fake) => {
      const adapter = createIndexedDBStorage("db", "store", 1);
      await adapter.getItem("key");
      await adapter.setItem("key", { n: 1 });

      const { opens, closes } = fake.stats();
      // A new connection is opened for each operation and never closed.
      expect(opens).toBe(1);
      expect(closes).toBeGreaterThanOrEqual(1);
    });
  });
});
