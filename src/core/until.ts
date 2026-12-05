import type { AbortSignalLike } from "../types/index.js";
import { effect } from "./effect.js";
import { ReactiveError } from "./errors.js";
import { createRoot } from "./owner.js";

/** Falsy values a truthy predicate result is narrowed against. */
export type Truthy<T> = Exclude<T, false | 0 | 0n | "" | null | undefined>;

export class TimeoutError extends ReactiveError {
  constructor() {
    super("TIMEOUT", "Timed out waiting for a reactive condition.");
    this.name = "TimeoutError";
  }
}

export interface UntilOptions {
  /** Reject with `TimeoutError` if the predicate has not turned truthy. */
  timeout?: number;
  /** Reject with `signal.reason` when this signal aborts. */
  signal?: AbortSignalLike;
}

/**
 * Await a reactive predicate. It resolves the first time the predicate settles
 * truthy, rejects if it throws, times out, or is aborted.
 *
 * ```ts
 * const ready = signal(false);
 * const done = until(() => ready.value);
 * ready.value = true;
 * await done;
 * ```
 */
export function until<T>(
  predicate: () => T,
  options: UntilOptions = {}
): Promise<Truthy<T>> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let disposeRoot = () => {};
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort: (() => void) | undefined;

    const cleanup = (): void => {
      if (timer !== undefined) clearTimeout(timer);
      if (onAbort !== undefined && options.signal !== undefined) {
        options.signal.removeEventListener("abort", onAbort);
      }
      disposeRoot();
    };

    const settle = (complete: () => void): void => {
      if (settled) return;
      settled = true;

      // The predicate usually becomes truthy during the effect's own run.
      // Defer disposal until that run has returned.
      queueMicrotask(() => {
        cleanup();
        complete();
      });
    };

    if (options.signal?.aborted) {
      reject(options.signal.reason);
      return;
    }

    try {
      createRoot((dispose) => {
        disposeRoot = dispose;
        effect(() => {
          let value: T;

          try {
            value = predicate();
          } catch (error) {
            settle(() => reject(error));
            return;
          }

          if (value) settle(() => resolve(value as Truthy<T>));
        });
      });
    } catch (error) {
      settle(() => reject(error));
    }

    if (options.timeout !== undefined) {
      timer = setTimeout(
        () => settle(() => reject(new TimeoutError())),
        options.timeout
      );
    }

    if (options.signal !== undefined) {
      onAbort = () => settle(() => reject(options.signal!.reason));
      options.signal.addEventListener("abort", onAbort, { once: true });
    }
  });
}
