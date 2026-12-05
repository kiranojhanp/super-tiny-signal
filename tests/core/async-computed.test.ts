import { describe, expect, test } from "bun:test";

import { signal } from "../../src/core/signal.js";
import { computed, toPromise } from "../../src/core/computed.js";
import { asyncComputed } from "../../src/core/asyncComputed.js";
import { flushEffects } from "../../src/core/effect.js";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("asyncComputed", () => {
  test("resolves synchronous values", () => {
    const source = signal(2);
    const doubled = asyncComputed(() => source.value * 2);

    expect(doubled.value).toBe(4);
    expect(doubled.pending.value).toBe(false);
    expect(doubled.settled.value).toBe(true);
    expect(doubled.failed.value).toBe(false);
    expect(doubled.error.value).toBeUndefined();
  });

  test("tracks the pending and settled lifecycle", async () => {
    let resolveValue: ((value: string) => void) | undefined;
    const asyncValue = asyncComputed(
      () => new Promise<string>((resolve) => {
        resolveValue = resolve;
      })
    );

    expect(asyncValue.pending.value).toBe(true);
    expect(asyncValue.settled.value).toBe(false);
    expect(asyncValue.value).toBeUndefined();

    resolveValue?.("done");
    await tick();

    expect(asyncValue.pending.value).toBe(false);
    expect(asyncValue.settled.value).toBe(true);
    expect(asyncValue.value).toBe("done");
  });

  test("retains the last successful value across a pending rerun", async () => {
    const source = signal(1);
    const asyncValue = asyncComputed(async () => {
      const current = source.value;
      await tick();
      if (current === 2) throw new Error("boom");
      return `value:${current}`;
    });

    await tick();
    expect(asyncValue.value).toBe("value:1");

    source.value = 2;
    await tick();
    await tick();

    expect(asyncValue.value).toBe("value:1");
    expect(asyncValue.failed.value).toBe(true);
    expect((asyncValue.error.value as Error).message).toBe("boom");

    source.value = 3;
    await tick();
    await tick();
    expect(asyncValue.value).toBe("value:3");
    expect(asyncValue.failed.value).toBe(false);
  });

  test("retriggers when a synchronously read dependency changes", async () => {
    const source = signal(2);
    const doubled = asyncComputed(() => Promise.resolve(source.value * 2));

    await tick();
    expect(doubled.value).toBe(4);

    source.value = 3;
    await tick();
    expect(doubled.value).toBe(6);
  });

  test("ignores a stale resolution after disposal", async () => {
    let resolveValue: ((value: string) => void) | undefined;
    const asyncValue = asyncComputed(
      () => new Promise<string>((resolve) => {
        resolveValue = resolve;
      })
    );

    asyncValue.dispose();
    resolveValue?.("late");
    await tick();

    expect(asyncValue.value).toBeUndefined();
    expect(asyncValue.pending.value).toBe(false);
  });

  test("ignores a stale result after a dependency rerun", async () => {
    const source = signal(0);
    const resolvers: Array<(value: string) => void> = [];
    const asyncValue = asyncComputed(() => {
      const run = source.value;
      return new Promise<string>((resolve) => {
        resolvers.push((value) => resolve(`${run}:${value}`));
      });
    });

    expect(asyncValue.pending.value).toBe(true);
    resolvers[0]!("first");
    await tick();
    expect(asyncValue.value).toBe("0:first");

    source.value = 1;
    await tick();
    resolvers[1]!("second");
    await tick();
    expect(asyncValue.value).toBe("1:second");

    resolvers[0]!("late");
    await tick();
    expect(asyncValue.value).toBe("1:second");
  });

  test("reports a synchronous throw as a failure", () => {
    const asyncValue = asyncComputed(() => {
      throw new Error("sync boom");
    });

    expect(asyncValue.failed.value).toBe(true);
    expect((asyncValue.error.value as Error).message).toBe("sync boom");
    expect(asyncValue.settled.value).toBe(true);
  });
});

describe("asyncComputed lifecycle", () => {
  test("aborts the previous run when a dependency changes", async () => {
    const source = signal(0);
    const aborted: number[] = [];

    const asyncValue = asyncComputed((signal) => {
      const run = source.value;
      return new Promise<string>((resolve) => {
        const timer = setTimeout(() => resolve(`value:${run}`), 20);
        signal.addEventListener(
          "abort",
          () => {
            clearTimeout(timer);
            aborted.push(run);
            resolve(`aborted:${run}`);
          },
          { once: true }
        );
      });
    });

    source.value = 1;
    await delay(40);

    expect(aborted).toEqual([0]);
    expect(asyncValue.value).toBe("value:1");
    expect(asyncValue.pending.value).toBe(false);
  });

  test("abort() cancels the in-flight run and retains the last value", async () => {
    let release: ((value: string) => void) | undefined;

    const asyncValue = asyncComputed(
      (signal) =>
        new Promise<string>((resolve) => {
          release = resolve;
          signal.addEventListener("abort", () => {});
        }),
      { initialValue: "initial" }
    );

    expect(asyncValue.value).toBe("initial");
    expect(asyncValue.pending.value).toBe(true);

    asyncValue.abort();
    expect(asyncValue.pending.value).toBe(false);

    release?.("late");
    await tick();
    expect(asyncValue.value).toBe("initial");
  });

  test("refresh() starts a fresh run without a dependency change", () => {
    let runs = 0;
    const source = signal(2);
    const asyncValue = asyncComputed(() => {
      runs++;
      return source.value * 2;
    });

    expect(asyncValue.value).toBe(4);
    expect(runs).toBe(1);

    asyncValue.refresh();
    expect(runs).toBe(2);
    expect(asyncValue.value).toBe(4);

    source.value = 3;
    expect(runs).toBe(3);
    expect(asyncValue.value).toBe(6);
  });

  test("supports initialValue and custom equals", async () => {
    const source = signal(1);
    const asyncValue = asyncComputed(() => source.value, {
      initialValue: 0,
      equals: (a, b) => a % 2 === b % 2,
    });
    let notifications = 0;
    const stop = asyncValue.subscribe(() => notifications++);

    expect(asyncValue.value).toBe(1);
    expect(notifications).toBe(1); // immediate subscribe call

    source.value = 3; // same parity
    expect(notifications).toBe(1);

    source.value = 4;
    expect(notifications).toBe(2);
    stop();
  });

  test("an external signal cancels and disposes the computation", () => {
    const external = new AbortController();
    let aborted = false;

    const asyncValue = asyncComputed(
      (signal) =>
        new Promise<string>(() => {
          signal.addEventListener("abort", () => {
            aborted = true;
          });
        }),
      { signal: external.signal }
    );

    expect(asyncValue.pending.value).toBe(true);
    external.abort();
    expect(aborted).toBe(true);
    expect(asyncValue.pending.value).toBe(false);

    // Disposed: refresh must not restart tracking.
    asyncValue.refresh();
    expect(asyncValue.pending.value).toBe(false);
  });

  test("dispose() aborts the current run", () => {
    let aborted = false;

    const asyncValue = asyncComputed(
      (signal) =>
        new Promise<string>(() => {
          signal.addEventListener("abort", () => {
            aborted = true;
          });
        })
    );

    asyncValue.dispose();
    expect(aborted).toBe(true);
    expect(asyncValue.pending.value).toBe(false);
  });
});

describe("toPromise", () => {
  test("reads signals, computes, and getters", async () => {
    const source = signal(2);
    const doubled = computed(() => source.value * 2);

    await expect(toPromise(source)).resolves.toBe(2);
    await expect(toPromise(doubled)).resolves.toBe(4);
    await expect(toPromise(() => 7)).resolves.toBe(7);
  });

  test("surfaces computed errors as rejections", async () => {
    const failing = computed<number>(() => {
      throw new Error("nope");
    });

    await expect(toPromise(failing)).rejects.toThrow("nope");
  });
});
