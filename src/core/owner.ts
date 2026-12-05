/**
 * Ownership: a small tree of cleanup callbacks.
 *
 * Effects and `createRoot` runs are owners. Anything created while an owner is
 * current — a nested effect, a cleanup registered with `onCleanup()` — belongs
 * to that owner and is disposed with it. The tree is deliberately independent
 * of the reactive graph so effects can keep their existing hot path.
 */
import type { Dispose } from "../types/index.js";

export interface Owner {
  cleanups: Dispose[] | null;
  disposed: boolean;
}

let currentOwner: Owner | null = null;

/** The owner of the code currently running, or null outside any owner. */
export function getOwner(): Owner | null {
  return currentOwner;
}

/** Run `fn` with `owner` as the current owner, restoring the previous one. */
export function runWithOwner<T>(owner: Owner | null, fn: () => T): T {
  const previous = currentOwner;
  currentOwner = owner;

  try {
    return fn();
  } finally {
    currentOwner = previous;
  }
}

/** @internal Create an owner. */
export function createOwner(): Owner {
  return { cleanups: null, disposed: false };
}

/** @internal Register a cleanup on an owner. */
export function addOwnerCleanup(owner: Owner, cleanup: Dispose): void {
  if (owner.disposed) {
    cleanup();
    return;
  }

  (owner.cleanups ?? (owner.cleanups = [])).push(cleanup);
}

/** @internal Dispose an owner and everything it owns. */
export function disposeOwner(owner: Owner): void {
  if (owner.disposed) return;

  owner.disposed = true;
  const cleanups = owner.cleanups;
  owner.cleanups = null;

  if (cleanups === null) return;

  // Later registrations run first, and a failing cleanup does not stop the
  // rest of the teardown.
  for (let index = cleanups.length - 1; index >= 0; index--) {
    try {
      cleanups[index]();
    } catch (error) {
      console.error("Cleanup failed:", error);
    }
  }
}

/** @internal Prepare an effect's reusable run owner for the next run. */
export function resetOwner(owner: Owner): void {
  disposeOwner(owner);
  owner.disposed = false;
  owner.cleanups = null;
}

/**
 * Create an independent ownership root. The callback receives a disposer;
 * everything created inside the callback — nested effects and `onCleanup`
 * callbacks — is torn down when it is called.
 *
 * ```ts
 * const dispose = createRoot((dispose) => {
 *   effect(() => { ... });
 *   return dispose;
 * });
 * dispose();
 * ```
 */
export function createRoot<T>(fn: (dispose: () => void) => T): T {
  const owner = createOwner();
  let disposed = false;

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    disposeOwner(owner);
  };

  try {
    return runWithOwner(owner, () => fn(dispose));
  } catch (error) {
    // A failed setup must not leave the effects it created running.
    dispose();
    throw error;
  }
}

/**
 * Register a callback to run when the current owner is disposed: the end of
 * an effect run, or `createRoot`'s disposer. Callbacks run in reverse
 * registration order; a failing callback is reported and the rest still run.
 */
export function onCleanup(fn: Dispose): void {
  if (currentOwner === null) {
    throw new Error(
      "onCleanup() requires an effect or createRoot()."
    );
  }

  addOwnerCleanup(currentOwner, fn);
}
