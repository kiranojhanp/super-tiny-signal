import { describe, expect, test } from "bun:test";

import { createStore } from "../../src/store/createStore.js";
import { persist } from "../../src/persist/persist.js";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

type S = { n: number; label: string; inc: () => void };

function memory(seed: Record<string, string> = {}) {
  const data: Record<string, string> = { ...seed };
  const writes: string[] = [];
  const adapter = {
    getItem: async (key: string) => data[key] ?? null,
    setItem: async (key: string, value: unknown) => {
      data[key] = String(value);
      writes.push(String(value));
    },
    removeItem: async (key: string) => {
      delete data[key];
    },
  };
  return { data, writes, adapter };
}

const encode = (state: unknown, version?: number) =>
  JSON.stringify(version === undefined ? state : { version, state });

describe("persist: zustand-inspired lifecycle edge cases", () => {
  test("unversioned legacy state loads without a migrate function", async () => {
    const { adapter } = memory({ s: encode({ n: 7, label: "legacy" }) });
    const store = createStore<S>(
      persist(() => ({ n: 0, label: "new", inc: () => {} }), {
        name: "s",
        storage: adapter,
        version: 1,
      })
    );
    await tick();
    expect(store.n.value).toBe(7);
    expect(store.label.value).toBe("legacy");
  });

  test("async migrate runs before hydration and is written back", async () => {
    const { data, adapter } = memory({
      s: encode({ n: 1, label: "old" }, 1),
    });
    let order = "";
    const store = createStore<S>(
      persist(() => ({ n: 0, label: "new", inc: () => {} }), {
        name: "s",
        storage: adapter,
        version: 2,
        migrate: async (state) => {
          order = "migrate";
          await tick();
          return { ...(state as S), label: "migrated" };
        },
      })
    );
    await tick();
    await tick();

    expect(order).toBe("migrate");
    expect(store.n.value).toBe(1);
    expect(store.label.value).toBe("migrated");
    expect(JSON.parse(data.s).version).toBe(2);
  });

  test("a rejected migration reports a load error and keeps defaults", async () => {
    const { adapter } = memory({ s: encode({ n: 1 }, 1) });
    const errors: string[] = [];
    const store = createStore<S>(
      persist(() => ({ n: 0, label: "new", inc: () => {} }), {
        name: "s",
        storage: adapter,
        version: 2,
        migrate: async () => {
          throw new Error("migration failed");
        },
        onError: (_error, operation) => errors.push(operation),
      })
    );
    await tick();
    expect(errors).toEqual(["load"]);
    expect(store.n.value).toBe(0);
    expect(store.persist?.hasHydrated()).toBe(true);
  });

  test("onRehydrateStorage receives an error when loading fails", async () => {
    const errors: unknown[] = [];
    const adapter = {
      getItem: async () => {
        throw new Error("read failed");
      },
      setItem: async () => {},
    };
    const store = createStore<S>(
      persist(() => ({ n: 0, label: "new", inc: () => {} }), {
        name: "s",
        storage: adapter,
        onRehydrateStorage: () => (state, error) => {
          errors.push(state, error);
        },
        onError: () => {},
      })
    );
    await tick();
    expect(store.n.value).toBe(0);
    expect(errors[0]).toBeUndefined();
    expect((errors[1] as Error).message).toBe("read failed");
  });

  test("onRehydrateStorage sees merged state", async () => {
    const { adapter } = memory({ s: encode({ n: 5, label: "stored" }) });
    let seen: S | undefined;
    const store = createStore<S>(
      persist(() => ({ n: 0, label: "current", inc: () => {} }), {
        name: "s",
        storage: adapter,
        merge: (persisted, current) => ({
          ...current,
          n: (persisted as S).n,
        }),
        onRehydrateStorage: () => (state) => {
          seen = state;
        },
      })
    );
    await tick();
    expect(seen?.n).toBe(5);
    expect(seen?.label).toBe("current");
  });

  test("updates made inside onRehydrateStorage are persisted", async () => {
    const { data, adapter } = memory({ s: encode({ n: 1, label: "stored" }) });
    const store = createStore<S>(
      persist(() => ({ n: 0, label: "current", inc: () => {} }), {
        name: "s",
        storage: adapter,
        onRehydrateStorage: () => () => {
          store.setState({ n: 9 });
        },
      })
    );
    await tick();
    expect(store.n.value).toBe(9);
    expect(JSON.parse(data.s).state.n).toBe(9);
  });

  test("concurrent rehydrate calls only apply the latest result", async () => {
    const resolvers: Array<(value: string) => void> = [];
    const adapter = {
      getItem: () =>
        new Promise<string>((resolve) => {
          resolvers.push(resolve);
        }),
      setItem: async () => {},
    };
    const store = createStore<S>(
      persist(() => ({ n: 0, label: "x", inc: () => {} }), {
        name: "s",
        storage: adapter,
      })
    );

    await tick();
    const first = store.persist!.rehydrate();
    const second = store.persist!.rehydrate();
    expect(resolvers).toHaveLength(3); // automatic + two manual calls

    resolvers[2]!(encode({ n: 2, label: "latest" }));
    await second;
    resolvers[1]!(encode({ n: 1, label: "stale" }));
    await first;
    await tick();

    expect(store.n.value).toBe(2);
    expect(store.label.value).toBe("latest");
  });

  test("clearStorage during hydration prevents a stale apply", async () => {
    let resolveLoad: ((value: string) => void) | undefined;
    const data: Record<string, string> = {};
    const adapter = {
      getItem: () =>
        new Promise<string>((resolve) => {
          resolveLoad = resolve;
        }),
      setItem: async (key: string, value: unknown) => {
        data[key] = String(value);
      },
      removeItem: async (key: string) => {
        delete data[key];
      },
    };
    const store = createStore<S>(
      persist(() => ({ n: 0, label: "x", inc: () => {} }), {
        name: "s",
        storage: adapter,
      })
    );

    await tick();
    await store.persist!.clearStorage();
    resolveLoad?.(encode({ n: 8, label: "stale" }));
    await tick();

    expect(store.n.value).toBe(0);
    expect(data.s).toBeUndefined();
  });

  test("loading stored state does not write it back", async () => {
    const { writes, adapter } = memory({ s: encode({ n: 4, label: "stored" }) });
    const store = createStore<S>(
      persist(() => ({ n: 0, label: "x", inc: () => {} }), {
        name: "s",
        storage: adapter,
      })
    );
    await tick();
    expect(store.n.value).toBe(4);
    expect(writes).toEqual([]);
  });

  test("hasHydrated reflects a delayed adapter", async () => {
    let resolveLoad: ((value: string) => void) | undefined;
    const adapter = {
      getItem: () =>
        new Promise<string>((resolve) => {
          resolveLoad = resolve;
        }),
      setItem: async () => {},
    };
    const store = createStore<S>(
      persist(() => ({ n: 0, label: "x", inc: () => {} }), {
        name: "s",
        storage: adapter,
      })
    );

    await tick();
    expect(store.persist?.hasHydrated()).toBe(false);
    resolveLoad?.(encode({ n: 6, label: "loaded" }));
    await tick();
    expect(store.persist?.hasHydrated()).toBe(true);
    expect(store.n.value).toBe(6);
  });
});
