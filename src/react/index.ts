import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { ReactNode } from "react";

import {
  signal as createSignal,
  type Signal,
} from "../core/signal.js";
import {
  computed as createComputed,
  type Computed,
  type ComputedOptions,
} from "../core/computed.js";
import {
  asyncComputed,
  type AsyncComputed,
  type AsyncComputedOptions,
} from "../core/asyncComputed.js";
import { effect } from "../core/effect.js";
import { createStore } from "../store/createStore.js";
import { shallow } from "../utils/shallow.js";
import type {
  AbortSignalLike,
  EqualsFn,
  HydrationSignal,
  ReadonlySignal,
  SetState,
  Store,
} from "../types/index.js";

type Readable<T> = ReadonlySignal<T> | (() => T);

const StoreContext = createContext<Store<unknown> | undefined>(undefined);

let defaultStore: Store<unknown> | undefined;
let renderStarted = false;
let warnedAboutDefaultStore = false;

function isDevelopment(): boolean {
  const env = (
    globalThis as {
      process?: { env?: Record<string, string | undefined> };
    }
  ).process?.env;
  return env?.NODE_ENV !== "production";
}

function isServerContext(): boolean {
  return typeof window === "undefined";
}

function markRenderStarted(): void {
  renderStarted = true;
}

/** The store used by hooks when no Provider/store is supplied. */
export function getDefaultStore<T = unknown>(): Store<T> {
  if (!defaultStore) defaultStore = createStore(() => ({})) as Store<unknown>;
  return defaultStore as Store<T>;
}

/** Replace the process-wide default store (mainly for tests/SSR bootstrapping). */
export function setDefaultStore<T>(store: Store<T>): void {
  if (
    isServerContext() &&
    isDevelopment() &&
    renderStarted &&
    !warnedAboutDefaultStore
  ) {
    warnedAboutDefaultStore = true;
    console.warn(
      "[super-tiny-signal] setDefaultStore() was called after server rendering " +
        "began. The default store is process-wide and can leak state between " +
        "requests. Use <Provider store={...}> or pass an explicit store to hooks " +
        "for SSR."
    );
  }
  defaultStore = store as Store<unknown>;
}

export function useStore<T = unknown>(options?: { store?: Store<T> }): Store<T> {
  markRenderStarted();
  const fromContext = useContext(StoreContext) as Store<T> | undefined;
  return options?.store ?? fromContext ?? getDefaultStore<T>();
}

/**
 * Provide a store to descendants. If no store is supplied, an empty store is
 * created once for this Provider.
 */
export function Provider<T>({
  store,
  children,
}: {
  store?: Store<T>;
  children?: ReactNode;
}) {
  markRenderStarted();
  const fallback = useRef<Store<T> | null>(null);
  if (fallback.current === null) {
    fallback.current = createStore(() => ({})) as Store<T>;
  }
  const value = store ?? fallback.current;
  return createElement(
    StoreContext.Provider,
    { value: value as Store<unknown> },
    children
  );
}

export const SignalProvider = Provider;

function readReadable<T>(source: Readable<T>): T {
  return typeof source === "function" ? source() : source.value;
}

/**
 * Read a signal, computed, or getter and re-render when its value changes.
 *
 * Uses a cached observation effect and `useSyncExternalStore`, so concurrent
 * renders never see a torn value.
 */
export function useSignalValue<T>(source: Readable<T>): T {
  const read = useMemo(() => () => readReadable(source), [source]);
  const getSnapshot = useCallback(() => read(), [read]);
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      let first = true;
      let last = read();
      return effect(() => {
        const next = read();
        if (first) {
          first = false;
          return;
        }
        if (!Object.is(last, next)) {
          last = next;
          onStoreChange();
        }
      });
    },
    [read]
  );
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** Create a signal that is stable for the component lifetime. */
export function useSignal<T>(
  initial: T,
  options?: EqualsFn<T> | { equals?: EqualsFn<T>; name?: string }
): Signal<T> {
  const ref = useRef<Signal<T> | null>(null);
  if (ref.current === null) ref.current = createSignal(initial, options);
  return ref.current;
}

/** Create a computed signal that is stable for the component lifetime. */
export function useComputed<T>(
  compute: () => T,
  options?: ComputedOptions<T>
): Computed<T> {
  const computeRef = useRef(compute);
  computeRef.current = compute;
  const ref = useRef<Computed<T> | null>(null);
  if (ref.current === null) {
    ref.current = createComputed(() => computeRef.current(), options);
  }
  return ref.current;
}

/** Convenience: `useSignalValue(useComputed(compute))`. */
export function useComputedValue<T>(
  compute: () => T,
  options?: ComputedOptions<T>
): T {
  return useSignalValue(useComputed(compute, options));
}

export interface UseAsyncComputedResult<T> {
  value: T | undefined;
  pending: boolean;
  error: unknown;
  refresh: () => void;
}

/**
 * Run an async computation for the component lifetime. It starts after mount,
 * tracks signals read before the first `await`, aborts on unmount, and exposes
 * the retained last-success value plus pending/error state.
 */
export function useAsyncComputed<T>(
  fn: (signal: AbortSignalLike) => T | PromiseLike<T>,
  options?: AsyncComputedOptions<T>
): UseAsyncComputedResult<T> {
  const fnRef = useLatest(fn);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const asyncRef = useRef<AsyncComputed<T> | null>(null);
  const [snapshot, setSnapshot] = useState(() => ({
    value: options?.initialValue,
    pending: false,
    error: undefined as unknown,
  }));

  useEffect(() => {
    const asyncValue = asyncComputed(
      (signal) => fnRef.current(signal),
      optionsRef.current
    );
    asyncRef.current = asyncValue;

    const stop = effect(() => {
      const value = asyncValue.value;
      const pending = asyncValue.pending.value;
      const error = asyncValue.error.value;
      setSnapshot((previous) =>
        Object.is(previous.value, value) &&
        previous.pending === pending &&
        Object.is(previous.error, error)
          ? previous
          : { value, pending, error }
      );
    });

    return () => {
      stop();
      asyncValue.dispose();
      if (asyncRef.current === asyncValue) asyncRef.current = null;
    };
  }, []);

  const refresh = useCallback(() => {
    asyncRef.current?.refresh();
  }, []);

  return { ...snapshot, refresh };
}

/** Stable setter for a signal. Accepts a value or an updater. */
export function useSetSignal<T>(source: Signal<T>) {
  return useCallback(
    (next: T | ((previous: T) => T)) => {
      source.value =
        typeof next === "function"
          ? (next as (previous: T) => T)(source.peek())
          : next;
    },
    [source]
  );
}

/** `[value, setValue]` for a signal. */
export function useSignalState<T>(
  source: Signal<T>
): [T, (next: T | ((previous: T) => T)) => void] {
  return [useSignalValue(source), useSetSignal(source)];
}

/**
 * Run a reactive effect for the component lifetime. The effect starts after
 * mount, tracks signals read inside `fn`, and is disposed on unmount.
 */
export function useSignalEffect(fn: () => void | (() => void)): void {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => {
    return effect(() => fnRef.current());
  }, []);
}

function useLatest<T>(value: T): { current: T } {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

/**
 * Read a store and re-render when it changes. The snapshot is cached because
 * `store.getState()` allocates a fresh object on every call.
 */
const hydrationPromises = new WeakMap<object, Promise<void>>();

function getHydrationPromise(hydration: HydrationSignal): Promise<void> {
  let promise = hydrationPromises.get(hydration as object);
  if (!promise) {
    promise = new Promise<void>((resolve) => {
      const stop = effect(() => {
        if (hydration.value) {
          stop();
          resolve();
        }
      });
    });
    hydrationPromises.set(hydration as object, promise);
  }
  return promise;
}

/** True when the store has no async hydration or hydration completed. */
export function useStoreHydration<T>(store?: Store<T>): boolean {
  const resolved = useStore(store ? { store } : undefined);
  const hydration = resolved.hydrated;
  if (!hydration) return true;
  return useSignalValue(hydration as unknown as Signal<boolean>);
}

export function useStoreValue<T>(
  store?: Store<T>,
  options?: { suspend?: boolean }
): T {
  const resolved = useStore(store ? { store } : undefined);
  const cache = useRef<{ store: Store<T>; snapshot: T } | null>(null);
  if (cache.current === null || cache.current.store !== resolved) {
    cache.current = { store: resolved, snapshot: resolved.getState() };
  }

  const getSnapshot = useCallback(() => {
    return cache.current!.snapshot;
  }, [resolved]);

  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      // Refresh in case the store changed while this component was unmounted.
      cache.current!.snapshot = resolved.getState();
      return resolved.subscribe((state) => {
        cache.current!.snapshot = state;
        onStoreChange();
      });
    },
    [resolved]
  );

  const value = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  if (
    options?.suspend &&
    resolved.hydrated &&
    !resolved.hydrated.value &&
    typeof window !== "undefined"
  ) {
    throw getHydrationPromise(resolved.hydrated);
  }

  return value;
}

/** Stable store setter. */
export function useSetState<T>(store?: Store<T>): SetState<T> {
  const resolved = useStore(store ? { store } : undefined);
  return useCallback(
    (partial) => {
      resolved.setState(partial);
    },
    [resolved]
  );
}

/** `[state, setState]` for a store. */
export function useStoreState<T>(
  store?: Store<T>
): [T, SetState<T>] {
  const resolved = useStore(store ? { store } : undefined);
  return [useStoreValue(resolved), useSetState(resolved)];
}

/**
 * Subscribe to a derived slice of store state. The component only re-renders
 * when `equals(previous, next)` is false.
 */
/** Memoize a selector result with shallow equality. */
export function useShallow<S, U>(selector: (state: S) => U): (state: S) => U {
  const previous = useRef<U | undefined>(undefined);
  return (state: S) => {
    const next = selector(state);
    if (shallow(previous.current, next)) return previous.current as U;
    previous.current = next;
    return next;
  };
}

export function useStoreSelector<T, S>(
  selector: (state: T) => S,
  store?: Store<T>,
  equals: (a: S, b: S) => boolean = Object.is
): S {
  const resolved = useStore(store ? { store } : undefined);
  const selectorRef = useLatest(selector);
  const equalsRef = useLatest(equals);
  const cache = useRef<{
    store: Store<T>;
    state: T;
    selected: S;
    selector: (state: T) => S;
  } | null>(null);

  // The selector runs only when the store snapshot or selector actually
  // changes. Equality keeps the previous selected reference, so React bails out
  // of re-rendering on unrelated updates. Subscribers just wake the component;
  // useSyncExternalStore re-checks this snapshot after the notification.
  const readSelected = useCallback((): S => {
    const state = resolved.getState();
    const current = cache.current;
    const selectorFn = selectorRef.current;

    if (
      current !== null &&
      current.store === resolved &&
      current.state === state &&
      current.selector === selectorFn
    ) {
      return current.selected;
    }

    const next = selectorFn(state);
    const selected =
      current !== null &&
      current.store === resolved &&
      equalsRef.current(current.selected, next)
        ? current.selected
        : next;

    cache.current = {
      store: resolved,
      state,
      selected,
      selector: selectorFn,
    };
    return selected;
  }, [resolved]);

  const getSnapshot = useCallback((): S => {
    // Default equality: let React's own Object.is comparison do the work,
    // exactly like Zustand. The cached/equality path is only needed when the
    // caller supplied a custom comparator.
    if (equalsRef.current === Object.is) {
      return selectorRef.current(resolved.getState());
    }
    return readSelected();
  }, [resolved, readSelected]);

  return useSyncExternalStore(resolved.subscribe, getSnapshot, getSnapshot);
}

/** Stable imperative callback with `get`/`set` access to a store. */
export function useStoreCallback<T, Result, Args extends unknown[]>(
  callback: (get: () => T, set: SetState<T>, ...args: Args) => Result,
  store?: Store<T>
): (...args: Args) => Result {
  const resolved = useStore(store ? { store } : undefined);
  return useCallback(
    (...args: Args) =>
      callback(() => resolved.getState(), resolved.setState, ...args),
    [resolved, callback]
  );
}

/** Stable imperative callback with `get`/`set` access to a signal. */
export function useSignalCallback<T, Result, Args extends unknown[]>(
  source: Signal<T>,
  callback: (
    get: () => T,
    set: (next: T | ((previous: T) => T)) => void,
    ...args: Args
  ) => Result
): (...args: Args) => Result {
  return useCallback(
    (...args: Args) =>
      callback(
        () => source.value,
        (next) => {
          source.value =
            typeof next === "function"
              ? (next as (previous: T) => T)(source.peek())
              : next;
        },
        ...args
      ),
    [source, callback]
  );
}

const hydratedStores = new WeakSet<Store<unknown>>();

/**
 * Apply an initial/hydrated state to a store once per store instance.
 * Useful for SSR and for seeding stores from server data.
 */
export function useHydrateStore<T>(
  state: Partial<T>,
  store?: Store<T>,
  options?: { dangerouslyForceHydrate?: boolean }
): void {
  const resolved = useStore(store ? { store } : undefined);
  const key = resolved as unknown as Store<unknown>;
  if (options?.dangerouslyForceHydrate || !hydratedStores.has(key)) {
    hydratedStores.add(key);
    resolved.setState(state);
  }
}
