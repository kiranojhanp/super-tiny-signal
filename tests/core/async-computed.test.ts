import { describe, expect, test } from "bun:test";

import { signal } from "../../src/core/signal.js";
import { asyncComputed } from "../../src/core/asyncComputed.js";
import { flushEffects } from "../../src/core/effect.js";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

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
