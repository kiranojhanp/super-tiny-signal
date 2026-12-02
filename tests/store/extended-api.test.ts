import { describe, expect, test } from "bun:test";

import { createStore } from "../../src/store/createStore.js";
import { flushEffects } from "../../src/core/effect.js";

const settle = async () => {
  await flushEffects();
  await new Promise((resolve) => setTimeout(resolve, 0));
};

describe("store extended API", () => {
  test("getInitialState returns the original state after updates", () => {
    const store = createStore(() => ({
      count: 0,
      label: "initial",
      inc: () => {},
    }));

    store.setState({ count: 5, label: "changed" });

    expect(store.getState().count).toBe(5);
    expect(store.getInitialState().count).toBe(0);
    expect(store.getInitialState().label).toBe("initial");
    expect(typeof store.getInitialState().inc).toBe("function");
  });

  test("subscribe receives current and previous state", async () => {
    const store = createStore(() => ({ count: 0, label: "x" }));
    const events: Array<[number, number]> = [];

    store.subscribe((state, previous) => {
      events.push([state.count, previous.count]);
    });

    store.setState({ count: 1 });
    await settle();
    store.setState({ count: 2 });
    await settle();

    expect(events).toEqual([
      [1, 0],
      [2, 1],
    ]);
  });

  test("selector subscribe only fires when the selected slice changes", async () => {
    const store = createStore(() => ({ a: 1, b: 10 }));
    const events: Array<[number, number]> = [];

    const unsubscribe = store.subscribe(
      (state) => state.a,
      (next, previous) => events.push([next, previous])
    );

    store.setState({ b: 20 });
    await settle();
    expect(events).toEqual([]);

    store.setState({ a: 2 });
    await settle();
    expect(events).toEqual([[2, 1]]);

    unsubscribe();
    store.setState({ a: 3 });
    await settle();
    expect(events).toEqual([[2, 1]]);
  });

  test("selector subscribe supports custom equality and fireImmediately", async () => {
    const store = createStore(() => ({ a: 1, b: 2 }));
    const events: Array<[number, number]> = [];

    store.subscribe(
      (state) => state.a,
      (next, previous) => events.push([next, previous]),
      {
        equalityFn: (a, b) => a === b,
        fireImmediately: true,
      }
    );

    expect(events).toEqual([[1, 1]]);

    store.setState({ a: 1 });
    await settle();
    expect(events).toEqual([[1, 1]]);

    store.setState({ a: 2 });
    await settle();
    expect(events).toEqual([
      [1, 1],
      [2, 1],
    ]);
  });
});

describe("store subscriptions: edge cases", () => {
  test("same values do not notify", async () => {
    const store = createStore(() => ({ a: 1, b: 2 }));
    let calls = 0;
    store.subscribe(() => calls++);

    store.setState({ a: 1, b: 2 });
    await settle();
    expect(calls).toBe(0);
  });

  test("multiple subscribers each receive current and previous state", async () => {
    const store = createStore(() => ({ value: 0 }));
    const events: string[] = [];

    store.subscribe((state, previous) => {
      events.push(`a:${previous.value}->${state.value}`);
    });
    const unsub = store.subscribe((state, previous) => {
      events.push(`b:${previous.value}->${state.value}`);
    });

    store.setState({ value: 1 });
    await settle();
    unsub();
    store.setState({ value: 2 });
    await settle();

    expect(events).toEqual(["a:0->1", "b:0->1", "a:1->2"]);
  });

  test("selector equality can suppress every notification", async () => {
    const store = createStore(() => ({ value: 1 }));
    let calls = 0;

    store.subscribe(
      (state) => state.value,
      () => calls++,
      { equalityFn: () => true }
    );

    store.setState({ value: 2 });
    store.setState({ value: 3 });
    await settle();
    expect(calls).toBe(0);
  });
});
