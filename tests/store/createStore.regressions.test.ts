import { describe, expect, test } from "bun:test";

import { createStore } from "../../src/store/createStore.js";
import { flushEffects } from "../../src/core/effect.js";

const settle = async () => {
  await flushEffects();
  await new Promise((resolve) => setTimeout(resolve, 0));
};

type Counter = { count: number; inc: () => void };

describe("createStore regressions", () => {
  test("an updater that spreads the previous state (including methods) is accepted", () => {
    const store = createStore<Counter>((set) => ({
      count: 0,
      inc: () => set((s) => ({ ...s, count: s.count + 1 })),
    }));

    expect(() => store.inc()).not.toThrow();
    expect(store.count.value).toBe(1);
  });

  test("replacing a method with a different function still throws", () => {
    const store = createStore<Counter>((set) => ({ count: 0, inc: () => {} }));
    expect(() => store.setState({ inc: () => {} })).toThrow(
      /Cannot update function property/
    );
  });

  test("a no-op setState does not notify subscribers", async () => {
    const store = createStore<{ count: number }>(() => ({ count: 0 }));
    let calls = 0;
    store.subscribe(() => calls++);

    store.setState({ count: 0 });
    await settle();

    expect(calls).toBe(0);
  });

  test("a real change notifies subscribers exactly once", async () => {
    const store = createStore<{ count: number }>(() => ({ count: 0 }));
    let calls = 0;
    store.subscribe(() => calls++);

    store.setState({ count: 1 });
    await settle();

    expect(calls).toBe(1);
  });

  test("calling get() during initialization throws a descriptive error", () => {
    expect(() =>
      createStore<{ a: number; b: number }>((_set, get) => ({
        a: 1,
        b: get().a,
      }))
    ).toThrow(/cannot be called while the store is being initialized/);
  });
});
