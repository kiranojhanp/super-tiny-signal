import type { EqualsFn } from "../types/index.js";
import { Signal } from "./signal.js";
import { batch, effect } from "./effect.js";

export interface AsyncComputedOptions<T> {
  /** Value exposed before the first successful run. Defaults to undefined. */
  initialValue?: T;
  /** Equality for the retained value; equal results do not notify. */
  equals?: EqualsFn<T>;
  /** Cancel the computation when this external signal aborts. */
  signal?: AbortSignal;
}

export interface AsyncComputed<T> extends Signal<T | undefined> {
  /** True while the latest run is waiting for a promise. */
  readonly pending: Signal<boolean>;
  /** True after at least one run has settled. */
  readonly settled: Signal<boolean>;
  /** True when the latest settled run failed. */
  readonly failed: Signal<boolean>;
  /** Error from the latest failed run, cleared on success. */
  readonly error: Signal<unknown>;
  /** Abort the in-flight run. The last successful value is retained. */
  abort(): void;
  /** Start a fresh run even if no tracked dependency changed. */
  refresh(): void;
  /** Stop tracking dependencies and ignore in-flight results. */
  dispose(): void;
}

function isThenable<T>(value: unknown): value is PromiseLike<T> {
  return (
    value !== null &&
    (typeof value === "object" || typeof value === "function") &&
    typeof (value as { then?: unknown }).then === "function"
  );
}

/**
 * A computed value produced by a synchronous or asynchronous function.
 *
 * Dependencies read synchronously are tracked. The last successful value is
 * retained while a newer run is pending or if it fails. A dependency change
 * aborts the previous run through the `AbortSignal` passed to `fn`.
 *
 * Async work cannot be tracked after an `await`; read dependencies before the
 * first await.
 */
export function asyncComputed<T>(
  fn: (signal: AbortSignal) => T | PromiseLike<T>,
  options: AsyncComputedOptions<T> = {}
): AsyncComputed<T> {
  const value = new Signal<T | undefined>(
    options.initialValue,
    options.equals
      ? { equals: options.equals as EqualsFn<T | undefined> }
      : undefined
  );
  const pending = new Signal(false);
  const settled = new Signal(false);
  const failed = new Signal(false);
  const error = new Signal<unknown>(undefined);
  const refreshTick = new Signal(0);

  let runId = 0;
  let controller: AbortController | null = null;

  const settle = (id: number, ok: boolean, result: unknown): void => {
    if (id !== runId) return;
    batch(() => {
      if (ok) {
        value.value = result as T;
        failed.value = false;
        error.value = undefined;
      } else {
        failed.value = true;
        error.value = result;
      }
      settled.value = true;
      pending.value = false;
    });
  };

  const start = (): (() => void) => {
    // Track the refresh signal so `refresh()` can start a new run.
    refreshTick.value;

    const id = ++runId;
    if (controller !== null) controller.abort();
    const runController = new AbortController();
    controller = runController;

    let result: T | PromiseLike<T>;
    try {
      result = fn(runController.signal);
    } catch (caught) {
      settle(id, false, caught);
      return () => {
        if (controller === runController) controller = null;
        if (id === runId) {
          runId++;
          pending.value = false;
        }
      };
    }

    if (isThenable<T>(result)) {
      pending.value = true;
      Promise.resolve(result).then(
        (next) => {
          if (controller === runController && id === runId) {
            settle(id, true, next);
          }
        },
        (caught) => {
          if (controller === runController && id === runId) {
            settle(id, false, caught);
          }
        }
      );
    } else {
      settle(id, true, result);
    }

    return () => {
      if (controller === runController) {
        runController.abort();
        controller = null;
        if (id === runId) {
          runId++;
          pending.value = false;
        }
      }
    };
  };

  const stopEffect = effect(start);

  const abort = (): void => {
    runId++;
    if (controller !== null) {
      controller.abort();
      controller = null;
    }
    pending.value = false;
  };

  const refresh = (): void => {
    refreshTick.value = refreshTick.peek() + 1;
  };

  let removeExternalAbort: (() => void) | undefined;
  let disposed = false;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    abort();
    stopEffect();
    removeExternalAbort?.();
  };

  if (options.signal) {
    if (options.signal.aborted) {
      dispose();
    } else {
      const onAbort = () => dispose();
      options.signal.addEventListener("abort", onAbort, { once: true });
      removeExternalAbort = () =>
        options.signal!.removeEventListener("abort", onAbort);
    }
  }

  return Object.assign(value, {
    pending,
    settled,
    failed,
    error,
    abort,
    refresh,
    dispose,
  });
}
