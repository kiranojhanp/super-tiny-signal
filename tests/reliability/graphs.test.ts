import { describe, expect, test } from "bun:test";

import { signal } from "../../src/core/signal.js";
import { computed } from "../../src/core/computed.js";
import { batch, effect, flushEffects } from "../../src/core/effect.js";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("reliability: graph shapes", () => {
  test("diamond graph runs downstream effect once and consistently", async () => {
    const [source, setSource] = signal(1);
    const left = computed(() => source() * 2);
    const right = computed(() => source() * 3);
    const bottom = computed(() => left.value + right.value);

    let runs = 0;
    let seen = 0;
    effect(() => {
      seen = bottom.value;
      runs++;
    });

    expect(seen).toBe(5);
    runs = 0;
    setSource(2);
    await flushEffects();

    expect(runs).toBe(1);
    expect(seen).toBe(10);
  });

  test("nested diamonds do not duplicate effect runs", async () => {
    const [source, setSource] = signal(1);
    const a = computed(() => source() + 1);
    const b = computed(() => source() + 2);
    const c = computed(() => a.value + b.value);
    const d = computed(() => a.value * b.value);
    const top = computed(() => c.value + d.value);

    let runs = 0;
    let seen = 0;
    effect(() => {
      seen = top.value;
      runs++;
    });
    runs = 0;

    setSource(3);
    await flushEffects();

    expect(runs).toBe(1);
    expect(seen).toBe((4 + 5) + 4 * 5);
  });

  test("a 1,000-deep computed chain propagates without glitches", async () => {
    const depth = 1000;
    const [source, setSource] = signal(0);
    let node = computed(() => source());
    for (let i = 0; i < depth - 1; i++) {
      const previous = node;
      node = computed(() => previous.value + 1);
    }

    let runs = 0;
    let seen = 0;
    effect(() => {
      seen = node.value;
      runs++;
    });
    runs = 0;

    setSource(1);
    await flushEffects();

    expect(runs).toBe(1);
    expect(seen).toBe(depth);
  });

  test("conditional dependencies unsubscribes the branch that is no longer read", async () => {
    const [flag, setFlag] = signal(true);
    const [a, setA] = signal(1);
    const [b, setB] = signal(100);
    const chosen = computed(() => (flag() ? a() : b()));

    let runs = 0;
    let seen = 0;
    effect(() => {
      seen = chosen.value;
      runs++;
    });

    runs = 0;
    setA(2);
    await flushEffects();
    expect(runs).toBe(1);
    expect(seen).toBe(2);

    runs = 0;
    setFlag(false);
    await flushEffects();
    expect(runs).toBe(1);
    expect(seen).toBe(100);

    runs = 0;
    setA(3);
    await flushEffects();
    expect(runs).toBe(0);

    runs = 0;
    setB(101);
    await flushEffects();
    expect(runs).toBe(1);
    expect(seen).toBe(101);
  });
});

describe("reliability: failures", () => {
  test("one throwing effect does not prevent other effects from running", async () => {
    const [source, setSource] = signal(0);
    let goodRuns = 0;

    effect(() => {
      if (source() === 1) throw new Error("effect boom");
    });
    effect(() => {
      source();
      goodRuns++;
    });

    const originalError = console.error;
    let logged = 0;
    console.error = () => {
      logged++;
    };

    try {
      setSource(1);
      await flushEffects();
    } finally {
      console.error = originalError;
    }

    expect(goodRuns).toBe(2);
    expect(logged).toBe(1);

    setSource(2);
    await flushEffects();
    expect(goodRuns).toBe(3);
  });

  test("a throwing computed surfaces its error when read", () => {
    const failing = computed(() => {
      throw new Error("computed boom");
    });

    expect(() => failing.value).toThrow("computed boom");
  });

  test("a throwing computed during a flush is logged and other effects continue", async () => {
    const [source, setSource] = signal(1);
    const failing = computed(() => {
      if (source() === 0) throw new Error("computed boom");
      return source() * 2;
    });

    let otherRuns = 0;
    effect(() => {
      failing.value;
    });
    effect(() => {
      source();
      otherRuns++;
    });

    const originalError = console.error;
    let logged = 0;
    console.error = () => {
      logged++;
    };

    try {
      setSource(0);
      await flushEffects();
    } finally {
      console.error = originalError;
    }

    expect(otherRuns).toBe(2);
    expect(logged).toBe(1);
  });

  test(
    "a computed that threw recovers when its inputs become valid again",
    async () => {
      const [source, setSource] = signal(0);
      const fragile = computed(() => {
        if (source() === 0) throw new Error("not ready");
        return source() * 2;
      });

      let runs = 0;
      let value = -1;
      effect(() => {
        runs++;
        try {
          value = fragile.value;
        } catch {
          value = -1;
        }
      });

      expect(runs).toBe(1);
      setSource(2);
      await flushEffects();

      expect(runs).toBe(2);
      expect(value).toBe(4);
    }
  );

  test(
    "computed equals suppresses downstream effects when the result is unchanged",
    async () => {
      const [source, setSource] = signal(1);
      const parity = computed(() => source() % 2, {
        equals: (a, b) => a === b,
      });

      let runs = 0;
      effect(() => {
        parity.value;
        runs++;
      });

      runs = 0;
      setSource(3); // parity stays 1
      await flushEffects();

      expect(runs).toBe(0);
    }
  );
});

describe("reliability: disposal and re-entrancy", () => {
  test("an effect can dispose another scheduled effect during a flush", async () => {
    const [source, setSource] = signal(0);
    let disposeB: (() => void) | undefined;
    let bRuns = 0;

    effect(() => {
      const value = source();
      if (value === 1) disposeB?.();
    });

    disposeB = effect(() => {
      source();
      bRuns++;
    });

    expect(bRuns).toBe(1);
    setSource(1);
    await flushEffects();

    // B never gets its scheduled run because A disposed it first.
    expect(bRuns).toBe(1);

    setSource(2);
    await flushEffects();
    expect(bRuns).toBe(1);
  });

  test("an effect can dispose itself during a run", async () => {
    const [source, setSource] = signal(0);
    let runs = 0;
    let disposeSelf: (() => void) | undefined;

    disposeSelf = effect(() => {
      runs++;
      if (source() === 1) disposeSelf?.();
    });

    setSource(1);
    await flushEffects();
    expect(runs).toBe(2);

    setSource(2);
    await flushEffects();
    expect(runs).toBe(2);
  });

  test("writes inside effects settle without looping", async () => {
    const [source, setSource] = signal(0);
    const [derived, setDerived] = signal(0);
    const seen: number[] = [];

    effect(() => {
      setDerived(source() * 2);
    });
    effect(() => {
      seen.push(derived());
    });

    setSource(2);
    await flushEffects();

    expect(derived()).toBe(4);
    expect(seen).toEqual([0, 4]);
  });

  test("nested batches inside an effect settle to the final state", async () => {
    const [source, setSource] = signal(0);
    const [a, setA] = signal(0);
    const [b, setB] = signal(0);

    effect(() => {
      const value = source();
      if (value > 0) {
        batch(() => {
          batch(() => {
            setA(value);
            setB(value * 10);
          });
        });
      }
    });

    setSource(3);
    await flushEffects();
    await tick();

    expect(a()).toBe(3);
    expect(b()).toBe(30);
  });

  test("the 100-iteration guard stops an effect that reads and writes the same signal", () => {
    const [count, setCount] = signal(0);

    expect(() => {
      effect(() => {
        count();
        setCount((previous) => previous + 1);
      });
    }).toThrow(/maximum iterations/);
  });
});
