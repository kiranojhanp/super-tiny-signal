import { batch as runBatch } from "./reactive/scheduler.js";
import { flushQueue, startWatcher, stopWatcher, createWatcher } from "./reactive/scheduler.js";
import { untracked as untrackedSignal } from "./reactive/engine.js";
import { registerNodeCleanup } from "../dom/scopeCleanup.js";

export type Cleanup = void | (() => void);

type Scheduled = {
  (): void;
  disposed?: boolean;
};

const pendingCallbacks = new Set<Scheduled>();
let callbackFlushScheduled = false;

function isCycleError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.message.includes("maximum iterations") ||
      error.message.includes("Cycle detected"))
  );
}

/** Log non-cycle errors, but let resource/cycle errors reach the caller. */
export function handleEffectError(error: unknown): void {
  if (isCycleError(error)) throw error;
  console.error("Error running effect:", error);
}

/**
 * Schedule a plain callback for the next microtask. Effects themselves run
 * synchronously in the kernel; this queue exists for consumers such as
 * the store's batched subscriber notification and for compatibility with the
 * historical async `flushEffects()` contract.
 */
export function scheduleEffect(callback: Scheduled): void {
  if (callback.disposed) return;
  pendingCallbacks.add(callback);
  if (!callbackFlushScheduled) {
    callbackFlushScheduled = true;
    Promise.resolve().then(() => {
      void flushEffects();
    });
  }
}

export function flushEffects(): Promise<void> {
  callbackFlushScheduled = false;
  // The kernel may already have delivered synchronous work.
  try {
    flushQueue();
  } catch (error) {
    // A computed validation error is reported; a cycle/iteration guard is
    // an API-level error and must reach the caller.
    handleEffectError(error);
  }

  if (pendingCallbacks.size > 0) {
    // Callbacks can schedule further callbacks (e.g. a store subscriber that
    // writes state). Drain until quiet, matching the historical flush loop.
    let iterations = 0;
    while (pendingCallbacks.size > 0) {
      if (++iterations > 100) {
        pendingCallbacks.clear();
        throw new Error(
          "Effect flush exceeded maximum iterations (100). " +
            "This likely indicates an infinite loop where effects keep scheduling themselves."
        );
      }
      const callbacks = Array.from(pendingCallbacks);
      pendingCallbacks.clear();
      for (const callback of callbacks) {
        if (callback.disposed) continue;
        try {
          callback();
        } catch (error) {
          handleEffectError(error);
        }
      }
    }
  }

  return Promise.resolve();
}

/**
 * Run a callback during a batch. Returns the callback's value.
 */
export function batch<T>(fn: () => T): T {
  return runBatch(fn);
}

/**
 * Run a callback without tracking its signal reads.
 */
export function untracked<T>(fn: () => T): T {
  return untrackedSignal(fn);
}

/**
 * Wrap a function so its writes are batched and its reads are untracked.
 */
export function action<TArgs extends unknown[], TReturn>(
  fn: (...args: TArgs) => TReturn
): (...args: TArgs) => TReturn {
  return (...args: TArgs) =>
    runBatch(() => untrackedSignal(() => fn(...args)));
}

/**
 * Create an effect. Effects execute synchronously through the host scheduler.
 *
 * The first run propagates errors (matching the previous fail-fast behaviour).
 * Errors from later runs are logged and do not tear down the effect, which is
 * the contract the existing tests and store rely on.
 */
export function effect(fn: () => Cleanup, scope?: Node): () => void {
  let firstRun = true;

  const wrapped = () => {
    try {
      return fn();
    } catch (error) {
      if (firstRun) throw error;
      console.error("Error running effect:", error);
      return undefined;
    } finally {
      firstRun = false;
    }
  };

  const node = createWatcher(wrapped, true);
  try {
    startWatcher(node);
  } catch (error) {
    try {
      stopWatcher(node);
    } catch {
      // Preserve the original error.
    }
    throw error;
  }

  const dispose = () => {
    unregisterScopeCleanup();
    stopWatcher(node);
  };
  let unregisterScopeCleanup = () => {};
  (dispose as unknown as Record<symbol, unknown>)[Symbol.dispose] = dispose;
  if (scope) {
    unregisterScopeCleanup = registerNodeCleanup(scope, dispose);
  }
  return dispose;
}
