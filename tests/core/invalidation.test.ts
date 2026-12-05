import { describe, expect, test } from "bun:test";
import { computed } from "../../src/core/computed.js";
import { effect } from "../../src/core/effect.js";
import { signal } from "../../src/core/signal.js";

describe("invalidation", () => {
  test("update writes the result of an updater", () => {
    const count = signal(1);

    count.update((previous) => previous + 2);

    expect(count.value).toBe(3);
  });

  test("trigger reruns graph observers without changing the value", () => {
    const count = signal(0);
    let runs = 0;

    const stop = effect(() => {
      count.value;
      runs++;
    });

    expect(runs).toBe(1);

    count.trigger();
    expect(count.value).toBe(0);
    expect(runs).toBe(2);

    stop();
  });

  test("trigger notifies plain subscribers", () => {
    const count = signal(0);
    const seen: number[] = [];
    const stop = count.subscribe((value) => seen.push(value));

    count.trigger();

    expect(seen).toEqual([0, 0]);
    stop();
  });

  test("trigger sees in-place mutations through computed values", () => {
    const items = signal([1]);
    const length = computed(() => items.value.length);
    let observed = 0;

    const stop = effect(() => {
      length.value;
      observed++;
    });

    items.value.push(2);
    items.trigger();

    expect(length.value).toBe(2);
    expect(observed).toBe(2);
    stop();
  });

  test("computed receives its previous committed value", () => {
    const source = signal({ x: 1, y: 2 });
    const previousValues: Array<{ x: number; y: number } | undefined> = [];

    const view = computed((previous) => {
      previousValues.push(previous);
      const next = source.value;
      return previous && previous.x === next.x && previous.y === next.y
        ? previous
        : next;
    });

    const first = view.value;
    source.value = { x: 1, y: 2 };
    const second = view.value;

    expect(second).toBe(first);
    expect(previousValues[0]).toBeUndefined();
    expect(previousValues[1]).toBe(first);
  });

  test("refresh forces recomputation", () => {
    let runs = 0;
    const value = computed(() => ++runs);
    const seen: number[] = [];

    const stop = effect(() => {
      seen.push(value.value);
    });

    value.refresh();

    expect(runs).toBe(2);
    expect(seen).toEqual([1, 2]);
    stop();
  });

  test("refresh does not notify when the recomputed value is unchanged", () => {
    const value = computed(() => 42);
    let runs = 0;

    const stop = effect(() => {
      value.value;
      runs++;
    });

    value.refresh();

    expect(runs).toBe(1);
    stop();
  });

  test("unobserved runs when the last observer leaves", () => {
    const source = signal(1);
    let count = 0;
    const value = computed(() => source.value, {
      unobserved: () => {
        count++;
      },
    });

    const first = effect(() => void value.value);
    first();
    expect(count).toBe(1);

    const second = effect(() => void value.value);
    second();
    expect(count).toBe(2);
  });
});
