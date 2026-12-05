/**
 * Dev-only, opt-in devtools. This module is a separate entry point
 * (`super-tiny-signal/devtools`) and is not imported by the root entry.
 */
import { effect } from "../core/effect.js";
import type { Computed } from "../core/computed.js";
import { addSignalWriteListener, type Signal } from "../core/signal.js";
import { setBatchEventHook } from "../core/reactive/scheduler.js";
import type { SetState, Store } from "../types/index.js";

export const DEVTOOLS_GLOBAL_KEY = "__SUPER_TINY_SIGNAL__";

export type DevtoolsEvent =
  | {
      type: "store:action";
      name: string;
      storeName: string;
      partial: unknown;
      prevState: unknown;
      nextState: unknown;
      timestamp: number;
    }
  | {
      type: "signal:write";
      name: string;
      prev: unknown;
      next: unknown;
      timestamp: number;
    }
  | {
      type: "computed:run";
      name: string;
      value: unknown;
      duration: number;
      timestamp: number;
    }
  | {
      type: "effect:run";
      name: string;
      duration: number;
      timestamp: number;
    }
  | { type: "batch:begin"; timestamp: number }
  | { type: "batch:end"; timestamp: number }
  | { type: "hydration:start"; storeName: string; timestamp: number }
  | { type: "hydration:finish"; storeName: string; timestamp: number }
  | { type: "error"; source: string; error: unknown; timestamp: number };

export type DevtoolsEventListener = (event: DevtoolsEvent) => void;

export interface DevtoolsBus {
  emit(event: DevtoolsEvent): void;
  subscribe(listener: DevtoolsEventListener): () => void;
  getEvents(): readonly DevtoolsEvent[];
  clear(): void;
}

export interface DevtoolsOptions {
  /** Store name shown in the event bus and Redux DevTools. */
  name: string;
  /** Action name used for direct `setState` calls. Defaults to `<name>/setState`. */
  actionName?: string;
  /** Set to false to wrap the store without emitting or connecting. */
  enabled?: boolean;
}

export type DevtoolsStore<T extends Record<string, unknown>> = Store<T> & {
  action<Args extends unknown[], Result>(
    name: string,
    fn: (...args: Args) => Result
  ): (...args: Args) => Result;
};

interface ReduxDevtoolsMessage {
  type?: string;
  state?: unknown;
  payload?: { type?: string } | string;
}

interface ReduxDevtoolsConnection {
  init(state: unknown): void;
  send(action: { type: string }, state: unknown): void;
  subscribe(listener: (message: ReduxDevtoolsMessage) => void): void;
  unsubscribe?(): void;
}

interface ReduxDevtoolsExtension {
  connect(options?: { name?: string }): ReduxDevtoolsConnection;
}

const MAX_EVENTS = 1_000;

function createBus(): DevtoolsBus {
  const listeners = new Set<DevtoolsEventListener>();
  const events: DevtoolsEvent[] = [];

  return {
    emit(event) {
      if (events.length >= MAX_EVENTS) events.shift();
      events.push(event);

      for (const listener of Array.from(listeners)) {
        try {
          listener(event);
        } catch (error) {
          console.error("[super-tiny-signal/devtools] listener failed:", error);
        }
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getEvents() {
      return events.slice();
    },
    clear() {
      events.length = 0;
    },
  };
}

/** Return the shared devtools bus, creating it on first use. */
export function getDevtoolsBus(): DevtoolsBus {
  const target = (
    typeof window !== "undefined" ? window : globalThis
  ) as Record<string, unknown>;
  const existing = target[DEVTOOLS_GLOBAL_KEY];
  if (
    existing !== null &&
    typeof existing === "object" &&
    typeof (existing as DevtoolsBus).emit === "function"
  ) {
    return existing as DevtoolsBus;
  }
  const bus = createBus();
  target[DEVTOOLS_GLOBAL_KEY] = bus;
  return bus;
}

function emitEvent(event: DevtoolsEvent): void {
  getDevtoolsBus().emit(event);
}

function nowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function getReduxExtension(): ReduxDevtoolsExtension | null {
  const targets: Array<Record<string, unknown>> = [];
  if (typeof window !== "undefined") {
    targets.push(window as unknown as Record<string, unknown>);
  }
  targets.push(globalThis as unknown as Record<string, unknown>);

  for (const target of targets) {
    const extension = target.__REDUX_DEVTOOLS_EXTENSION__;
    if (
      extension !== null &&
      typeof extension === "object" &&
      typeof (extension as ReduxDevtoolsExtension).connect === "function"
    ) {
      return extension as ReduxDevtoolsExtension;
    }
  }
  return null;
}

/**
 * Trace writes to one signal. Uses the signal's existing name when no explicit
 * name is supplied.
 */
export function inspectSignal<T>(
  signal: Signal<T>,
  name?: string
): () => void {
  const label = name ?? signal.name ?? "signal";
  let previous = signal.peek();

  return addSignalWriteListener(signal, () => {
    const next = signal.peek();
    if (Object.is(previous, next)) return;
    emitEvent({
      type: "signal:write",
      name: label,
      prev: previous,
      next,
      timestamp: Date.now(),
    });
    previous = next;
  });
}

/**
 * Trace recomputations of a computed value. The observer effect is returned as
 * a disposer and also emits `effect:run` timing events.
 */
export function inspectComputed<T>(
  computed: Computed<T>,
  name?: string
): () => void {
  const label = name ?? "computed";

  return effect(() => {
    const start = nowMs();
    const value = computed.value;
    const duration = nowMs() - start;
    const timestamp = Date.now();

    emitEvent({ type: "computed:run", name: label, value, duration, timestamp });
    emitEvent({
      type: "effect:run",
      name: `${label}:observe`,
      duration,
      timestamp,
    });
  });
}

/**
 * Wrap a store with action events, an `action(name, fn)` helper, hydration
 * events, and (when present) a Redux DevTools connection with time travel.
 */
export function devtools<T extends Record<string, unknown>>(
  store: Store<T>,
  options: DevtoolsOptions
): DevtoolsStore<T> {
  const storeName = options.name;
  const enabled = options.enabled !== false;
  const wrapped = Object.create(store) as DevtoolsStore<T>;

  let currentAction: string | null = null;
  let connection: ReduxDevtoolsConnection | null = null;

  const action = <Args extends unknown[], Result>(
    actionName: string,
    fn: (...args: Args) => Result
  ) => {
    return (...args: Args): Result => {
      const previousAction = currentAction;
      currentAction = actionName;
      try {
        return fn(...args);
      } finally {
        currentAction = previousAction;
      }
    };
  };

  const setState: SetState<T> = (partial) => {
    if (!enabled) {
      store.setState(partial);
      return;
    }

    const prevState = store.getState();

    try {
      store.setState(partial);
    } catch (error) {
      emitEvent({
        type: "error",
        source: storeName,
        error,
        timestamp: Date.now(),
      });
      throw error;
    }

    const nextState = store.getState();
    const name = currentAction ?? options.actionName ?? `${storeName}/setState`;

    emitEvent({
      type: "store:action",
      name,
      storeName,
      partial,
      prevState,
      nextState,
      timestamp: Date.now(),
    });
    connection?.send({ type: name }, nextState);
  };

  Object.defineProperty(wrapped, "setState", {
    value: setState,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(wrapped, "action", {
    value: action,
    enumerable: false,
    configurable: true,
  });
  Object.freeze(wrapped);

  if (!enabled) return wrapped;

  const extension = getReduxExtension();
  if (extension) {
    try {
      connection = extension.connect({ name: storeName });
      connection.init(store.getState());
      connection.subscribe((message) => {
        if (!message || message.type !== "DISPATCH") return;

        const payload = message.payload;
        const payloadType =
          typeof payload === "object" && payload !== null
            ? payload.type
            : payload;
        if (
          payloadType !== "JUMP_TO_ACTION" &&
          payloadType !== "JUMP_TO_STATE" &&
          payloadType !== "IMPORT_STATE"
        ) {
          return;
        }

        let next: unknown = message.state;
        if (typeof next === "string") {
          try {
            next = JSON.parse(next);
          } catch {
            return;
          }
        }
        if (next === null || typeof next !== "object") return;

        try {
          store.setState(next as Partial<T>);
        } catch (error) {
          emitEvent({
            type: "error",
            source: storeName,
            error,
            timestamp: Date.now(),
          });
        }
      });
    } catch (error) {
      emitEvent({
        type: "error",
        source: storeName,
        error,
        timestamp: Date.now(),
      });
    }
  }

  const persistApi = store.persist;
  if (persistApi) {
    persistApi.onHydrate(() => {
      emitEvent({
        type: "hydration:start",
        storeName,
        timestamp: Date.now(),
      });
    });
    persistApi.onFinishHydration(() => {
      emitEvent({
        type: "hydration:finish",
        storeName,
        timestamp: Date.now(),
      });
    });
  }

  return wrapped;
}

// The hook is only installed when this entry is imported. The root entry never
// imports this module, so non-devtools bundles pay only a null check in batch.
setBatchEventHook((phase) => {
  emitEvent(
    phase === "begin"
      ? { type: "batch:begin", timestamp: Date.now() }
      : { type: "batch:end", timestamp: Date.now() }
  );
});
