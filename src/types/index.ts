// ──────────────────────────────────────────────────────────────
// Type Definitions & Interfaces
// ──────────────────────────────────────────────────────────────

import type { Signal } from "../core/signal.js";

export type EqualsFn<T> = (a: T, b: T) => boolean;

/**
 * The slice of `AbortSignal` the async primitives use. Kept structural so the
 * core entry does not require the DOM lib or Node types in consumer projects.
 */
export interface AbortSignalLike {
  readonly aborted: boolean;
  readonly reason?: unknown;
  addEventListener(
    type: "abort",
    listener: () => void,
    options?: { once?: boolean }
  ): void;
  removeEventListener(type: "abort", listener: () => void): void;
}

export type Getter<T> = () => T;
export type Setter<T> = (next: T | ((prev: T) => T)) => void;
export type SignalTuple<T> = [Getter<T>, Setter<T>];

/**
 * A readable reactive value: a signal, a computed, or any compatible object.
 *
 * This is the shape store fields and React hooks accept. A writable `Signal<T>`
 * is assignable to `ReadonlySignal<T>`, but a `Computed<T>` is only readable.
 */
export interface ReadonlySignal<T> {
  readonly value: T;
  peek(): T;
  subscribe(listener: (value: T) => void): () => void;
}

/**
 * A reactive effect that can be disposed.
 */
export interface ReactiveEffect {
  (): void;
  disposed?: boolean;
  dependencies?: Set<DependencyNode>;
}

export interface DependencyNode {
  removeEffect(effect: ReactiveEffect): void;
}

/**
 * An internal type for our effect runner that includes dependency tracking.
 */
export type EffectRunner = ReactiveEffect & {
  dependencies: Set<DependencyNode>;
};

/**
 * The data fields of a store state: methods are excluded because they cannot
 * be replaced by `setState`.
 */
export type StateData<T> = {
  [K in keyof T as T[K] extends (...args: never[]) => unknown ? never : K]: T[K];
};

/**
 * A function type to update the state. Only data fields are accepted;
 * replacing a store method is a compile-time error as well as a runtime error.
 */
export type SetState<T> = (
  partial: Partial<StateData<T>> | ((prevState: T) => Partial<StateData<T>>)
) => void;

export type GetState<T> = () => T;

/**
 * The store type
 */
export interface HydrationSignal {
  readonly value: boolean;
  peek(): boolean;
}

export interface StoreSubscribe<T> {
  (listener: (state: T, previousState: T) => void): () => void;
  <U>(
    selector: (state: T) => U,
    listener: (selectedState: U, previousSelectedState: U) => void,
    options?: {
      equalityFn?: (a: U, b: U) => boolean;
      fireImmediately?: boolean;
    }
  ): () => void;
}

/**
 * The runtime field type of a store. Methods and pre-existing signals are
 * preserved; plain values are wrapped in a writable signal.
 */
export type StoreField<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends ReadonlySignal<unknown>
    ? T
    : Signal<T>;

/**
 * The initializer a `createStore` call accepts. `get()` returns plain state,
 * while the returned object may use signals for individual fields.
 */
export type StoreInitializer<T extends Record<string, unknown>> = (
  set: SetState<T>,
  get: () => T
) => T;

export type Store<T> = {
  [K in keyof T]: StoreField<T[K]>;
} & {
  getState: () => T;
  getInitialState: () => T;
  setState: SetState<T>;
  subscribe: StoreSubscribe<T>;
  /** Present when `persist` is applied. */
  readonly persist?: PersistApi<T> | null;
  /** Present when a persistence middleware hydrates asynchronously. */
  readonly hydrated?: HydrationSignal | null;
};

export interface CreateStoreConfig<T> {
  /**
   * When true, performs a deep equality check on signal values.
   * Defaults to false for performance reasons.
   */
  deepEquality?: boolean;
  /**
   * Optional error handler for subscriber errors.
   */
  onSubscriberError?: (
    error: unknown,
    subscriber: (state: T, previousState: T) => void
  ) => void;
}

export interface ComputedOptions<T> {
  eager?: boolean;
  equals?: EqualsFn<T>;
  unobserved?: () => void;
}

/**
 * Subscription callback for state changes.
 */
export type Subscriber<T> = (state: T) => void;

/**
 * Disposal function returned from effects and subscriptions.
 */
export type Dispose = () => void;

export type Cleanup = void | (() => void);

export interface StoreConfig<T> {
  onSubscriberError?: (
    error: unknown,
    subscriber: (state: T, previousState: T) => void
  ) => void;
}

/**
 * An interface that every persistence adapter must implement.
 * Both methods return Promises so that all adapters behave uniformly,
 * even if the underlying storage is synchronous.
 */
export interface StorageAdapter {
  getItem(key: string): Promise<unknown | null>;
  setItem(key: string, value: unknown): Promise<void>;
  removeItem?(key: string): Promise<void>;
}

export interface PersistenceOptions<T = unknown> {
  /** Unique key under which the state is stored */
  name: string;
  /** Storage adapter (localStorage, IndexedDB, etc.) */
  storage: StorageAdapter;
  /** Optional version number for migration support */
  version?: number;
  /** Persist only the selected part of state. */
  partialize?: (state: T) => unknown;
  /** Combine persisted state with the current state. Defaults to a shallow merge. */
  merge?: (persistedState: unknown, currentState: T) => T;
  /** Validate the persisted state before applying it. */
  validate?: (persistedState: unknown) => boolean;
  /** Migrate state loaded from an older version. */
  migrate?: (
    persistedState: unknown,
    version: number
  ) => unknown | PromiseLike<unknown>;
  /** Skip automatic hydration; call store.persist.rehydrate() manually. */
  skipHydration?: boolean;
  /** Called before hydration; the returned callback runs afterwards. */
  onRehydrateStorage?: (
    state: T
  ) => ((state?: T, error?: unknown) => void) | void;
  /** Called when hydration starts. */
  onHydrate?: (state: T) => void;
  /** Called when hydration finishes (success or failure). */
  onFinishHydration?: (state: T) => void;
  /** Callback invoked when hydration completes successfully */
  onHydrated?: (state: T) => void;
  /** Callback invoked when storage operations fail */
  onError?: (error: Error, operation: "load" | "save") => void;
}

export interface PersistApi<T> {
  rehydrate: () => Promise<void>;
  hasHydrated: () => boolean;
  clearStorage: () => Promise<void> | void;
  onHydrate: (listener: (state: T) => void) => () => void;
  onFinishHydration: (listener: (state: T) => void) => () => void;
  getOptions: () => PersistenceOptions<T>;
}

/**
 * Configuration for IndexedDBAdapter.
 */
export interface IndexedDBConfig {
  dbName: string;
  storeName: string;
}
