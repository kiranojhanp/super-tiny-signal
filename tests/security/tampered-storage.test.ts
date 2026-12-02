import { describe, expect, test } from "bun:test";

import { createStore } from "../../src/store/createStore.js";
import { persist } from "../../src/persist/persist.js";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

type RawAdapter = {
  getItem(key: string): Promise<unknown>;
  setItem(key: string, value: unknown): Promise<void>;
};

function storageWith(payload: unknown, key = "s") {
  const writes: string[] = [];
  const adapter: RawAdapter = {
    getItem: async (requested) => (requested === key ? payload : null),
    setItem: async (_requested, value) => {
      writes.push(String(value));
    },
  };
  return { adapter, writes };
}

function makeStore(payload: unknown) {
  const errors: string[] = [];
  const backing = storageWith(payload);
  const store = createStore<{ n: number; inc: () => void }>(
    persist(
      (set) => ({ n: 0, inc: () => set((s) => ({ n: s.n + 1 })) }),
      {
        name: "s",
        storage: backing.adapter,
        onError: (_error, operation) => errors.push(operation),
      }
    )
  );
  return { store, errors, writes: backing.writes };
}

describe("security: tampered storage payloads", () => {
  test("non-object state values do not crash or corrupt the store", async () => {
    const payloads = [
      JSON.stringify({ version: 1, state: 42 }),
      JSON.stringify({ version: 1, state: null }),
      JSON.stringify({ version: 1, state: [1, 2, 3] }),
      JSON.stringify({ version: 1, state: "not-an-object" }),
    ];

    const warnings = console.warn;
    console.warn = () => {};
    try {
      for (const payload of payloads) {
        const { store } = makeStore(payload);
        await tick();
        expect(store.n.value).toBe(0);
        store.inc();
        expect(store.n.value).toBe(1);
      }
    } finally {
      console.warn = warnings;
    }
  });

  test("extra state keys are ignored while known keys load", async () => {
    const warnings = console.warn;
    let warned = 0;
    console.warn = () => {
      warned++;
    };
    try {
      const { store } = makeStore(
        JSON.stringify({
          version: 1,
          state: { n: 9, unknown: "ignored", another: { deep: true } },
        })
      );
      await tick();
      expect(store.n.value).toBe(9);
      expect(warned).toBeGreaterThanOrEqual(2);
    } finally {
      console.warn = warnings;
    }
  });

  test("deeply nested JSON is handled without crashing", async () => {
    const depth = 100_000;
    const payload = `${"[".repeat(depth)}0${"]".repeat(depth)}`;
    const warnings = console.warn;
    let warned = 0;
    console.warn = () => {
      warned++;
    };

    try {
      const { store } = makeStore(payload);
      await tick();
      expect(store.n.value).toBe(0);
      expect(warned).toBeGreaterThanOrEqual(1);
      store.inc();
      expect(store.n.value).toBe(1);
    } finally {
      console.warn = warnings;
    }
  });

  test("a large valid payload loads", async () => {
    const blob = "y".repeat(2_000_000);
    const warnings = console.warn;
    console.warn = () => {};
    try {
      const { store } = makeStore(
        JSON.stringify({ version: 1, state: { n: 3, blob } })
      );
      await tick();
      expect(store.n.value).toBe(3);
    } finally {
      console.warn = warnings;
    }
  });

  test("a tampered method value is rejected and the method survives", async () => {
    const { store, errors } = makeStore(
      JSON.stringify({ version: 1, state: { n: 5, inc: "overwritten" } })
    );
    await tick();

    expect(errors).toEqual(["load"]);
    expect(typeof store.inc).toBe("function");
    // The rejected payload is applied atomically: n was not partially loaded.
    expect(store.n.value).toBe(0);
    store.inc();
    expect(store.n.value).toBe(1);
  });

  test("persisted getState/setState/subscribe keys cannot replace methods", async () => {
    for (const key of ["getState", "setState", "subscribe"]) {
      const { store, errors } = makeStore(
        JSON.stringify({ version: 1, state: { [key]: "malicious" } })
      );
      await tick();
      expect(errors).toEqual(["load"]);
      expect(typeof (store as unknown as Record<string, unknown>)[key]).toBe("function");
    }
  });

  test("a non-numeric version is treated as an unversioned payload", async () => {
    const warning = console.warn;
    console.warn = () => {};
    try {
      const { store } = makeStore(
        JSON.stringify({ version: "1", state: { n: 5 } })
      );
      await tick();
      expect(store.n.value).toBe(5);
    } finally {
      console.warn = warning;
    }
  });

  test("runtime types from storage can be validated", async () => {
    const errors: string[] = [];
    const store = createStore<{ n: number }>(
      persist(() => ({ n: 0 }), {
        name: "s",
        storage: storageWith({
          version: 1,
          state: { n: "not-a-number" },
        }).adapter,
        validate: (state) =>
          typeof (state as { n?: unknown }).n === "number",
        onError: (_error, operation) => errors.push(operation),
      })
    );

    await tick();
    expect(errors).toEqual(["load"]);
    expect(store.n.value).toBe(0);
  });

  test("an object-valued adapter hydrates and marks completion", async () => {
    const { adapter } = storageWith({ version: 1, state: { n: 7 } });
    const errors: string[] = [];
    const store = createStore<{ n: number; inc: () => void }>(
      persist(
        (set) => ({ n: 0, inc: () => set((s) => ({ n: s.n + 1 })) }),
        {
          name: "s",
          storage: adapter,
          onError: (_error, operation) => errors.push(operation),
        }
      )
    );
    await tick();

    expect(errors).toEqual([]);
    expect(store.n.value).toBe(7);
    expect(store.hydrated?.value).toBe(true);
  });
});
