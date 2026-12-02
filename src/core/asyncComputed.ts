import { Signal } from "./signal.js";
import { batch, effect } from "./effect.js";

export interface AsyncComputed<T> extends Signal<T | undefined> {
  /** True while the latest run is waiting for a promise. */
  readonly pending: Signal<boolean>;
  /** True after at least one run has settled. */
  readonly settled: Signal<boolean>;
  /** True when the latest settled run failed. */
  readonly failed: Signal<boolean>;
  /** Error from the latest failed run, cleared on success. */
  readonly error: Signal<unknown>;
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
 * retained while a newer run is pending or if it fails. Async work cannot be
 * tracked after an `await`; read dependencies before the first await.
 */
export function asyncComputed<T>(
  fn: () => T | PromiseLike<T>
): AsyncComputed<T> {
  const value = new Signal<T | undefined>(undefined);
  const pending = new Signal(false);
  const settled = new Signal(false);
  const failed = new Signal(false);
  const error = new Signal<unknown>(undefined);

  let runId = 0;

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

  const disposeEffect = effect(() => {
    const id = ++runId;
    let result: T | PromiseLike<T>;

    try {
      result = fn();
    } catch (caught) {
      settle(id, false, caught);
      return () => {
        if (id === runId) runId++;
      };
    }

    if (isThenable<T>(result)) {
      pending.value = true;
      Promise.resolve(result).then(
        (next) => settle(id, true, next),
        (caught) => settle(id, false, caught)
      );
    } else {
      settle(id, true, result);
    }

    return () => {
      if (id === runId) {
        runId++;
        pending.value = false;
      }
    };
  });

  const dispose = () => {
    runId++;
    pending.value = false;
    disposeEffect();
  };

  return Object.assign(value, { pending, settled, failed, error, dispose });
}
