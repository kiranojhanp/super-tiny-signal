import { describe, expect, test } from "bun:test";

import { signal } from "../../src/core/signal.js";
import { computed, derived } from "../../src/core/computed.js";
import {
  action,
  batch,
  effect,
  flushEffects,
  untracked,
} from "../../src/core/effect.js";

/**
 * Signal, computed, effect, and batching edge cases.
 */
describe("signal and effect edge cases: signal surface", () => {
  test("peek reads without subscribing", async () => {
    const count = signal(0);
    let runs = 0;
    effect(() => {
      runs++;
      count.peek();
    });

    count.value = 1;
    await flushEffects();
    expect(runs).toBe(1);
  });

  test("subscribe calls immediately, updates, and unsubscribes", () => {
    const count = signal(0);
    const seen: number[] = [];
    const unsubscribe = count.subscribe((value) => seen.push(value));

    count.value = 1;
    unsubscribe();
    count.value = 2;

    expect(seen).toEqual([0, 1]);
  });

  test("subscribe callback reads are untracked", () => {
    const source = signal(0);
    const other = signal(0);
    const seen: number[] = [];
    const unsubscribe = source.subscribe((value) => {
      seen.push(value);
      other.value;
    });

    other.value = 1;
    expect(seen).toEqual([0]);
    unsubscribe();
  });

  test("computed subscribe callback reads are untracked", () => {
    const source = signal(0);
    const other = signal(0);
    const memo = computed(() => source.value * 2);
    const seen: number[] = [];
    const unsubscribe = memo.subscribe((value) => {
      seen.push(value);
      other.value;
    });

    other.value = 1;
    expect(seen).toEqual([0]);
    unsubscribe();
  });

  test("toJSON, JSON.stringify, valueOf, toString and brand", () => {
    const count = signal(3);

    expect(count.valueOf()).toBe(3);
    expect(count.toString()).toBe("3");
    expect(count.toJSON()).toBe(3);
    expect(JSON.stringify({ count })).toBe('{"count":3}');
    expect(count.brand).toBe(Symbol.for("super-tiny-signal"));
  });
});

describe("signal and effect edge cases: effect lifecycle", () => {
  test("cleanup runs before the next run and on dispose", () => {
    const source = signal(0);
    const log: string[] = [];
    const dispose = effect(() => {
      const value = source.value;
      log.push(`run:${value}`);
      return () => log.push(`clean:${value}`);
    });

    source.value = 1;
    dispose();

    expect(log).toEqual(["run:0", "clean:0", "run:1", "clean:1"]);
  });

  test("cleanup runs in a batch and a clean-up write does not retrigger", () => {
    const source = signal(0);
    const other = signal(0);
    let runs = 0;

    effect(() => {
      source.value;
      runs++;
      return () => {
        other.value += 1;
      };
    });

    source.value = 1;
    expect(runs).toBe(2);
    expect(other.value).toBe(1);
  });

  test("a throwing first run leaves no live subscription", () => {
    const source = signal(0);
    expect(() => {
      effect(() => {
        source.value;
        throw new Error("first run");
      });
    }).toThrow("first run");

    // Must not throw or run anything later.
    source.value = 1;
    expect(source.value).toBe(1);
  });

  test("disposing a queued effect inside a batch skips its delivery", () => {
    const source = signal(0);
    let runs = 0;

    effect(() => {
      source.value;
      runs++;
    });
    const dispose = effect(() => {
      source.value;
      runs++;
    });

    batch(() => {
      source.value = 1;
      dispose();
    });

    // First effect ran; the disposed effect did not get its queued run.
    expect(runs).toBe(3);
  });

  test("disposing an effect runs its last cleanup once", () => {
    const source = signal(0);
    let runs = 0;
    let cleanups = 0;
    let dispose: (() => void) | undefined;

    dispose = effect(() => {
      runs++;
      source.value;
      return () => cleanups++;
    });

    source.value = 1;
    expect(runs).toBe(2);
    dispose();
    expect(cleanups).toBe(2); // one rerun cleanup, one dispose cleanup
  });

  test("a cleanup that disposes the effect prevents the next run", () => {
    const source = signal(0);
    let runs = 0;
    let dispose: (() => void) | undefined;

    dispose = effect(() => {
      source.value;
      runs++;
      return () => dispose?.();
    });

    source.value = 1;
    expect(runs).toBe(1);
  });

  test("nested effects do not rerun the parent", () => {
    const outer = signal(0);
    const inner = signal(0);
    let outerRuns = 0;
    let innerRuns = 0;

    effect(() => {
      outer.value;
      outerRuns++;
      effect(() => {
        inner.value;
        innerRuns++;
      });
    });

    inner.value = 1;
    expect(outerRuns).toBe(1);
    expect(innerRuns).toBe(2);
  });

  test("a cleanup that throws does not stop unrelated effects", () => {
    const source = signal(0);
    let goodRuns = 0;
    effect(() => {
      source.value;
      return () => {
        throw new Error("cleanup boom");
      };
    });
    effect(() => {
      source.value;
      goodRuns++;
    });

    const originalError = console.error;
    console.error = () => {};
    try {
      source.value = 1;
    } finally {
      console.error = originalError;
    }

    expect(goodRuns).toBe(2);
  });
});

describe("signal and effect edge cases: batch and untracked", () => {
  test("batch returns the callback value and flushes writes", () => {
    const source = signal(0);
    let runs = 0;
    effect(() => {
      source.value;
      runs++;
    });

    const result = batch(() => {
      source.value = 1;
      return 42;
    });

    expect(result).toBe(42);
    expect(source.value).toBe(1);
    expect(runs).toBe(2);
  });

  test("a throwing batch body still flushes writes", () => {
    const source = signal(0);
    let runs = 0;
    effect(() => {
      source.value;
      runs++;
    });

    expect(() =>
      batch(() => {
        source.value = 1;
        throw new Error("body");
      })
    ).toThrow("body");

    expect(source.value).toBe(1);
    expect(runs).toBe(2);
  });

  test("nested batches notify once and reads see committed writes", () => {
    const a = signal(0);
    const b = signal(0);
    let runs = 0;
    let seen = "";

    effect(() => {
      seen = `${a.value}:${b.value}`;
      runs++;
    });

    batch(() => {
      a.value = 1;
      batch(() => {
        b.value = 2;
      });
      expect(`${a.value}:${b.value}`).toBe("1:2");
    });

    expect(runs).toBe(2);
    expect(seen).toBe("1:2");
  });

  test("direct ABA in a batch re-runs signal subscribers", () => {
    const source = signal(0);
    let runs = 0;
    effect(() => {
      source.value;
      runs++;
    });

    batch(() => {
      source.value = 1;
      source.value = 0;
    });

    expect(runs).toBe(2);
  });

  test("ABA through a computed is cut off", () => {
    const source = signal(0);
    const parity = computed(() => source.value % 2);
    let runs = 0;
    effect(() => {
      parity.value;
      runs++;
    });

    batch(() => {
      source.value = 1;
      source.value = 0;
    });

    expect(runs).toBe(1);
  });

  test("untracked blocks dependencies in effects", () => {
    const source = signal(0);
    let runs = 0;

    effect(() => {
      runs++;
      untracked(() => source.value);
    });

    source.value = 1;
    expect(runs).toBe(1);
  });

  test("untracked blocks dependencies in computeds", () => {
    const source = signal(0);
    const memo = computed(() => untracked(() => source.value));

    let runs = 0;
    effect(() => {
      memo.value;
      runs++;
    });

    source.value = 1;
    expect(runs).toBe(1);
  });

  test("action batches writes and returns a value", () => {
    const a = signal(0);
    const b = signal(0);
    let runs = 0;
    effect(() => {
      a.value;
      b.value;
      runs++;
    });

    const update = action((next: number) => {
      a.value = next;
      b.value = next;
      return next * 2;
    });

    expect(update(3)).toBe(6);
    expect(a.value).toBe(3);
    expect(b.value).toBe(3);
    expect(runs).toBe(2);
  });

  test("a direct-signal ABA batch still wakes subscribers once", () => {
    const source = signal(0);
    let runs = 0;
    effect(() => {
      source.value;
      runs++;
    });

    batch(() => {
      source.value = 1;
      source.value = 0;
    });

    // Direct signal writes wake subscribers; computed values use version
    // cutoffs, so ABA through a computed does not (covered separately).
    expect(runs).toBe(2);
  });
});

describe("signal and effect edge cases: computed behavior", () => {
  test("peek does not subscribe the surrounding effect", () => {
    const source = signal(0);
    const memo = computed(() => source.value * 2);
    let runs = 0;

    effect(() => {
      runs++;
      memo.peek();
    });

    source.value = 1;
    expect(runs).toBe(1);
  });

  test("errors are retained until a dependency changes", () => {
    const source = signal(0);
    const memo = computed(() => {
      if (source.value === 0) throw new Error("not ready");
      return source.value;
    });

    expect(() => memo.value).toThrow("not ready");
    expect(() => memo.value).toThrow("not ready");

    source.value = 1;
    expect(memo.value).toBe(1);
  });

  test("bails out when a computed result is unchanged", () => {
    const source = signal(1);
    const parity = computed(() => source.value % 2);
    let runs = 0;
    effect(() => {
      parity.value;
      runs++;
    });

    source.value = 3;
    expect(runs).toBe(1);
  });

  test("conditional branches unsubscribe the abandoned dependency", () => {
    const useA = signal(true);
    const a = signal(1);
    const b = signal(10);
    const chosen = computed(() => (useA.value ? a.value : b.value));
    let runs = 0;

    effect(() => {
      chosen.value;
      runs++;
    });

    useA.value = false;
    expect(runs).toBe(2);

    a.value = 2;
    expect(runs).toBe(2);

    b.value = 20;
    expect(runs).toBe(3);
  });

  test("derived returns a callable getter", () => {
    const source = signal(2);
    const doubled = derived(() => source.value * 2);
    expect(doubled()).toBe(4);
    source.value = 3;
    expect(doubled()).toBe(6);
  });
});
