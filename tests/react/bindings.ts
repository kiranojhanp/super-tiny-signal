import { useMemo, useSyncExternalStore } from "react";

import { effect } from "../../src/core/effect.js";
import type { Getter, Store } from "../../src/types/index.js";

export interface ExternalStoreAdapter<T> {
  subscribe(listener: () => void): () => void;
  getSnapshot(): T;
  readonly listenerCount: number;
  dispose(): void;
}

/**
 * Minimal `useSyncExternalStore` adapter for a signal getter.
 *
 * The underlying reactive effect is reference-counted: it is created when the
 * first listener subscribes and torn down when the last one leaves. The
 * snapshot is cached, as `useSyncExternalStore` requires a stable value.
 */
export function createSignalAdapter<T>(
  get: Getter<T>,
  equals: (a: T, b: T) => boolean = Object.is
): ExternalStoreAdapter<T> {
  let snapshot = get();
  let stop: (() => void) | null = null;
  const listeners = new Set<() => void>();

  const ensureStarted = () => {
    if (stop) return;
    snapshot = get();
    let first = true;
    stop = effect(() => {
      const next = get();
      if (first) {
        first = false;
        return;
      }
      if (!equals(snapshot, next)) {
        snapshot = next;
        for (const listener of Array.from(listeners)) listener();
      }
    });
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      ensureStarted();
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && stop) {
          stop();
          stop = null;
        }
      };
    },
    getSnapshot() {
      return snapshot;
    },
    get listenerCount() {
      return listeners.size;
    },
    dispose() {
      stop?.();
      stop = null;
      listeners.clear();
    },
  };
}

/**
 * Minimal `useSyncExternalStore` adapter for a store.
 *
 * `store.getState()` allocates a fresh object on every call, so the snapshot
 * must be cached and only replaced when the store notifies.
 */
export function createStoreAdapter<T>(store: Store<T>): ExternalStoreAdapter<T> {
  let snapshot = store.getState();
  let stop: (() => void) | null = null;
  const listeners = new Set<() => void>();

  const ensureStarted = () => {
    if (stop) return;
    snapshot = store.getState();
    stop = store.subscribe(() => {
      snapshot = store.getState();
      for (const listener of Array.from(listeners)) listener();
    });
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      ensureStarted();
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && stop) {
          stop();
          stop = null;
        }
      };
    },
    getSnapshot() {
      return snapshot;
    },
    get listenerCount() {
      return listeners.size;
    },
    dispose() {
      stop?.();
      stop = null;
      listeners.clear();
    },
  };
}

export function useExternalStore<T>(adapter: ExternalStoreAdapter<T>): T {
  return useSyncExternalStore(
    adapter.subscribe,
    adapter.getSnapshot,
    adapter.getSnapshot
  );
}

/** Convenience helper that owns the adapter for the component lifetime. */
export function useSignalValue<T>(get: Getter<T>): T {
  const adapter = useMemo(() => createSignalAdapter(get), [get]);
  return useExternalStore(adapter);
}

export function useStoreValue<T>(store: Store<T>): T {
  const adapter = useMemo(() => createStoreAdapter(store), [store]);
  return useExternalStore(adapter);
}
