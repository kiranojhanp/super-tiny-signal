import { effect, scheduleEffect } from "../core/effect.js";
import { Signal, addSignalWriteListener, isSignal } from "../core/signal.js";
import { deepEqual } from "../utils/equality.js";
import { HYDRATED_SIGNAL, PERSIST_API, SET_STATE_OVERRIDE } from "./internal.js";

import type {
  CreateStoreConfig,
  PersistApi,
  SetState,
  Store,
  StoreInitializer,
  StoreSubscribe,
} from "../types/index.js";

const EXCLUDED_KEYS = new Set([
  "getState",
  "getInitialState",
  "setState",
  "subscribe",
]);

export function createStore<T extends Record<string, unknown>>(
  initializer: StoreInitializer<T>,
  config?: CreateStoreConfig<T>
): Store<T>;
export function createStore<T extends Record<string, unknown>>(): (
  initializer: StoreInitializer<T>,
  config?: CreateStoreConfig<T>
) => Store<T>;
export function createStore<T extends Record<string, unknown>>(
  initializer?: StoreInitializer<T>,
  config: CreateStoreConfig<T> = {}
):
  | Store<T>
  | ((
      initializer: StoreInitializer<T>,
      config?: CreateStoreConfig<T>
    ) => Store<T>) {
  if (initializer === undefined) {
    return (init, cfg = {}) => buildStore(init, cfg);
  }

  return buildStore(initializer, config);
}

function buildStore<T extends Record<string, unknown>>(
  initializer: StoreInitializer<T>,
  config: CreateStoreConfig<T>
): Store<T> {
  let store: Store<T>;

  // Subscribers that get notified when state changes.
  const subscribers = new Set<(state: T, previousState: T) => void>();
  let previousState: T;

  // The snapshot is cached until a write bumps the version. `getState()` is on
  // hot paths (React snapshots, selectors, persisted saves), so allocating a
  // fresh object per call was measurable overhead.
  let stateVersion = 0;
  let snapshotVersion = -1;
  let snapshot: T | null = null;
  const pendingChanges = new Map<string, unknown>();

  const markChanged = (key: string, value: unknown): void => {
    stateVersion++;
    pendingChanges.set(key, value);
  };

  /**
   * Returns a plain state object by unwrapping signals.
   * Excludes utility methods (getState, setState, subscribe).
   */
  const getState = (): T => {
    if (!store) {
      throw new Error(
        "get() and set() cannot be called while the store is being initialized. " +
        "Call them from inside actions instead."
      );
    }

    if (snapshot === null) {
      snapshot = Object.fromEntries(
        Object.entries(store)
          .filter(([key]) => !EXCLUDED_KEYS.has(key))
          .map(([key, prop]) => [
            key,
            isSignal(prop) ? prop.value : prop,
          ])
      ) as T;
      snapshotVersion = stateVersion;
      pendingChanges.clear();
      return snapshot;
    }

    if (snapshotVersion !== stateVersion) {
      // Incremental update: copy the previous snapshot and apply only the keys
      // that changed since the last read. This avoids unwrapping every signal
      // on large stores for every notification.
      const next = { ...snapshot } as Record<string, unknown>;
      for (const [key, value] of pendingChanges) next[key] = value;
      pendingChanges.clear();
      snapshot = next as T;
      snapshotVersion = stateVersion;
    }

    return snapshot;
  };

  // Coalesce writes into one microtask notification. The snapshot is updated
  // incrementally when the notification (or an explicit getState call) reads it.
  let pendingNotification = false;
  let notifying = false;

  function notifySubscribers() {
    const currentState = getState();
    subscribers.forEach((listener) => {
      try {
        listener(currentState, previousState);
      } catch (error) {
        if (config.onSubscriberError) {
          config.onSubscriberError(error, listener);
        } else {
          console.error("Error in store subscriber:", error);
        }
      }
    });
    previousState = currentState;
  }

  function flushNotification() {
    if (notifying || !pendingNotification) return;
    pendingNotification = false;
    notifying = true;
    try {
      notifySubscribers();
    } finally {
      notifying = false;
    }
  }

  function scheduleNotify() {
    if (pendingNotification) return;
    pendingNotification = true;
    scheduleEffect(flushNotification);
  }

  /**
   * Updates the state.
   *
   * Accepts either a partial state object or an updater function.
   * Only updates signal-wrapped properties. Functions and methods cannot be updated.
   */
  const set: SetState<T> = (partialUpdate) => {
    const update =
      typeof partialUpdate === "function"
        ? partialUpdate(getState())
        : partialUpdate;

    if (update == null || typeof update !== "object") return;

    // Validate every key before mutating anything. This keeps a rejected
    // update atomic (persisted data can contain method-shaped keys).
    const pending: Array<{ signal: Signal<unknown>; value: unknown }> = [];
    for (const key of Object.keys(update)) {
      const newValue = (update as Record<string, unknown>)[key];

      if (!Object.prototype.hasOwnProperty.call(store, key)) {
        console.warn(`Store property "${key}" does not exist.`);
        continue;
      }

      const prop = store[key];
      if (isSignal(prop)) {
        // Choose the equality check based on config.
        const equalityCheck = config.deepEquality ? deepEqual : Object.is;

        // Update only if the value has really changed.
        if (!equalityCheck(prop.value, newValue)) {
          pending.push({ signal: prop as Signal<unknown>, value: newValue });
        }
      } else if (typeof prop === "function") {
        // Spreading the previous state (`{ ...state, count: 1 }`) carries the
        // store's own methods along unchanged; that is not an update.
        if (newValue === prop) continue;
        // Attempting to replace a function/method - this is not allowed
        throw new Error(
          `Cannot update function property "${key}". Store methods are immutable.`
        );
      } else {
        // This shouldn't happen with proper initialization, but handle it gracefully
        throw new Error(
          `Cannot update property "${key}": not a signal. This indicates a store initialization error.`
        );
      }
    }

    for (const item of pending) {
      item.signal.value = item.value as never;
    }

    // Don't wake subscribers for a no-op update.
    if (pending.length > 0) scheduleNotify();
  };

  // Reserved property names that cannot be used in store state
  const RESERVED_PROPERTIES = new Set([
    "getState",
    "getInitialState",
    "setState",
    "subscribe",
  ]);

  // Initialize state using the initializer.
  // Non-function properties are wrapped in signals.
  const initialState = initializer(set, getState);
  
  // Validate property names
  for (const key of Object.keys(initialState)) {
    if (RESERVED_PROPERTIES.has(key)) {
      throw new Error(
        `Cannot use reserved property name "${key}" in store state. ` +
        `Reserved names are: ${Array.from(RESERVED_PROPERTIES).join(', ')}`
      );
    }
  }
  
  store = Object.fromEntries(
    Object.entries(initialState).map(([key, value]) => [
      key,
      typeof value === "function"
        ? value
        : isSignal(value)
          ? value
          : new Signal(value),
    ])
  ) as Store<T>;

  // Watch every state field for writes. Signal fields use a cheap immediate
  // write listener (no graph node); computed fields still need an effect because
  // their value changes are derived from other signals.
  for (const [key, prop] of Object.entries(store)) {
    if (prop instanceof Signal) {
      addSignalWriteListener(prop, () => {
        markChanged(key, prop.peek());
        scheduleNotify();
      });
    } else if (isSignal(prop)) {
      let isFirst = true;
      effect(() => {
        const value = prop.value; // Read the value to track dependency
        // Skip the initial run (effects run immediately)
        if (isFirst) {
          isFirst = false;
          return;
        }
        markChanged(key, value);
        scheduleNotify();
      });
    }
  }
  // Snapshot the initial state before utility methods are attached.
  const initialSnapshot = getState();
  previousState = initialSnapshot;

  // Augment the store with utility methods.
  // Middleware (e.g. persist) can supply a wrapped setter so that external
  // `store.setState(...)` calls go through it as well.
  const setStateOverride = (
    initialState as { [SET_STATE_OVERRIDE]?: SetState<T> }
  )[SET_STATE_OVERRIDE];
  const hydratedSignal = (
    initialState as { [HYDRATED_SIGNAL]?: Store<T>["hydrated"] }
  )[HYDRATED_SIGNAL];
  const persistApi = (
    initialState as { [PERSIST_API]?: PersistApi<T> }
  )[PERSIST_API];

  const rawSubscribe = (listener: (state: T, previousState: T) => void) => {
    subscribers.add(listener);
    return () => {
      subscribers.delete(listener);
    };
  };

  const subscribe = ((
    first: unknown,
    second?: unknown,
    options?: {
      equalityFn?: (a: unknown, b: unknown) => boolean;
      fireImmediately?: boolean;
    }
  ) => {
    if (typeof second === "function") {
      const selector = first as (state: T) => unknown;
      const listener = second as (next: unknown, previous: unknown) => void;
      const equalityFn = options?.equalityFn ?? Object.is;
      let currentSlice = selector(getState());

      if (options?.fireImmediately) listener(currentSlice, currentSlice);

      return rawSubscribe((state) => {
        const nextSlice = selector(state);
        if (!equalityFn(currentSlice, nextSlice)) {
          const previousSlice = currentSlice;
          currentSlice = nextSlice;
          listener(nextSlice, previousSlice);
        }
      });
    }

    return rawSubscribe(first as (state: T, previousState: T) => void);
  }) as StoreSubscribe<T>;

  Object.assign(store, {
    getState,
    getInitialState: () => initialSnapshot,
    setState: setStateOverride ?? set,
    subscribe,
  });

  if (hydratedSignal !== undefined) {
    Object.defineProperty(store, "hydrated", {
      value: hydratedSignal,
      enumerable: false,
    });
  }
  if (persistApi !== undefined) {
    Object.defineProperty(store, "persist", {
      value: persistApi,
      enumerable: false,
    });
  }

  // Freeze the store to prevent accidental mutations.
  Object.freeze(store);

  return store;
}
