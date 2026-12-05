import type { EqualsFn, ReadonlySignal } from "../types/index.js";
import { ReactiveError } from "./errors.js";
import { NodeFlag } from "./reactive/graph.js";
import { createReactiveNode } from "./reactive/graph.js";
import {
  detachComputed,
  peekValue,
  readValue,
  trackSignal,
  triggerNode,
} from "./reactive/engine.js";
import { flushQueue } from "./reactive/scheduler.js";
import { effect, untracked } from "./effect.js";

const COMPUTED_BRAND = Symbol.for("super-tiny-signal");
const COMPUTED_MARK = Symbol.for("super-tiny-signal/computed");
const MAX_EVALUATION_DEPTH = 1024;
let evaluationDepth = 0;

function enterEvaluation(): void {
  if (evaluationDepth >= MAX_EVALUATION_DEPTH) {
    throw new ReactiveError(
      "EVALUATION_DEPTH",
      `Computed evaluation depth exceeded (${MAX_EVALUATION_DEPTH}).`
    );
  }
  evaluationDepth++;
}

function exitEvaluation(): void {
  evaluationDepth--;
}

export type ComputedFn<T> = (previous?: T) => T;

export interface ComputedOptions<T> {
  eager?: boolean;
  equals?: EqualsFn<T>;
  /** Called when the computed loses its last observer. */
  unobserved?: () => void;
}

/**
 * A lazily evaluated, read-only signal backed by the reactive engine.
 *
 * `.value` is the hot path. `derived()` provides the historical callable form.
 */
export class Computed<T> implements ReadonlySignal<T> {
  /** @internal */
  _node: ReturnType<typeof createReactiveNode>;
  private _eagerDispose?: () => void;

  /** Brand used to identify this library's computed values. */
  declare readonly brand: typeof COMPUTED_BRAND;

  constructor(fn: ComputedFn<T>, options?: ComputedOptions<T>) {
    const equals = options?.equals;
    let hasValue = false;
    const compute = equals
      ? (previous: unknown) => {
          const next = fn(previous as T | undefined);
          if (!hasValue) {
            hasValue = true;
            return next;
          }
          try {
            return equals(previous as T, next) ? previous : next;
          } catch {
            // A broken equality function must not break the graph.
            return next;
          }
        }
      : (previous: unknown) => fn(previous as T | undefined);

    this._node = createReactiveNode(compute, undefined, NodeFlag.Dirty);
    if (options?.unobserved !== undefined) {
      this._node.onUnwatched = options.unobserved;
    }

    if (options?.eager) {
      // A hidden subscriber keeps the computed hot. The kernel is otherwise
      // lazy, which is the desired default.
      this._eagerDispose = effect(() => {
        void this.value;
      });
    }
  }

  get value(): T {
    enterEvaluation();
    try {
      try {
        return readValue(this._node) as T;
      } catch (error) {
        // The kernel pulls before it tracks. If the pull threw, attach the
        // dependency explicitly so a later input change can retry and recover.
        trackSignal(this._node);
        throw error;
      }
    } finally {
      exitEvaluation();
    }
  }

  set value(_: T) {
    throw new Error("Cannot set value of a computed signal");
  }

  peek(): T {
    enterEvaluation();
    try {
      return peekValue(this._node) as T;
    } finally {
      exitEvaluation();
    }
  }

  /**
   * Force the computed to re-evaluate even if its inputs did not change.
   * Observers rerun only when the recomputed value differs.
   */
  refresh(): void {
    triggerNode(this._node);
    flushQueue();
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

  /**
   * Stop eager observation, and release the computed's sources when nothing
   * else observes it. The cached value is kept; a later read recomputes.
   */
  dispose(): void {
    this._eagerDispose?.();
    this._eagerDispose = undefined;
    detachComputed(this._node);
  }
}

export type ComputedSignal<T> = Computed<T>;

/**
 * Identify a computed value, including one created by another copy of the
 * library. `isSignal()` intentionally also returns true for computeds because
 * both are readable; use this guard when the distinction matters.
 */
export function isComputed(value: unknown): value is Computed<unknown> {
  if (typeof value !== "object" || value === null) return false;
  return (
    value instanceof Computed ||
    (value as { [COMPUTED_MARK]?: unknown })[COMPUTED_MARK] === true
  );
}

// Shared prototype brand.
(Computed.prototype as unknown as { brand: symbol }).brand = COMPUTED_BRAND;
(Computed.prototype as unknown as { [COMPUTED_MARK]: boolean })[COMPUTED_MARK] =
  true;

/**
 * Create a computed signal.
 */
export function computed<T>(
  computeFn: ComputedFn<T>,
  options?: ComputedOptions<T>
): Computed<T> {
  return new Computed(computeFn, options);
}

/**
 * Historical callable helper: `const doubled = derived(() => count() * 2)`.
 */
export function derived<T>(
  computeFn: ComputedFn<T>,
  options?: ComputedOptions<T>
): () => T {
  const memo = computed(computeFn, options);
  return () => memo.value;
}

/**
 * Read a signal, computed, or getter into a promise. Useful with React 19's
 * `use()` for a one-shot read. For live updates use the React hooks instead.
 */
export function toPromise<T>(
  source: { value: T } | (() => T)
): Promise<T> {
  try {
    return Promise.resolve(
      typeof source === "function" ? source() : source.value
    );
  } catch (error) {
    return Promise.reject(error);
  }
}
