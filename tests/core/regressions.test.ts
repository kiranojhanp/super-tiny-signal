import { describe, expect, test } from "bun:test";

import { signal } from "../../src/core/signal.js";
import { computed } from "../../src/core/computed.js";
import { effect, flushEffects } from "../../src/core/effect.js";

describe("Regressions", () => {
  test("functional setter inside an effect does not subscribe the effect to itself", async () => {
    const [count, setCount] = signal(0);
    let runs = 0;

    effect(() => {
      runs++;
      setCount((c) => c + 1);
    });

    await flushEffects();
    expect(runs).toBe(1);
    expect(count()).toBe(1);
  });

  test("effects reading the same computed each run exactly once per change", async () => {
    const [source, setSource] = signal(1);
    const doubled = computed(() => source() * 2);

    let first = 0;
    let second = 0;
    effect(() => {
      doubled.value;
      first++;
    });
    effect(() => {
      doubled.value;
      second++;
    });
    first = 0;
    second = 0;

    setSource(2);
    await flushEffects();

    expect(first).toBe(1);
    expect(second).toBe(1);
  });

  test("a single effect reading a computed runs once per change", async () => {
    const [source, setSource] = signal(1);
    const doubled = computed(() => source() * 2);
    const seen: number[] = [];
    effect(() => {
      seen.push(doubled.value);
    });

    setSource(5);
    await flushEffects();

    expect(seen).toEqual([2, 10]);
  });
});
