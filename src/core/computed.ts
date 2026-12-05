import type { EqualsFn } from "../types/index.js";
import { NodeFlag } from "./reactive/graph.js";
import { createReactiveNode } from "./reactive/graph.js";
import { peekValue, readValue, trackSignal } from "./reactive/engine.js";
import { effect, untracked } from "./effect.js";

const COMPUTED_BRAND = Symbol.for("super-tiny-signal");
const MAX_EVALUATION_DEPTH = 1024;
let evaluationDepth = 0;

function enterEvaluation(): void {
  if (evaluationDepth >= MAX_EVALUATION_DEPTH) {
    throw new Error(
      `Computed evaluation depth exceeded (${MAX_EVALUATION_DEPTH}). ` +
        "Use a flatter dependency graph."
    );
  }
  evaluationDepth++;
}

function exitEvaluation(): void {
  evaluationDepth--;
}

export interface ComputedOptions<T> {
  eager?: boolean;
  equals?: EqualsFn<T>;
}

/**
 * A lazily evaluated, read-only signal backed by the reactive engine.
 *
 * `.value` is the hot path. `derived()` provides the historical callable form.
 */
export class Computed<T> {
  /** @internal */
  _node: ReturnType<typeof createReactiveNode>;
  private _eagerDispose?: () => void;

  /** Brand used to identify this library's computed values. */
  declare readonly brand: typeof COMPUTED_BRAND;

  constructor(fn: () => T, options?: ComputedOptions<T>) {
    const equals = options?.equals;
    const compute = equals
      ? (previous: unknown) => {
          const next = fn();
          if (previous === undefined) return next;
          try {
            return equals(previous as T, next) ? previous : next;
          } catch {
            // A broken equality function must not break the graph.
            return next;
          }
        }
      : () => fn();

    this._node = createReactiveNode(compute, undefined, NodeFlag.Dirty);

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

  dispose(): void {
    this._eagerDispose?.();
    this._eagerDispose = undefined;
  }
}

export type ComputedSignal<T> = Computed<T>;

// Shared prototype brand.
(Computed.prototype as unknown as { brand: symbol }).brand = COMPUTED_BRAND;

/**
 * Create a computed signal.
 */
export function computed<T>(
  computeFn: () => T,
  options?: ComputedOptions<T>
): Computed<T> {
  return new Computed(computeFn, options);
}

/**
 * Historical callable helper: `const doubled = derived(() => count() * 2)`.
 */
export function derived<T>(
  computeFn: () => T,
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
