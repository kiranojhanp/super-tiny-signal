import { describe, expect, test } from "bun:test";

import { createStore } from "../../src/store/createStore.js";
import { persist } from "../../src/persist/persist.js";
import { createJSONStorage } from "../../src/persist/jsonStorage.js";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const encode = (state: unknown, version = 1) =>
  JSON.stringify({ version, state });

function memory(seed: Record<string, string> = {}) {
  const data: Record<string, string> = { ...seed };
  const adapter = {
    getItem: async (key: string) => data[key] ?? null,
    setItem: async (key: string, value: unknown) => {
      data[key] = String(value);
    },
    removeItem: async (key: string) => {
      delete data[key];
    },
  };
  return { data, adapter };
}

type S = { n: number; label: string; inc: () => void };

describe("persist: migration and merging", () => {
  test("migrates an older stored version and saves the migrated form", async () => {
    const { data, adapter } = memory({
      s: encode({ n: 2, label: "old" }, 1),
    });
    let migratedFrom = -1;

    const store = createStore<S>(
      persist(
        (set) => ({
          n: 0,
          label: "new",
          inc: () => set((state) => ({ n: state.n + 1 })),
        }),
        {
          name: "s",
          storage: adapter,
          version: 2,
          migrate: (state, version) => {
            migratedFrom = version;
            return { ...(state as S), label: "migrated" };
          },
        }
      )
    );

    await tick();
    expect(migratedFrom).toBe(1);
    expect(store.n.value).toBe(2);
    expect(store.label.value).toBe("migrated");
    expect(JSON.parse(data.s).version).toBe(2);
  });

  test("custom merge receives persisted and current state", async () => {
    const { adapter } = memory({
      s: encode({ n: 10, label: "stored" }),
    });
    let merged = false;

    const store = createStore<S>(
      persist(
        () => ({ n: 0, label: "current", inc: () => {} }),
        {
          name: "s",
          storage: adapter,
          merge: (persisted, current) => {
            merged = true;
            return { ...current, n: (persisted as S).n };
          },
        }
      )
    );

    await tick();
    expect(merged).toBe(true);
    expect(store.n.value).toBe(10);
    expect(store.label.value).toBe("current");
  });

  test("partialize only persists selected fields", async () => {
    const { data, adapter } = memory();
    const store = createStore<S>(
      persist(() => ({ n: 0, label: "x", inc: () => {} }), {
        name: "s",
        storage: adapter,
        partialize: (state) => ({ n: state.n }),
      })
    );
    await tick();
    store.setState({ n: 5, label: "changed" });
    await tick();

    const saved = JSON.parse(data.s);
    expect(saved.state).toEqual({ n: 5 });
  });
});

describe("persist: lifecycle API", () => {
  test("skipHydration defers loading until rehydrate()", async () => {
    const { adapter } = memory({ s: encode({ n: 9, label: "stored" }) });
    const store = createStore<S>(
      persist(() => ({ n: 0, label: "current", inc: () => {} }), {
        name: "s",
        storage: adapter,
        skipHydration: true,
      })
    );

    await tick();
    expect(store.n.value).toBe(0);
    expect(store.persist?.hasHydrated()).toBe(false);

    await store.persist!.rehydrate();
    expect(store.n.value).toBe(9);
    expect(store.persist?.hasHydrated()).toBe(true);
  });

  test("hydration listeners and onRehydrateStorage run", async () => {
    const { adapter } = memory({ s: encode({ n: 3, label: "stored" }) });
    const events: string[] = [];
    const store = createStore<S>(
      persist(() => ({ n: 0, label: "current", inc: () => {} }), {
        name: "s",
        storage: adapter,
        onHydrate: () => events.push("hydrate"),
        onFinishHydration: () => events.push("finish"),
        onRehydrateStorage: () => () => events.push("post"),
      })
    );

    store.persist?.onHydrate(() => events.push("listener-hydrate"));
    store.persist?.onFinishHydration(() => events.push("listener-finish"));
    await tick();

    expect(events).toContain("hydrate");
    expect(events).toContain("listener-hydrate");
    expect(events).toContain("listener-finish");
    expect(events).toContain("finish");
    expect(events).toContain("post");
  });

  test("clearStorage removes the persisted key", async () => {
    const { data, adapter } = memory({ s: encode({ n: 1, label: "x" }) });
    const store = createStore<S>(
      persist(() => ({ n: 0, label: "x", inc: () => {} }), {
        name: "s",
        storage: adapter,
      })
    );
    await tick();
    await store.persist?.clearStorage();
    expect(data.s).toBeUndefined();
  });

  test("getInitialState stays at the configured initial state", async () => {
    const store = createStore(() => ({ n: 1, inc: () => {} }));
    store.setState({ n: 2 });
    expect(store.getState().n).toBe(2);
    expect(store.getInitialState().n).toBe(1);
    expect(typeof store.getInitialState().inc).toBe("function");
  });
});

describe("persist: storage encoding", () => {
  test("createJSONStorage stores one JSON layer", async () => {
    const raw: Record<string, string> = {};
    const storage = {
      getItem: (key: string) => raw[key] ?? null,
      setItem: (key: string, value: string) => {
        raw[key] = value;
      },
      removeItem: (key: string) => {
        delete raw[key];
      },
    } as unknown as Storage;

    const store = createStore<{ n: number }>(
      persist(() => ({ n: 0 }), {
        name: "s",
        storage: createJSONStorage(() => storage),
      })
    );
    await tick();
    store.setState({ n: 4 });
    await tick();

    expect(typeof JSON.parse(raw.s)).toBe("object");
    expect(JSON.parse(raw.s).state.n).toBe(4);
  });

  test("reads legacy double-encoded data", async () => {
    const raw = { s: JSON.stringify(JSON.stringify({ version: 1, state: { n: 6 } })) };
    const storage = {
      getItem: (key: string) => raw[key as keyof typeof raw] ?? null,
      setItem: () => {},
    } as unknown as Storage;

    const store = createStore<{ n: number }>(
      persist(() => ({ n: 0 }), {
        name: "s",
        storage: createJSONStorage(() => storage),
      })
    );
    await tick();
    expect(store.n.value).toBe(6);
  });
});
