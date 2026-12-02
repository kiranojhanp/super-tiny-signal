import { GetState, PersistenceOptions, SetState } from "../types";
import { HYDRATED_SIGNAL, SET_STATE_OVERRIDE } from "../store/internal.js";
import { Signal } from "../core/signal.js";

/**
 * Persistence middleware that wraps an initializer to automatically save and load state.
 *
 * This middleware handles:
 * - Asynchronous state hydration from storage
 * - Race condition prevention (updates made during hydration are applied
 *   immediately and replayed on top of the stored state once it has loaded)
 * - Version support for migrations
 * - Error handling with optional callbacks
 * - Hydration completion notification
 *
 * @template T - The shape of the store state.
 * @param initializer - The original initializer function.
 * @param options - Persistence configuration options.
 * @returns A wrapped initializer that maintains the store's type.
 *
 * @example
 * const store = createStore(
 *   persist(
 *     (set, get) => ({ count: 0, increment: () => set({ count: get().count + 1 }) }),
 *     {
 *       name: 'my-store',
 *       storage: createJSONStorage(() => localStorage),
 *       version: 1,
 *       onHydrated: (state) => console.log('Loaded:', state),
 *       onError: (error, operation) => console.error(`${operation} failed:`, error)
 *     }
 *   )
 * );
 */
export function persist<T>(
  initializer: (set: SetState<T>, get: GetState<T>) => T,
  options: PersistenceOptions<T>
) {
  return (set: SetState<T>, get: GetState<T>): T => {
    const {
      name,
      storage,
      version = 1,
      onHydrated,
      onError,
    } = options;

    // Track hydration state to prevent race conditions
    let isHydrated = false;
    // True once stored state has been applied to the store. Only then do the
    // updates made during hydration need replaying, because loading overwrote them.
    let storedStateApplied = false;
    let pendingUpdates: Array<Partial<T> | ((state: T) => Partial<T>)> = [];
    const hydrated = new Signal(false);

    /**
     * Finish hydration: replay updates made while loading (only needed if the
     * stored state overwrote them) and persist the result.
     */
    function flushPendingUpdates(): void {
      if (pendingUpdates.length === 0) return;
      const updates = pendingUpdates;
      pendingUpdates = [];
      if (storedStateApplied) {
        for (const update of updates) {
          set(update);
        }
      }
      saveToStorage(get());
    }

    /**
     * Helper to save state to storage with error handling
     */
    function saveToStorage(state: T): void {
      const data = { version, state };
      // Wrapped in a promise so adapters that throw synchronously (or a failing
      // JSON.stringify) are reported through onError instead of escaping.
      new Promise<void>((resolve) =>
        resolve(storage.setItem(name, JSON.stringify(data)))
      )
        .catch((err) => {
          if (onError) {
            onError(err instanceof Error ? err : new Error(String(err)), "save");
          } else {
            console.error(`[persist:${name}] Failed to save state:`, err);
          }
        });
    }

    // Attempt to load persisted state asynchronously
    new Promise<unknown>((resolve) => resolve(storage.getItem(name)))
      .then((storedValue) => {
        if (storedValue) {
          try {
            // storedValue should be a JSON string from the storage adapter
            if (typeof storedValue !== 'string') {
              throw new Error(
                `[persist:${name}] Expected the storage adapter to return a string, got ${typeof storedValue}.`
              );
            }
            const parsed = JSON.parse(storedValue);

            // Handle both old format (direct state) and new format (with version)
            const loadedVersion = parsed.version ?? 0;
            const loadedState = parsed.state ?? parsed;

            // Version mismatch check
            if (loadedVersion !== version) {
              console.warn(
                `[persist:${name}] Version mismatch: stored=${loadedVersion}, current=${version}. Using default state.`
              );
              // Don't load old version data - use default state
            } else {
              // Apply the loaded state
              storedStateApplied = true;
              set(loadedState);
            }
          } catch (e) {
            const error = e instanceof Error ? e : new Error(String(e));
            if (onError) {
              onError(error, "load");
            } else {
              console.error(`[persist:${name}] Failed to parse stored state:`, error);
            }
          }
        }

        // Mark as hydrated and notify
        isHydrated = true;
        const currentState = get();
        onHydrated?.(currentState);

        // Replay/persist any updates that occurred during hydration
        flushPendingUpdates();
        hydrated.value = true;
      })
      .catch((err) => {
        // Even on error, mark as hydrated to allow the app to continue
        isHydrated = true;
        const error = err instanceof Error ? err : new Error(String(err));
        if (onError) {
          onError(error, "load");
        } else {
          console.error(`[persist:${name}] Failed to load state:`, error);
        }

        // Persist pending updates even on load error
        flushPendingUpdates();
        hydrated.value = true;
      });

    /**
     * Wrapped set function that persists every state update.
     *
     * Updates are always applied immediately, so get() and the UI never lag
     * behind (and read-modify-write updates see each other). During hydration
     * they are also remembered, so they can be replayed on top of the stored
     * state and saved once it has loaded.
     */
    const persistentSet: SetState<T> = (partial) => {
      set(partial);
      if (!isHydrated) {
        pendingUpdates.push(partial);
      } else {
        saveToStorage(get());
      }
    };

    // Initialize the store with the persistent set function
    const state = initializer(persistentSet, get);

    // Let createStore expose the persistent setter as `store.setState`, so
    // external setState() calls are persisted too.
    if (state !== null && typeof state === "object") {
      Object.defineProperty(state, SET_STATE_OVERRIDE, {
        value: persistentSet,
        enumerable: false,
      });
      Object.defineProperty(state, HYDRATED_SIGNAL, {
        value: hydrated,
        enumerable: false,
      });
    }
    return state;
  };
}
