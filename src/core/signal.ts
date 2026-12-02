import type { EqualsFn, Getter, Setter } from "../types/index.js";
import { createReactiveNode } from "./reactive/graph.js";
import { readValue, writeValue, peekValue } from "./reactive/engine.js";
import { drainQueue, batchDepth, queueSize } from "./reactive/scheduler.js";
import { effect, handleEffectError, untracked } from "./effect.js";

const BRAND = Symbol.for("super-tiny-signal");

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
      if (writeValue(this._node, newValue) && queueSize !== 0 && batchDepth === 0) {
        drainQueue();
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
    return effect(() => {
      const value = this.value;
      untracked(() => listener(value));
    });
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
