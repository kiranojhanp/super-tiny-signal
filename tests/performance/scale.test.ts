import { describe, expect, test } from "bun:test";

import { signal } from "../../src/core/signal.js";
import { computed } from "../../src/core/computed.js";
import { batch, effect, flushEffects } from "../../src/core/effect.js";
import { createStore } from "../../src/store/createStore.js";

const BUDGET_MS = 5_000;

describe("performance: scale", () => {
  test(
    "10,000 signals read by one effect",
    async () => {
      const N = 10_000;
      const pairs = Array.from({ length: N }, (_, i) => signal(i));
      let sum = 0;
      let runs = 0;

      const startCreate = performance.now();
      effect(() => {
        let next = 0;
        for (const pair of pairs) next += pair.value;
        sum = next;
        runs++;
      });
      const createMs = performance.now() - startCreate;

      const expected = sum;
      runs = 0;
      const startUpdate = performance.now();
      pairs[Math.floor(N / 2)].value += 1;
      await flushEffects();
      const updateMs = performance.now() - startUpdate;

      expect(runs).toBe(1);
      expect(sum).toBe(expected + 1);
      expect(updateMs).toBeLessThan(BUDGET_MS);
      console.log(
        `[perf] 10k signals x 1 effect create=${createMs.toFixed(1)}ms update=${updateMs.toFixed(1)}ms`
      );
    },
    60_000
  );

  test(
    "10,000 effects on one signal",
    async () => {
      const N = 10_000;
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
      expect(updateMs).toBeLessThan(BUDGET_MS);
      console.log(
        `[perf] 10k effects create=${createMs.toFixed(1)}ms update=${updateMs.toFixed(1)}ms`
      );
    },
    60_000
  );

  test(
    "1,000-deep computed chain update",
    async () => {
      const depth = 1_000;
      const [source, setSource] = signal(0);
      let node = computed(() => source());
      for (let i = 0; i < depth - 1; i++) {
        const previous = node;
        node = computed(() => previous.value + 1);
      }

      let runs = 0;
      let value = 0;
      effect(() => {
        value = node.value;
        runs++;
      });

      runs = 0;
      const start = performance.now();
      setSource(1);
      await flushEffects();
      const elapsed = performance.now() - start;

      expect(runs).toBe(1);
      expect(value).toBe(depth);
      expect(elapsed).toBeLessThan(BUDGET_MS);
      console.log(`[perf] ${depth}-deep computed update=${elapsed.toFixed(1)}ms`);
    },
    60_000
  );

  test(
    "wide fan-out: one signal to 1,000 computeds and 1,000 effects",
    async () => {
      const N = 1_000;
      const [source, setSource] = signal(1);
      let runs = 0;

      const startCreate = performance.now();
      for (let i = 0; i < N; i++) {
        const derived = computed(() => source() * (i + 1));
        effect(() => {
          derived.value;
          runs++;
        });
      }
      const createMs = performance.now() - startCreate;

      runs = 0;
      const startUpdate = performance.now();
      setSource(2);
      await flushEffects();
      const updateMs = performance.now() - startUpdate;

      expect(runs).toBe(N);
      expect(updateMs).toBeLessThan(BUDGET_MS);
      console.log(
        `[perf] fan-out ${N} create=${createMs.toFixed(1)}ms update=${updateMs.toFixed(1)}ms`
      );
    },
    60_000
  );

  test(
    "batch vs unbatched",
    async () => {
      const N = 2_000;
      const [source, setSource] = signal(0);
      let runs = 0;
      effect(() => {
        source();
        runs++;
      });

      runs = 0;
      const unbatchedStart = performance.now();
      for (let i = 1; i <= N; i++) {
        setSource(i);
        await flushEffects();
      }
      const unbatchedMs = performance.now() - unbatchedStart;
      const unbatchedRuns = runs;

      runs = 0;
      const batchedStart = performance.now();
      batch(() => {
        for (let i = 1; i <= N; i++) setSource(i);
      });
      await flushEffects();
      const batchedMs = performance.now() - batchedStart;
      const batchedRuns = runs;

      expect(unbatchedRuns).toBe(N);
      expect(batchedRuns).toBe(1);
      expect(unbatchedMs).toBeLessThan(BUDGET_MS);
      expect(batchedMs).toBeLessThan(BUDGET_MS);
      console.log(
        `[perf] batch ${N}: unbatched=${unbatchedMs.toFixed(1)}ms (${unbatchedRuns} runs) batched=${batchedMs.toFixed(1)}ms (${batchedRuns} run)`
      );
    },
    60_000
  );

  test(
    "store with 2,000 keys",
    async () => {
      const N = 2_000;
      const initial = Object.fromEntries(
        Array.from({ length: N }, (_, i) => [`key${i}`, i])
      ) as Record<string, number>;
      const store = createStore(() => initial);
      let notifications = 0;
      store.subscribe(() => notifications++);

      const start = performance.now();
      store.setState({ key0: 9_999 });
      const state = store.getState();
      await flushEffects();
      const elapsed = performance.now() - start;

      expect(store.key0.value).toBe(9_999);
      expect(state.key1999).toBe(1_999);
      expect(notifications).toBe(1);
      expect(elapsed).toBeLessThan(BUDGET_MS);
      console.log(`[perf] 2k-key store setState+getState=${elapsed.toFixed(1)}ms`);
    },
    60_000
  );
});
