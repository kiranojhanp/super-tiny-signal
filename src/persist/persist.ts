import type {
  GetState,
  PersistenceOptions,
  PersistApi,
  SetState,
} from "../types/index.js";
import {
  HYDRATED_SIGNAL,
  PERSIST_API,
  SET_STATE_OVERRIDE,
} from "../store/internal.js";
import { Signal } from "../core/signal.js";

function normalizeStoredValue(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;

  let parsed: unknown = JSON.parse(raw);
  // Older releases double-encoded the payload. Read them transparently.
  if (typeof parsed === "string") parsed = JSON.parse(parsed);
  return parsed;
}

function envelope(raw: unknown): { state: unknown; version?: number } {
  const parsed = normalizeStoredValue(raw);
  if (parsed !== null && typeof parsed === "object" && "state" in parsed) {
    const record = parsed as Record<string, unknown>;
    return {
      state: record.state,
      version: typeof record.version === "number" ? record.version : undefined,
    };
  }
  // Legacy payloads were stored as raw state with no version wrapper.
  return { state: parsed };
}

/**
 * Persistence middleware that wraps an initializer to automatically save and load state.
 *
 * Supports versioned migration, partial persistence, custom merging, manual
 * hydration, and a `store.persist` lifecycle API.
 */
export function persist<T>(
  initializer: (set: SetState<T>, get: GetState<T>) => T,
  options: PersistenceOptions<T>
) {
  return (set: SetState<T>, get: GetState<T>): T => {
    let currentOptions: PersistenceOptions<T> = {
      version: 1,
      ...options,
    };

    let isHydrated = false;
    let storedStateApplied = false;
    let pendingUpdates: Array<Partial<T> | ((state: T) => Partial<T>)> = [];
    let hydrationVersion = 0;
    let autoHydrationPending = true;
    const hydrated = new Signal(false);
    const hydrationListeners = new Set<(state: T) => void>();
    const finishHydrationListeners = new Set<(state: T) => void>();

    function reportError(error: unknown, operation: "load" | "save"): void {
      const normalized = error instanceof Error ? error : new Error(String(error));
      if (currentOptions.onError) currentOptions.onError(normalized, operation);
      else console.error(`[persist:${currentOptions.name}] ${operation} failed:`, normalized);
    }

    function saveToStorage(state: T): void {
      const persisted = currentOptions.partialize
        ? currentOptions.partialize(state)
        : state;
      const data = {
        version: currentOptions.version ?? 1,
        state: persisted,
      };

      Promise.resolve()
        .then(() => currentOptions.storage.setItem(currentOptions.name, JSON.stringify(data)))
        .catch((error) => reportError(error, "save"));
    }

    function markHydrated(): void {
      isHydrated = true;
      hydrated.value = true;
    }

    function notifyFinish(state: T): void {
      currentOptions.onFinishHydration?.(state);
      for (const listener of finishHydrationListeners) listener(state);
    }

    function flushPendingUpdates(): boolean {
      if (pendingUpdates.length === 0) return false;
      const updates = pendingUpdates;
      pendingUpdates = [];

      if (storedStateApplied) {
        for (const update of updates) set(update);
      }
      saveToStorage(get());
      return true;
    }

    async function hydrate(): Promise<void> {
      if (!currentOptions.storage) return;
      const version = ++hydrationVersion;
      isHydrated = false;
      storedStateApplied = false;
      hydrated.value = false;

      const stateBeforeHydration = get();
      currentOptions.onHydrate?.(stateBeforeHydration);
      for (const listener of hydrationListeners) listener(stateBeforeHydration);
      const postRehydrate =
        currentOptions.onRehydrateStorage?.(stateBeforeHydration) || undefined;

      let migrated = false;

      try {
        const raw = await currentOptions.storage.getItem(currentOptions.name);
        if (version !== hydrationVersion) return;

        if (raw !== null && raw !== undefined) {
          const stored = envelope(raw);
          let loadedState = stored.state;
          const currentVersion = currentOptions.version ?? 1;

          if (
            stored.version !== undefined &&
            stored.version !== currentVersion
          ) {
            if (currentOptions.migrate) {
              loadedState = await currentOptions.migrate(
                loadedState,
                stored.version
              );
              migrated = true;
            } else {
              console.warn(
                `[persist:${currentOptions.name}] Version mismatch: stored=${stored.version}, current=${currentVersion}. Using default state.`
              );
              loadedState = undefined;
            }
          }
          if (version !== hydrationVersion) return;

          if (
            loadedState !== undefined &&
            currentOptions.validate &&
            !currentOptions.validate(loadedState)
          ) {
            throw new Error(
              `[persist:${currentOptions.name}] Stored state failed validation.`
            );
          }

          if (loadedState !== undefined) {
            storedStateApplied = true;
            const currentState = get();
            const merged = currentOptions.merge
              ? currentOptions.merge(loadedState, currentState)
              : {
                  ...currentState,
                  ...(loadedState as object),
                };
            set(merged as T);
          }
        }

        markHydrated();
        const state = get();
        currentOptions.onHydrated?.(state);
        flushPendingUpdates();
        if (migrated) saveToStorage(get());
        postRehydrate?.(get(), undefined);
        notifyFinish(get());
      } catch (error) {
        if (version !== hydrationVersion) return;
        markHydrated();
        reportError(error, "load");
        flushPendingUpdates();
        postRehydrate?.(undefined, error);
        notifyFinish(get());
      }
    }

    const persistentSet: SetState<T> = (partial) => {
      set(partial);
      if (!isHydrated) {
        pendingUpdates.push(partial);
      } else {
        saveToStorage(get());
      }
    };

    const state = initializer(persistentSet, get);

    const persistApi: PersistApi<T> = {
      rehydrate: () => {
        autoHydrationPending = false;
        return hydrate();
      },
      hasHydrated: () => isHydrated,
      clearStorage: () => {
        ++hydrationVersion;
        const removeItem = currentOptions.storage.removeItem;
        if (removeItem) {
          return Promise.resolve(removeItem.call(currentOptions.storage, currentOptions.name));
        }
        return Promise.resolve(
          currentOptions.storage.setItem(currentOptions.name, "")
        );
      },
      onHydrate: (listener) => {
        hydrationListeners.add(listener);
        return () => hydrationListeners.delete(listener);
      },
      onFinishHydration: (listener) => {
        finishHydrationListeners.add(listener);
        return () => finishHydrationListeners.delete(listener);
      },
      getOptions: () => currentOptions,
    };

    if (state !== null && typeof state === "object") {
      Object.defineProperty(state, SET_STATE_OVERRIDE, {
        value: persistentSet,
        enumerable: false,
      });
      Object.defineProperty(state, HYDRATED_SIGNAL, {
        value: hydrated,
        enumerable: false,
      });
      Object.defineProperty(state, PERSIST_API, {
        value: persistApi,
        enumerable: false,
      });
    }

    if (!currentOptions.skipHydration) {
      Promise.resolve().then(() => {
        if (!autoHydrationPending) return;
        autoHydrationPending = false;
        void hydrate();
      });
    }

    return state;
  };
}
