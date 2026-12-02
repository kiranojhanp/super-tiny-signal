import { describe, expect, test } from "bun:test";

import { createStore } from "../../src/store/createStore.js";
import { persist } from "../../src/persist/persist.js";
import { createJSONStorage } from "../../src/persist/jsonStorage.js";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const encodeJSONStorage = (state: unknown, version = 1) =>
  JSON.stringify(JSON.stringify({ version, state }));

function rawMemory(seed: Record<string, string> = {}) {
  const data: Record<string, string> = { ...seed };
  const writes: string[] = [];
  return {
    data,
    writes,
    adapter: {
      getItem: async (key: string) => data[key] ?? null,
      setItem: async (key: string, value: unknown) => {
        data[key] = String(value);
        writes.push(String(value));
      },
    },
  };
}

function jsonStorage(seed: Record<string, string> = {}) {
  const memory = rawMemory(seed);
  const storage = {
    getItem: (key: string) => memory.data[key] ?? null,
    setItem: (key: string, value: string) => {
      memory.data[key] = value;
      memory.writes.push(value);
    },
  } as unknown as Storage;
  return { ...memory, storage, adapter: createJSONStorage(() => storage) };
}

describe("reliability: persistence corruption and failures", () => {
  test("corrupt JSON reports a load error and leaves a usable store", async () => {
    const memory = rawMemory({ s: "{definitely not json" });
    const errors: string[] = [];

    const store = createStore<{ n: number; inc: () => void }>(
      persist(
        (set) => ({ n: 0, inc: () => set((s) => ({ n: s.n + 1 })) }),
        {
          name: "s",
          storage: memory.adapter,
          onError: (_error, operation) => errors.push(operation),
        }
      )
    );

    await tick();
    expect(errors).toEqual(["load"]);
    expect(store.n.value).toBe(0);

    store.inc();
    await tick();
    expect(store.n.value).toBe(1);
    // The corrupt payload is replaced by valid JSON on the next save.
    expect(() => JSON.parse(memory.data.s)).not.toThrow();
    expect(JSON.parse(memory.data.s).state.n).toBe(1);
  });

  test("a 1 MB persisted payload round-trips", async () => {
    const blob = "x".repeat(1_000_000);
    const memory = rawMemory();
    type S = { blob: string };

    const first = createStore<S>(
      persist(() => ({ blob: "" }), { name: "big", storage: memory.adapter })
    );
    await tick();
    first.setState({ blob });
    await tick();

    const second = createStore<S>(
      persist(() => ({ blob: "" }), { name: "big", storage: memory.adapter })
    );
    await tick();

    expect(second.blob.value).toHaveLength(1_000_000);
    expect(second.blob.value).toBe(blob);
  });

  test("stale versions are not applied and do not crash", async () => {
    const memory = rawMemory({
      stale: JSON.stringify({ version: 2, state: { n: 7 } }),
    });
    // The adapter returns the persisted JSON string, which persist parses once.
    const warning = console.warn;
    let warned = 0;
    console.warn = () => {
      warned++;
    };

    try {
      const store = createStore<{ n: number }>(
        persist(() => ({ n: 0 }), {
          name: "stale",
          storage: memory.adapter,
          version: 1,
        })
      );
      await tick();
      expect(store.n.value).toBe(0);
      expect(warned).toBe(1);
    } finally {
      console.warn = warning;
    }
  });

  test.failing("legacy unversioned payloads are migrated instead of discarded", async () => {
    const memory = rawMemory({ legacy: JSON.stringify({ n: 7 }) });
    const warning = console.warn;
    console.warn = () => {};
    try {
      const store = createStore<{ n: number }>(
        persist(() => ({ n: 0 }), {
          name: "legacy",
          storage: memory.adapter,
          version: 1,
        })
      );
      await tick();
      expect(store.n.value).toBe(7);
    } finally {
      console.warn = warning;
    }
  });

  test("synchronous quota errors are reported through onError, not thrown", async () => {
    const errors: string[] = [];
    const store = createStore<{ n: number; inc: () => void }>(
      persist(
        (set) => ({ n: 0, inc: () => set((s) => ({ n: s.n + 1 })) }),
        {
          name: "quota",
          storage: {
            getItem: async () => null,
            setItem: () => {
              throw new Error("QuotaExceededError");
            },
          },
          onError: (_error, operation) => errors.push(operation),
        }
      )
    );
    await tick();

    expect(() => store.inc()).not.toThrow();
    await tick();
    expect(store.n.value).toBe(1);
    expect(errors).toContain("save");
  });

  test("a synchronously throwing getItem is reported as a load error", async () => {
    const errors: string[] = [];
    const store = createStore<{ n: number }>(
      persist(() => ({ n: 0 }), {
        name: "sync-get",
        storage: {
          getItem: () => {
            throw new Error("storage exploded");
          },
          setItem: async () => {},
        },
        onError: (_error, operation) => errors.push(operation),
      })
    );

    await tick();
    expect(errors).toEqual(["load"]);
    expect(store.n.value).toBe(0);
  });

  test("asynchronous rejections from the adapter are reported", async () => {
    const errors: string[] = [];
    const store = createStore<{ n: number }>(
      persist(() => ({ n: 0 }), {
        name: "async-fail",
        storage: {
          getItem: async () => {
            throw new Error("read failed");
          },
          setItem: async () => {
            throw new Error("write failed");
          },
        },
        onError: (_error, operation) => errors.push(operation),
      })
    );

    await tick();
    store.setState({ n: 1 });
    await tick();

    expect(errors).toEqual(["load", "save"]);
  });

  test.failing("createJSONStorage keeps persisted payloads single-encoded", async () => {
    const memory = rawMemory();
    const storage = {
      getItem: (key: string) => memory.data[key] ?? null,
      setItem: (key: string, value: string) => {
        memory.data[key] = value;
      },
    } as unknown as Storage;

    const store = createStore<{ n: number }>(
      persist(() => ({ n: 0 }), {
        name: "double",
        storage: createJSONStorage(() => storage),
      })
    );
    await tick();
    store.setState({ n: 1 });
    await tick();

    const parsedOnce = JSON.parse(memory.data.double);
    expect(typeof parsedOnce).toBe("object");
    expect(parsedOnce.state.n).toBe(1);
  });

  test.failing("a rejected stored state is applied atomically", async () => {
    const memory = rawMemory({
      atomic: JSON.stringify({
        version: 1,
        state: { n: 5, inc: "not-a-function" },
      }),
    });
    const errors: string[] = [];
    const store = createStore<{ n: number; inc: () => void }>(
      persist(
        (set) => ({ n: 0, inc: () => set((s) => ({ n: s.n + 1 })) }),
        {
          name: "atomic",
          storage: memory.adapter,
          onError: (_error, operation) => errors.push(operation),
        }
      )
    );

    await tick();
    expect(errors).toEqual(["load"]);
    // `n` is applied before the method key throws, leaving partial state.
    expect(store.n.value).toBe(0);
  });
});

describe("reliability: writes racing hydration", () => {
  test("100 functional increments before hydration apply exactly once", async () => {
    const memory = jsonStorage();
    type S = { n: number; inc: () => void };
    const store = createStore<S>(
      persist<S>(
        (set) => ({ n: 0, inc: () => set((s) => ({ n: s.n + 1 })) }),
        { name: "race", storage: memory.adapter }
      )
    );

    for (let i = 0; i < 100; i++) store.inc();
    expect(store.n.value).toBe(100);

    await tick();
    expect(store.n.value).toBe(100);
    expect(JSON.parse(JSON.parse(memory.data.race)).state.n).toBe(100);
  });

  test("pre-hydration functional updates replay on top of stored state", async () => {
    const memory = jsonStorage({ race2: encodeJSONStorage({ n: 10 }) });
    type S = { n: number; inc: () => void };
    const store = createStore<S>(
      persist<S>(
        (set) => ({ n: 0, inc: () => set((s) => ({ n: s.n + 1 })) }),
        { name: "race2", storage: memory.adapter }
      )
    );

    store.inc();
    store.inc();
    store.inc();
    expect(store.n.value).toBe(3);

    await tick();
    expect(store.n.value).toBe(13);
    expect(JSON.parse(JSON.parse(memory.data.race2)).state.n).toBe(13);
  });

  test.failing(
    "pre-hydration object updates compound onto stored state",
    async () => {
      const memory = jsonStorage({ race3: encodeJSONStorage({ n: 10 }) });
      type S = { n: number; inc: () => void };
      const store = createStore<S>(
        persist<S>(
          (set, get) => ({
            n: 0,
            inc: () => set({ n: get().n + 1 }),
          }),
          { name: "race3", storage: memory.adapter }
        )
      );

      store.inc();
      store.inc();
      store.inc();

      await tick();
      // Replaying pre-hydration absolute values overwrites the stored base.
      expect(store.n.value).toBe(13);
    }
  );

  test("external setState before hydration is applied and persisted", async () => {
    const memory = jsonStorage();
    const store = createStore<{ n: number }>(
      persist(() => ({ n: 0 }), { name: "external", storage: memory.adapter })
    );

    store.setState({ n: 5 });
    await tick();

    expect(store.n.value).toBe(5);
    expect(JSON.parse(JSON.parse(memory.data.external)).state.n).toBe(5);
  });

  test("10k writes before hydration do not corrupt the final value", async () => {
    const memory = jsonStorage();
    type S = { n: number; inc: () => void };
    const store = createStore<S>(
      persist<S>(
        (set) => ({ n: 0, inc: () => set((s) => ({ n: s.n + 1 })) }),
        { name: "storm", storage: memory.adapter }
      )
    );

    const start = performance.now();
    for (let i = 0; i < 10_000; i++) store.inc();
    const writeMs = performance.now() - start;
    await tick();
    const totalMs = performance.now() - start;

    expect(store.n.value).toBe(10_000);
    expect(JSON.parse(JSON.parse(memory.data.storm)).state.n).toBe(10_000);
    console.log(
      `[perf][persist] 10k pre-hydration writes queue=${writeMs.toFixed(1)}ms total=${totalMs.toFixed(1)}ms`
    );
  });
});

describe("reliability: multiple stores sharing one key", () => {
  test("last writer wins and in-memory stores stay independent", async () => {
    const memory = jsonStorage();
    type S = { n: number };
    const a = createStore<S>(
      persist(() => ({ n: 0 }), { name: "shared", storage: memory.adapter })
    );
    const b = createStore<S>(
      persist(() => ({ n: 0 }), { name: "shared", storage: memory.adapter })
    );
    await tick();

    a.setState({ n: 1 });
    b.setState({ n: 2 });
    await tick();

    expect(a.n.value).toBe(1);
    expect(b.n.value).toBe(2);
    expect(JSON.parse(JSON.parse(memory.data.shared)).state.n).toBe(2);
  });

  test("both stores hydrate the same payload and later writes remain valid JSON", async () => {
    const memory = jsonStorage({ shared2: encodeJSONStorage({ n: 5 }) });
    type S = { n: number };
    const a = createStore<S>(
      persist(() => ({ n: 0 }), { name: "shared2", storage: memory.adapter })
    );
    const b = createStore<S>(
      persist(() => ({ n: 0 }), { name: "shared2", storage: memory.adapter })
    );
    await tick();

    expect(a.n.value).toBe(5);
    expect(b.n.value).toBe(5);

    a.setState({ n: 6 });
    b.setState({ n: 7 });
    await tick();

    expect(JSON.parse(JSON.parse(memory.data.shared2)).state.n).toBe(7);
    expect(() => JSON.parse(JSON.parse(memory.data.shared2))).not.toThrow();
  });

  test("simultaneous hydration and writes from two stores do not throw", async () => {
    const memory = jsonStorage({ shared3: encodeJSONStorage({ n: 10 }) });
    type S = { n: number; inc: () => void };
    const make = () =>
      createStore<S>(
        persist<S>(
          (set) => ({ n: 0, inc: () => set((s) => ({ n: s.n + 1 })) }),
          { name: "shared3", storage: memory.adapter }
        )
      );

    const a = make();
    const b = make();
    a.inc();
    b.inc();
    a.inc();

    await tick();
    expect(() => JSON.parse(JSON.parse(memory.data.shared3))).not.toThrow();
    expect(typeof a.n.value).toBe("number");
    expect(typeof b.n.value).toBe("number");
  });
});
