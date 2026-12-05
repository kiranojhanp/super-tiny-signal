import type { EqualsFn, Getter, Setter } from "../types/index.js";
import { createReactiveNode } from "./reactive/graph.js";
import { readValue, writeValue, peekValue } from "./reactive/engine.js";
import {
  drainQueue,
  batchDepth,
  queueSize,
  registerBatchEndHook,
} from "./reactive/scheduler.js";
import { effect, handleEffectError, untracked } from "./effect.js";

const BRAND = Symbol.for("super-tiny-signal");

type WriteListener = () => void;
type ChangeListener<T> = (value: T) => void;

const pendingListenerSignals = new Set<Signal<unknown>>();
let flushingListeners = false;
// Global guards keep the common "plain signal, no listeners" write path free of
// per-signal bookkeeping. Library-wide state, not per-instance.
let writeListenerCount = 0;
let changeListenerCount = 0;

/**
 * Register a callback that runs immediately after any committed write,
 * including writes made inside a batch. Used by the store to invalidate its
 * cached snapshot without allocating a reactive watcher per key.
 * @internal
 */
export function addSignalWriteListener<T>(
  sig: Signal<T>,
  listener: WriteListener
): () => void {
  const listeners =
    sig._writeListeners ?? (sig._writeListeners = new Set<WriteListener>());
  if (!listeners.has(listener)) {
    listeners.add(listener);
    writeListenerCount++;
  }
  return () => {
    if (listeners.delete(listener)) writeListenerCount--;
    if (listeners.size === 0) sig._writeListeners = null;
  };
}

function addChangeListener<T>(
  sig: Signal<T>,
  listener: (value: T) => void
): () => void {
  const listeners =
    sig._changeListeners ??
    (sig._changeListeners = new Set<ChangeListener<T>>());
  if (!listeners.has(listener)) {
    listeners.add(listener);
    changeListenerCount++;
  }
  return () => {
    if (listeners.delete(listener)) changeListenerCount--;
    if (listeners.size === 0) sig._changeListeners = null;
  };
}

/**
 * Deliver queued signal listener callbacks once per batch. Listener errors are
 * isolated the way effect errors are: logged, not allowed to tear down other
 * listeners or the graph.
 * @internal
 */
export function flushSignalListeners(): void {
  if (flushingListeners || pendingListenerSignals.size === 0) return;

  flushingListeners = true;
  try {
    let iterations = 0;
    while (pendingListenerSignals.size > 0) {
      if (++iterations > 100) {
        pendingListenerSignals.clear();
        throw new Error(
          "Signal listener flush exceeded maximum iterations (100). " +
            "This likely indicates an infinite loop where listeners keep scheduling themselves."
        );
      }
      const signals = Array.from(pendingListenerSignals);
      pendingListenerSignals.clear();

      for (const sig of signals) {
        const listeners = sig._changeListeners;
        if (listeners === null || listeners.size === 0) continue;
        const value = sig.peek();
        // Snapshot so additions during notification wait for the next write,
        // while deletions (unsubscribe) are honored immediately.
        // Iterate the live set: deletions (unsubscribe during notification)
        // are honored immediately, and the budget prevents a listener that
        // keeps adding new listeners from running forever in one pass.
        let budget = listeners.size;
        // One untracked boundary for the whole group instead of one per
        // listener; callback reads must never become dependencies.
        untracked(() => {
          for (const listener of listeners) {
            if (budget-- <= 0) break;
            try {
              listener(value);
            } catch (error) {
              handleEffectError(error);
            }
          }
        });
      }
    }
  } finally {
    flushingListeners = false;
  }
}

registerBatchEndHook(flushSignalListeners);

/**
 * A signal handle.
 *
 * The heavy lifting is done by the reactive engine. This class is a thin,
 * allocation-light adapter that keeps the historical `.value` API, tuple
 * destructuring (`const [get, set] = signal(0)`) and the `Signal` class
 * constructor used by the store.
 */
export class Signal<T> {
  /** @internal */
  _node: ReturnType<typeof createReactiveNode>;
  /** @internal */
  _writeListeners: Set<WriteListener> | null = null;
  /** @internal */
  _changeListeners: Set<ChangeListener<T>> | null = null;
  private _equals?: EqualsFn<T>;

  /** Brand used to identify this library's signals. */
  declare readonly brand: typeof BRAND;
  name?: string;

  constructor(
    initialValue: T,
    options?: EqualsFn<T> | { equals?: EqualsFn<T>; name?: string }
  ) {
    this._node = createReactiveNode(null, initialValue, 0);
    if (typeof options === "function") {
      this._equals = options;
    } else if (options) {
      this._equals = options.equals;
      this.name = options.name;
    }
  }

  get value(): T {
    return readValue(this._node) as T;
  }

  set value(newValue: T) {
    // Only pay for an indirection when a custom equality function was given.
    // The kernel already implements Object.is for the default case.
    if (this._equals !== undefined && this._equals(this.peek(), newValue)) {
      return;
    }
    try {
      if (!writeValue(this._node, newValue)) return;

      if (writeListenerCount !== 0 || changeListenerCount !== 0) {
        const writeListeners = this._writeListeners;
        if (writeListeners !== null) {
          // Direct iteration avoids a per-write array allocation. Store
          // invalidation listeners never mutate this set during notification.
          for (const listener of writeListeners) listener();
        }

        if (this._changeListeners !== null) {
          pendingListenerSignals.add(this as unknown as Signal<unknown>);
        }
      }

      if (batchDepth !== 0 || flushingListeners) return;
      if (queueSize !== 0) {
        drainQueue();
        return;
      }
      if (
        changeListenerCount !== 0 &&
        pendingListenerSignals.size !== 0
      ) {
        flushSignalListeners();
      }
    } catch (error) {
      // The host drains synchronously. Preserve the library's contract:
      // effect/computed failures are reported, cycle guards propagate.
      handleEffectError(error);
    }
  }

  peek(): T {
    return peekValue(this._node) as T;
  }

  subscribe(listener: (value: T) => void): () => void {
    const unsubscribe = addChangeListener(this, listener);
    try {
      // Match the historical effect-based contract: the listener runs once
      // immediately, and its own reads do not become dependencies.
      untracked(() => listener(this.peek()));
    } catch (error) {
      unsubscribe();
      throw error;
    }
    return unsubscribe;
  }

  valueOf(): T {
    return this.value;
  }

  toString(): string {
    return String(this.value);
  }

  toJSON(): T {
    return this.value;
  }

  [Symbol.iterator](): IterableIterator<Getter<T> | Setter<T>> {
    const self = this;
    const tuple: Array<Getter<T> | Setter<T>> = [
      () => self.value,
      (next) => {
        self.value =
          typeof next === "function"
            ? (next as (previous: T) => T)(self.peek())
            : next;
      },
    ];
    return tuple[Symbol.iterator]();
  }
}

export function isSignal(value: unknown): value is Signal<unknown> {
  if (typeof value !== "object" || value === null) {
    return (
      typeof value === "function" &&
      (value as { brand?: unknown }).brand === BRAND
    );
  }
  return (
    value instanceof Signal ||
    (value as { brand?: unknown }).brand === BRAND
  );
}

// Shared prototype brand: no per-instance property.
(Signal.prototype as unknown as { brand: symbol }).brand = BRAND;

/**
 * Helper to create a new signal.
 *
 * The returned object is callable-like compatible with the historical tuple
 * API because it is iterable: `const [count, setCount] = signal(0)`.
 */
export function signal<T>(
  initialValue: T,
  options?: EqualsFn<T> | { equals?: EqualsFn<T>; name?: string }
): Signal<T> {
  return new Signal(initialValue, options);
}
