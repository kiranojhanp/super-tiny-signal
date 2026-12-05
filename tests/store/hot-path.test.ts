import { describe, expect, test } from "bun:test";

import { createStore } from "../../src/store/createStore.js";
import { signal } from "../../src/core/signal.js";
import { batch, flushEffects } from "../../src/core/effect.js";

const settle = async () => {
  await flushEffects();
  await new Promise((resolve) => setTimeout(resolve, 0));
};

describe("store hot path: snapshot cache", () => {
  test("getState returns the same object until a write invalidates it", () => {
    const store = createStore(() => ({ a: 1, b: 2 }));

    const first = store.getState();
    expect(store.getState()).toBe(first);
    expect(store.getState()).toBe(first);

    store.setState({ a: 2 });
    const second = store.getState();
    expect(second).not.toBe(first);
    expect(second).toEqual({ a: 2, b: 2 });
    expect(store.getState()).toBe(second);
  });

  test("direct field writes invalidate the snapshot", () => {
    const store = createStore(() => ({ count: 0 }));
    const first = store.getState();

    store.count.value = 5;
    const next = store.getState();

    expect(next).not.toBe(first);
    expect(next.count).toBe(5);
  });

  test("direct field writes invalidate immediately inside a batch", () => {
    const store = createStore(() => ({ count: 0 }));
    const first = store.getState();

    batch(() => {
      store.count.value = 1;
      expect(store.getState().count).toBe(1);
      expect(store.getState()).not.toBe(first);
    });
  });

  test("getInitialState keeps returning the initial snapshot", () => {
    const store = createStore(() => ({ count: 0, label: "initial" }));
    const initial = store.getInitialState();

    store.setState({ count: 1 });
    store.count.value = 2;

    expect(store.getInitialState()).toBe(initial);
    expect(initial.count).toBe(0);
    expect(store.getState().count).toBe(2);
  });

  test("store creation does not allocate a graph watcher per key", () => {
    const store = createStore(() => ({ a: 1, b: 2, c: 3 }));

    for (const key of ["a", "b", "c"] as const) {
      const node = (store[key] as unknown as { _node: { firstSub: unknown } })
        ._node;
      expect(node.firstSub).toBeNull();
    }
  });
});

describe("store hot path: notification semantics", () => {
  test("multiple writes coalesce into one subscriber notification", async () => {
    const store = createStore(() => ({ a: 0, b: 0 }));
    const events: Array<{ a: number; b: number }> = [];

    store.subscribe((state) => events.push(state));

    store.setState({ a: 1 });
    store.setState({ a: 2 });
    store.setState({ b: 3 });
    await settle();

    expect(events).toEqual([{ a: 2, b: 3 }]);
  });

  test("batched direct writes produce one subscriber notification", async () => {
    const store = createStore(() => ({ count: 0 }));
    let calls = 0;

    store.subscribe(() => calls++);

    batch(() => {
      store.count.value = 1;
      store.count.value = 2;
    });
    await settle();

    expect(calls).toBe(1);
    expect(store.getState().count).toBe(2);
  });

  test("unsubscribing during notification skips the removed listener", async () => {
    const store = createStore(() => ({ count: 0 }));
    const calls: string[] = [];
    let removeSecond = () => {};

    store.subscribe(() => {
      calls.push("first");
      removeSecond();
    });
    removeSecond = store.subscribe(() => {
      calls.push("second");
    });

    store.setState({ count: 1 });
    await settle();

    expect(calls).toEqual(["first"]);
  });

  test("subscriber errors are isolated through onSubscriberError", async () => {
    const errors: unknown[] = [];
    const store = createStore(() => ({ count: 0 }), {
      onSubscriberError: (error) => errors.push(error),
    });
    const calls: string[] = [];

    store.subscribe(() => {
      throw new Error("boom");
    });
    store.subscribe(() => calls.push("survivor"));

    store.setState({ count: 1 });
    await settle();

    expect(calls).toEqual(["survivor"]);
    expect(errors).toHaveLength(1);
  });
});

describe("signal subscribe: listener fast path", () => {
  test("notifies synchronously outside a batch", () => {
    const count = signal(0);
    const seen: number[] = [];
    const stop = count.subscribe((value) => seen.push(value));

    count.value = 1;
    expect(seen).toEqual([0, 1]);

    stop();
    count.value = 2;
    expect(seen).toEqual([0, 1]);
  });

  test("notifies once per batch with the final value", () => {
    const count = signal(0);
    const seen: number[] = [];
    const stop = count.subscribe((value) => seen.push(value));

    batch(() => {
      count.value = 1;
      count.value = 2;
      count.value = 3;
    });

    expect(seen).toEqual([0, 3]);
    stop();
  });

  test("unsubscribing during notification skips the removed listener", () => {
    const count = signal(0);
    const seen: string[] = [];
    let removeSecond = () => {};

    count.subscribe((value) => {
      seen.push(`first:${value}`);
      removeSecond();
    });
    removeSecond = count.subscribe((value) => {
      seen.push(`second:${value}`);
    });

    count.value = 1;

    expect(seen).toEqual(["first:0", "second:0", "first:1"]);
  });

  test("listener reads stay untracked", () => {
    const source = signal(0);
    const other = signal(0);
    const seen: number[] = [];
    const stop = source.subscribe((value) => {
      seen.push(value);
      other.value;
    });

    other.value = 1;
    expect(seen).toEqual([0]);
    stop();
  });
});
