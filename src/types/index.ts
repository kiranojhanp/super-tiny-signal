// ──────────────────────────────────────────────────────────────
// Type Definitions & Interfaces
// ──────────────────────────────────────────────────────────────

export type EqualsFn<T> = (a: T, b: T) => boolean;

export type Getter<T> = () => T;
export type Setter<T> = (next: T | ((prev: T) => T)) => void;
export type SignalTuple<T> = [Getter<T>, Setter<T>];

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
 * A function type to update the state.
 */
export type SetState<T> = (
  partial: Partial<T> | ((prevState: T) => Partial<T>)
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

export type Store<T> = T & {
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
