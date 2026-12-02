import { describe, expect, test } from "bun:test";

import { createStore } from "../../src/store/createStore.js";
import { persist } from "../../src/persist/persist.js";
import { createJSONStorage } from "../../src/persist/jsonStorage.js";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Minimal in-memory stand-in for localStorage. */
function fakeStorage(seed: Record<string, string> = {}) {
  const data: Record<string, string> = { ...seed };
  const storage = {
    getItem: (key: string) => data[key] ?? null,
    setItem: (key: string, value: string) => {
      data[key] = value;
    },
  } as unknown as Storage;
  return { data, storage };
}

/** createJSONStorage JSON-encodes what persist already stringified, so seeds are double-encoded. */
const encode = (state: unknown, version = 1) =>
  JSON.stringify(JSON.stringify({ version, state }));
const decode = (raw: string) => JSON.parse(JSON.parse(raw));

type S = { n: number; inc: () => void };

describe("createJSONStorage error handling", () => {
  test("corrupt stored JSON rejects instead of throwing synchronously", async () => {
    const { storage } = fakeStorage({ k: "{not json" });
    const adapter = createJSONStorage(() => storage);
    let thrown: unknown;
    let promise: Promise<unknown> | undefined;
    try {
      promise = adapter.getItem("k");
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeUndefined();
    await expect(promise).rejects.toBeInstanceOf(SyntaxError);
  });

  test("failing setItem rejects instead of throwing synchronously", async () => {
    const adapter = createJSONStorage(() => ({
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    }) as unknown as Storage);
    let thrown: unknown;
    let promise: Promise<void> | undefined;
    try {
      promise = adapter.setItem("k", "v");
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeUndefined();
    await expect(promise).rejects.toThrow("QuotaExceededError");
  });
});

describe("persist", () => {
  test("corrupt stored JSON does not crash store creation and reports a load error", async () => {
    const { storage } = fakeStorage({ s: "{not json" });
    const errors: string[] = [];

    const store = createStore<S>(
      persist<S>(
        (set) => ({ n: 0, inc: () => set((s) => ({ n: s.n + 1 })) }),
        {
          name: "s",
          storage: createJSONStorage(() => storage),
          onError: (_e, op) => errors.push(op),
        }
      )
    );
    await tick();

    expect(errors).toEqual(["load"]);
    store.inc();
    expect(store.n.value).toBe(1);
  });

  test("a storage failure on save is reported via onError, not thrown from the action", async () => {
    const errors: string[] = [];
    const failing = {
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    } as unknown as Storage;

    const store = createStore<S>(
      persist<S>(
        (set) => ({ n: 0, inc: () => set((s) => ({ n: s.n + 1 })) }),
        {
          name: "s",
          storage: createJSONStorage(() => failing),
          onError: (_e, op) => errors.push(op),
        }
      )
    );
    await tick();

    expect(() => store.inc()).not.toThrow();
    await tick();
    expect(store.n.value).toBe(1);
    expect(errors).toEqual(["save"]);
  });

  test("updates made before hydration are visible immediately (no stale reads)", () => {
    const { storage } = fakeStorage();
    const store = createStore<{ n: number; inc: () => void }>(
      persist<{ n: number; inc: () => void }>(
        (set, get) => ({ n: 0, inc: () => set({ n: get().n + 1 }) }),
        { name: "s", storage: createJSONStorage(() => storage) }
      )
    );

    store.inc();
    store.inc();
    store.inc();

    expect(store.n.value).toBe(3);
  });

  test("functional updates before hydration are applied once when nothing is stored", async () => {
    const { data, storage } = fakeStorage();
    const store = createStore<S>(
      persist<S>(
        (set) => ({ n: 0, inc: () => set((s) => ({ n: s.n + 1 })) }),
        { name: "s", storage: createJSONStorage(() => storage) }
      )
    );

    store.inc();
    store.inc();
    store.inc();
    await tick();

    expect(store.n.value).toBe(3); // not 6: no double application
    expect(decode(data.s).state.n).toBe(3);
  });

  test("functional updates before hydration are replayed on top of stored state", async () => {
    const { data, storage } = fakeStorage({ s: encode({ n: 10 }) });
    const store = createStore<S>(
      persist<S>(
        (set) => ({ n: 0, inc: () => set((s) => ({ n: s.n + 1 })) }),
        { name: "s", storage: createJSONStorage(() => storage) }
      )
    );

    store.inc();
    store.inc();
    store.inc();
    expect(store.n.value).toBe(3);

    await tick();

    expect(store.n.value).toBe(13);
    expect(decode(data.s).state.n).toBe(13);
  });

  test("stored state is loaded and onHydrated is called", async () => {
    const { storage } = fakeStorage({ s: encode({ n: 7 }) });
    let hydratedWith: unknown;
    const store = createStore<S>(
      persist<S>(
        (set) => ({ n: 0, inc: () => set((s) => ({ n: s.n + 1 })) }),
        {
          name: "s",
          storage: createJSONStorage(() => storage),
          onHydrated: (state) => {
            hydratedWith = (state as S).n;
          },
        }
      )
    );
    await tick();

    expect(store.n.value).toBe(7);
    expect(hydratedWith).toBe(7);
  });

  test("store.setState (from outside the actions) is persisted too", async () => {
    const { data, storage } = fakeStorage();
    const store = createStore<S>(
      persist<S>(
        (set) => ({ n: 0, inc: () => set((s) => ({ n: s.n + 1 })) }),
        { name: "s", storage: createJSONStorage(() => storage) }
      )
    );
    await tick();

    store.setState({ n: 5 });
    await tick();

    expect(store.n.value).toBe(5);
    expect(decode(data.s).state.n).toBe(5);
  });
});
