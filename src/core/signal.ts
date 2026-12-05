import type {
  EqualsFn,
  Getter,
  ReadonlySignal,
  Setter,
} from "../types/index.js";
import { createReactiveNode } from "./reactive/graph.js";
import {
  peekValue,
  readValue,
  triggerNode,
  writeValue,
} from "./reactive/engine.js";
import {
  drainQueue,
  batchDepth,
  queueSize,
  setBatchEndHook,
} from "./reactive/scheduler.js";
import { handleEffectError, untracked } from "./effect.js";
import { ReactiveError } from "./errors.js";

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
  listener: ChangeListener<T>
): () => void {
  const listeners =
    sig._listeners ?? (sig._listeners = new Set<ChangeListener<T>>());
  if (!listeners.has(listener)) {
    listeners.add(listener);
    changeListenerCount++;
  }
  return () => {
    if (listeners.delete(listener)) changeListenerCount--;
    if (listeners.size === 0) sig._listeners = null;
  };
}

function flushSignalListeners(): void {
  if (flushingListeners || pendingListenerSignals.size === 0) return;

  flushingListeners = true;
  let iterations = 0;

  try {
    while (pendingListenerSignals.size !== 0) {
      if (++iterations > 100) {
        pendingListenerSignals.clear();
        throw new ReactiveError(
          "LISTENER_FLUSH",
          "Signal listener flush exceeded 100 iterations."
        );
      }

      const signals = Array.from(pendingListenerSignals);
      pendingListenerSignals.clear();

      for (const sig of signals) {
        const listeners = sig._listeners;
        if (listeners === null) continue;

        const value = sig.peek();
        let budget = listeners.size;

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

setBatchEndHook(flushSignalListeners);

/**
 * A signal handle.
 *
 * The heavy lifting is done by the reactive engine. This class is a thin,
 * allocation-light adapter that keeps the historical `.value` API, tuple
 * destructuring (`const [get, set] = signal(0)`) and the `Signal` class
 * constructor used by the store.
 */
export class Signal<T> implements ReadonlySignal<T> {
  /** @internal */
  _node: ReturnType<typeof createReactiveNode>;
  /** @internal */
  _writeListeners: Set<WriteListener> | null = null;
  /** @internal */
  _listeners: Set<ChangeListener<T>> | null = null;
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
    if (this._equals?.(this.peek(), newValue)) return;
    try {
      if (!writeValue(this._node, newValue)) return;
      this.notifyChange();
    } catch (error) {
      // The host drains synchronously. Preserve the library's contract:
      // effect/computed failures are reported, cycle guards propagate.
      handleEffectError(error);
    }
  }

  private notifyChange(): void {
    if (writeListenerCount !== 0) {
      const writeListeners = this._writeListeners;
      if (writeListeners !== null) {
        // Direct iteration avoids a per-write array allocation. Store
        // invalidation listeners never mutate this set during notification.
        for (const listener of writeListeners) listener();
      }
    }

    if (changeListenerCount !== 0 && this._listeners !== null) {
      pendingListenerSignals.add(this as unknown as Signal<unknown>);
    }

    if (batchDepth !== 0 || flushingListeners) return;
    if (queueSize !== 0) {
      drainQueue();
      return;
    }
    if (changeListenerCount !== 0 && pendingListenerSignals.size !== 0) {
      flushSignalListeners();
    }
  }

  /**
   * Force dependents to observe a change even though `.value` did not change.
   * Useful after mutating an array or object in place.
   */
  trigger(): void {
    try {
      triggerNode(this._node);
      this.notifyChange();
    } catch (error) {
      handleEffectError(error);
    }
  }

  /** Write `updater(current)`. The updater reads the current value untracked. */
  update(updater: (previous: T) => T): void {
    this.value = updater(this.peek());
  }

  peek(): T {
    return peekValue(this._node) as T;
  }

  subscribe(listener: (value: T) => void): () => void {
    const unsubscribe = addChangeListener(this, listener);
    try {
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
