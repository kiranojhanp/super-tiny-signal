import { describe, expect, test } from "bun:test";
import { asyncComputed } from "../../src/core/asyncComputed.js";
import { signal } from "../../src/core/signal.js";
import { TimeoutError, until } from "../../src/core/until.js";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("until", () => {
  test("resolves the first truthy value", async () => {
    const ready = signal(false);
    const waiting = until(() => ready.value);

    ready.value = true;

    await expect(waiting).resolves.toBe(true);
  });

  test("resolves immediately for an already truthy predicate", async () => {
    await expect(until(() => "ready")).resolves.toBe("ready");
  });

  test("stays pending for falsy values", async () => {
    const value = signal(0);
    let settled = false;
    const waiting = until(() => value.value || false).then(() => {
      settled = true;
    });

    await Promise.resolve();
    expect(settled).toBe(false);

    value.value = 1;
    await waiting;
    expect(settled).toBe(true);
  });

  test("rejects when the predicate throws", async () => {
    await expect(
      until(() => {
        throw new Error("boom");
      })
    ).rejects.toThrow("boom");
  });

  test("rejects on timeout", async () => {
    await expect(until(() => false, { timeout: 1 })).rejects.toBeInstanceOf(
      TimeoutError
    );
  });

  test("rejects when the external signal aborts", async () => {
    const controller = new AbortController();
    const waiting = until(() => false, { signal: controller.signal });

    controller.abort(new Error("cancelled"));

    await expect(waiting).rejects.toThrow("cancelled");
  });
});

describe("asyncComputed settlement", () => {
  test("exposes a settlement promise for the current run", async () => {
    const gate = deferred<number>();
    const value = asyncComputed(() => gate.promise);

    expect(value.settlement).toBeInstanceOf(Promise);

    gate.resolve(7);
    await value.settlement;

    expect(value.value).toBe(7);
    expect(value.pending.value).toBe(false);
    expect(value.settlement).toBeUndefined();
    value.dispose();
  });

  test("refresh returns the new run's settlement promise", async () => {
    const gates = [deferred<number>(), deferred<number>()];
    let run = 0;
    const value = asyncComputed(() => gates[run++].promise);

    const refreshed = value.refresh();
    expect(refreshed).toBe(value.settlement);

    gates[1].resolve(2);
    await refreshed;

    expect(value.value).toBe(2);
    value.dispose();
  });

  test("refresh resolves for a synchronous run", async () => {
    let run = 0;
    const value = asyncComputed(() => ++run);

    await value.refresh();

    expect(value.value).toBe(2);
    value.dispose();
  });
});
