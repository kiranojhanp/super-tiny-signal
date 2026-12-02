import { describe, expect, test } from "bun:test";

import { signal } from "../../src/core/signal.js";
import { computed } from "../../src/core/computed.js";
import { batch, effect, flushEffects } from "../../src/core/effect.js";
import { deepEqual } from "../../src/utils/equality.js";
import { createStore } from "../../src/store/createStore.js";
import { persist } from "../../src/persist/persist.js";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("security: denial of service resistance", () => {
  test("deepEqual terminates on cyclic objects", () => {
    const a: Record<string, unknown> = {};
    const b: Record<string, unknown> = {};
    a.self = a;
    b.self = b;

    expect(deepEqual(a, b)).toBe(true);
  });

  test("deepEqual distinguishes a cycle from a non-cyclic value", () => {
    const a: Record<string, unknown> = {};
    a.self = a;
    const b: Record<string, unknown> = { self: {} };

    expect(deepEqual(a, b)).toBe(false);
  });

  test("a cyclic store value with deepEquality enabled does not overflow", () => {
    const first: Record<string, unknown> = {};
    first.self = first;
    const store = createStore(
      () => ({ value: first }),
      { deepEquality: true }
    );
    const second: Record<string, unknown> = {};
    second.self = second;

    expect(() => store.setState({ value: second })).not.toThrow();
    expect(store.getState().value).toBe(first);
  });

  test("5,000 effects on one signal each run exactly once", async () => {
    const N = 5_000;
    const [source, setSource] = signal(0);
    let runs = 0;

    const startCreate = performance.now();
    for (let i = 0; i < N; i++) {
      effect(() => {
        source();
        runs++;
      });
    }
    const createMs = performance.now() - startCreate;

    runs = 0;
    const startUpdate = performance.now();
    setSource(1);
    await flushEffects();
    const updateMs = performance.now() - startUpdate;

    expect(runs).toBe(N);
    console.log(
      `[perf][dos] ${N} effects create=${createMs.toFixed(1)}ms update=${updateMs.toFixed(1)}ms`
    );
  });

  test("10,000 batched updates collapse to one effect run", () => {
    const [source, setSource] = signal(0);
    let runs = 0;
    effect(() => {
      source();
      runs++;
    });
    runs = 0;

    const start = performance.now();
    batch(() => {
      for (let i = 0; i < 10_000; i++) setSource(i + 1);
    });
    const totalMs = performance.now() - start;

    expect(runs).toBe(1);
    expect(source()).toBe(10_000);
    console.log(`[perf][dos] 10k batched updates total=${totalMs.toFixed(1)}ms`);
  });

  test("an unbounded pre-hydration write queue stays correct", async () => {
    const data: Record<string, string> = {};
    type S = { n: number; inc: () => void };
    const store = createStore<S>(
      persist<S>(
        (set) => ({ n: 0, inc: () => set((s) => ({ n: s.n + 1 })) }),
        {
          name: "queue",
          storage: {
            getItem: async (key) => data[key] ?? null,
            setItem: async (key, value) => {
              data[key] = String(value);
            },
          },
        }
      )
    );

    const N = 20_000;
    const start = performance.now();
    for (let i = 0; i < N; i++) store.inc();
    await tick();
    const elapsed = performance.now() - start;

    expect(store.n.value).toBe(N);
    expect(JSON.parse(data.queue).state.n).toBe(N);
    console.log(`[perf][dos] ${N} queued writes total=${elapsed.toFixed(1)}ms`);
  });

  test.failing("a 10,000-deep computed chain is readable", () => {
    const depth = 10_000;
    const [source] = signal(0);
    let node = computed(() => source());
    for (let i = 0; i < depth - 1; i++) {
      const previous = node;
      node = computed(() => previous() + 1);
    }

    // Current implementation recursively recomputes and overflows the stack.
    expect(() => node()).not.toThrow();
  });
});
