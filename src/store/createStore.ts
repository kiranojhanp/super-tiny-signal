import { effect, scheduleEffect } from "../core/effect.js";
import { Signal, isSignal } from "../core/signal.js";
import { deepEqual } from "../utils/equality.js";
import { HYDRATED_SIGNAL, PERSIST_API, SET_STATE_OVERRIDE } from "./internal.js";

import type {
  CreateStoreConfig,
  PersistApi,
  SetState,
  Store,
  StoreSubscribe,
} from "../types/index.js";
export function createStore<T extends Record<string, unknown>>(
  initializer: (set: SetState<T>, get: () => T) => T,
  config: CreateStoreConfig<T> = {}
): Store<T> {
  let store: Store<T>;

  // Subscribers that get notified when state changes.
  const subscribers = new Set<(state: T, previousState: T) => void>();
  let previousState: T;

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
    const EXCLUDED_KEYS = new Set(['getState', 'getInitialState', 'setState', 'subscribe']);
    return Object.fromEntries(
      Object.entries(store)
        .filter(([key]) => !EXCLUDED_KEYS.has(key))
        .map(([key, prop]) => [
          key,
          isSignal(prop) ? prop.value : prop,
        ])
    ) as T;
  };

  // Batched notification handling.
  let pendingNotification = false;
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

  function scheduleNotify() {
    if (!pendingNotification) {
      pendingNotification = true;
      scheduleEffect(() => {
        pendingNotification = false;
        notifySubscribers();
      });
    }
  }

  /**
   * Updates the state.
   *
   * Accepts either a partial state object or an updater function.
   * Only updates signal-wrapped properties. Functions and methods cannot be updated.
   */
  const set: SetState<T> = (partialUpdate) => {
    const currentState = getState();
    const update =
      typeof partialUpdate === "function"
        ? partialUpdate(currentState)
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

  // Subscribe to all signal changes to trigger subscriber notifications
  for (const [key, prop] of Object.entries(store)) {
    if (isSignal(prop)) {
      let isFirst = true;
      // Create an effect that watches this signal and schedules notifications
      effect(() => {
        prop.value; // Read the value to track dependency
        // Skip the initial run (effects run immediately)
        if (isFirst) {
          isFirst = false;
          return;
        }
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
