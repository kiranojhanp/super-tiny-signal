import { afterEach, describe, expect, test } from "bun:test";

import { createStore } from "../../src/store/createStore.js";
import { persist } from "../../src/persist/persist.js";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function expectNoGlobalPollution() {
  const probe = {} as Record<string, unknown>;
  expect(probe.polluted).toBeUndefined();
  expect(probe.evil).toBeUndefined();
  expect((Object.prototype as Record<string, unknown>).polluted).toBeUndefined();
  expect((Object.prototype as Record<string, unknown>).evil).toBeUndefined();
}

afterEach(() => {
  delete (Object.prototype as Record<string, unknown>).polluted;
  delete (Object.prototype as Record<string, unknown>).evil;
});

describe("security: prototype pollution", () => {
  test("setState rejects __proto__, constructor and prototype payloads without polluting", () => {
    const store = createStore(() => ({ n: 0 }));
    const warnings = console.warn;
    console.warn = () => {};

    try {
      store.setState(JSON.parse('{"__proto__":{"polluted":true}}'));
      store.setState(JSON.parse('{"constructor":{"prototype":{"polluted":true}}}'));
      store.setState(JSON.parse('{"prototype":{"polluted":true}}'));
    } finally {
      console.warn = warnings;
    }

    expectNoGlobalPollution();
    expect(store.n.value).toBe(0);
    expect(store.getState().n).toBe(0);
  });

  test("an own __proto__ key in the initializer stays an own property", () => {
    const store = createStore(() =>
      JSON.parse('{"__proto__":{"polluted":true},"n":1}')
    );

    expect(Object.prototype.hasOwnProperty.call(store, "__proto__")).toBe(true);
    expect(Object.getPrototypeOf(store)).toBe(Object.prototype);
    expectNoGlobalPollution();

    const state = store.getState();
    expect(Object.getPrototypeOf(state)).toBe(Object.prototype);
    expect((state as Record<string, unknown>).__proto__).toEqual({ polluted: true });
    expectNoGlobalPollution();
  });

  test("a constructor state key does not replace Object.prototype.constructor", () => {
    const store = createStore(() => ({ constructor: 5 } as Record<string, unknown>));

    expect(Object.prototype.hasOwnProperty.call(store, "constructor")).toBe(true);
    expect(typeof (Object as unknown as { constructor: unknown }).constructor).toBe("function");
    expectNoGlobalPollution();
  });

  test.failing(
    "inherited enumerable keys in an updater cannot mutate store state",
    () => {
      const store = createStore(() => ({ count: 0 }));
      const malicious = Object.create({ count: 999 }) as { count: number };

      store.setState(malicious);

      // for..in walks the prototype chain, so the inherited key is applied.
      expect(store.count.value).toBe(0);
    }
  );

  test("persisted __proto__ payload does not pollute globals", async () => {
    const data: Record<string, string> = {
      proto: JSON.stringify({
        version: 1,
        state: JSON.parse('{"__proto__":{"polluted":true},"n":7}'),
      }),
    };
    const warnings = console.warn;
    console.warn = () => {};

    try {
      const store = createStore<{ n: number }>(
        persist(() => ({ n: 0 }), {
          name: "proto",
          storage: {
            getItem: async (key) => data[key] ?? null,
            setItem: async (key, value) => {
              data[key] = String(value);
            },
          },
        })
      );
      await tick();

      expectNoGlobalPollution();
      expect(store.n.value).toBe(7);
    } finally {
      console.warn = warnings;
    }
  });

  test("persisted constructor.prototype payload does not pollute globals", async () => {
    const data: Record<string, string> = {
      ctor: JSON.stringify({
        version: 1,
        state: JSON.parse('{"constructor":{"prototype":{"polluted":true}},"n":8}'),
      }),
    };
    const warnings = console.warn;
    console.warn = () => {};

    try {
      const store = createStore<{ n: number }>(
        persist(() => ({ n: 0 }), {
          name: "ctor",
          storage: {
            getItem: async (key) => data[key] ?? null,
            setItem: async (key, value) => {
              data[key] = String(value);
            },
          },
        })
      );
      await tick();

      expectNoGlobalPollution();
      expect(store.n.value).toBe(8);
    } finally {
      console.warn = warnings;
    }
  });

  test("persisted data cannot replace a store method", async () => {
    const data: Record<string, string> = {
      method: JSON.stringify({
        version: 1,
        state: { n: 5, inc: "malicious" },
      }),
    };
    const errors: string[] = [];
    const store = createStore<{ n: number; inc: () => void }>(
      persist(
        (set) => ({ n: 0, inc: () => set((s) => ({ n: s.n + 1 })) }),
        {
          name: "method",
          storage: {
            getItem: async (key) => data[key] ?? null,
            setItem: async (key, value) => {
              data[key] = String(value);
            },
          },
          onError: (_error, operation) => errors.push(operation),
        }
      )
    );

    await tick();

    expect(errors).toEqual(["load"]);
    expect(typeof store.inc).toBe("function");
    expectNoGlobalPollution();
  });
});
