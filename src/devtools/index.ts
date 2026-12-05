/**
 * Dev-only, opt-in devtools. This module is a separate entry point
 * (`super-tiny-signal/devtools`) and is not imported by the root entry.
 */
import { effect } from "../core/effect.js";
import type { Computed } from "../core/computed.js";
import { addSignalWriteListener, type Signal } from "../core/signal.js";
import { setBatchEventHook } from "../core/reactive/scheduler.js";
import type { StateData, Store } from "../types/index.js";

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

export type DevtoolsAction =
  | string
  | { type: string; [key: string]: unknown };

export type DevtoolsStore<T extends Record<string, unknown>> = Omit<
  Store<T>,
  "setState"
> & {
  setState(
    partial: Partial<StateData<T>> | ((state: T) => Partial<StateData<T>>),
    action?: DevtoolsAction
  ): void;
  action<Args extends unknown[], Result>(
    name: string,
    fn: (...args: Args) => Result
  ): (...args: Args) => Result;
  devtools: {
    cleanup(): void;
  };
};

interface ReduxDevtoolsMessage {
  type?: string;
  state?: unknown;
  payload?:
    | {
        type?: string;
        status?: boolean;
        nextLiftedState?: {
          computedStates?: Array<{ state?: unknown }>;
        };
      }
    | string;
}

interface ReduxDevtoolsConnection {
  init(state: unknown): void;
  send(action: { type: string } | null, state: unknown): void;
  subscribe(
    listener: (message: ReduxDevtoolsMessage) => void
  ): (() => void) | void;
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

/**
 * The browser extension installs `window.__REDUX_DEVTOOLS_EXTENSION__` as a
 * callable store enhancer with a `connect` method attached, so the value is a
 * function rather than a plain object. Some test doubles and older builds use
 * an object instead; accept both shapes.
 */
function isReduxExtension(value: unknown): value is ReduxDevtoolsExtension {
  if (
    value === null ||
    (typeof value !== "object" && typeof value !== "function")
  ) {
    return false;
  }
  return (
    typeof (value as { connect?: unknown }).connect === "function"
  );
}

function getReduxExtension(): ReduxDevtoolsExtension | null {
  const targets: Array<Record<string, unknown>> = [];
  if (typeof window !== "undefined") {
    targets.push(window as unknown as Record<string, unknown>);
  }
  targets.push(globalThis as unknown as Record<string, unknown>);

  for (const target of targets) {
    const extension = target.__REDUX_DEVTOOLS_EXTENSION__;
    if (isReduxExtension(extension)) {
      return extension;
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
  let isRecording = true;
  let active = enabled;
  let unsubscribeFromRedux: (() => void) | undefined;
  const hydrationCleanups: Array<() => void> = [];

  const emitError = (error: unknown): void => {
    emitEvent({
      type: "error",
      source: storeName,
      error,
      timestamp: Date.now(),
    });
  };

  const cleanup = (): void => {
    if (!active) return;
    active = false;
    unsubscribeFromRedux?.();
    unsubscribeFromRedux = undefined;
    for (const stop of hydrationCleanups) stop();
    hydrationCleanups.length = 0;
    if (connection && typeof connection.unsubscribe === "function") {
      connection.unsubscribe();
    }
    connection = null;
  };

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

  const resolveAction = (
    explicit?: DevtoolsAction
  ): { name: string; action: { type: string } | null } => {
    if (typeof explicit === "string") {
      return { name: explicit, action: { type: explicit } };
    }
    if (
      explicit !== undefined &&
      typeof explicit === "object" &&
      typeof explicit.type === "string"
    ) {
      return { name: explicit.type, action: explicit };
    }
    const name = currentAction ?? options.actionName ?? `${storeName}/setState`;
    return { name, action: { type: name } };
  };

  const setState = ((
    partial: Partial<T> | ((state: T) => Partial<T>),
    explicitAction?: DevtoolsAction
  ) => {
    if (!active) {
      store.setState(partial);
      return;
    }

    const prevState = store.getState();

    try {
      store.setState(partial);
    } catch (error) {
      emitError(error);
      throw error;
    }

    const nextState = store.getState();
    const resolved = resolveAction(explicitAction);

    emitEvent({
      type: "store:action",
      name: resolved.name,
      storeName,
      partial,
      prevState,
      nextState,
      timestamp: Date.now(),
    });
    if (isRecording) connection?.send(resolved.action, nextState);
  }) as DevtoolsStore<T>["setState"];

  const setStateFromDevtools = (state: Partial<T>): void => {
    const previous = isRecording;
    isRecording = false;
    try {
      store.setState(state);
    } finally {
      isRecording = previous;
    }
  };

  const parseState = (value: unknown): unknown => {
    if (typeof value !== "string") return value;
    try {
      return JSON.parse(value);
    } catch (error) {
      emitError(error);
      return undefined;
    }
  };

  const handleReduxMessage = (message: ReduxDevtoolsMessage): void => {
    if (!message || message.type !== "DISPATCH") return;

    const payload = message.payload;
    const payloadType =
      typeof payload === "object" && payload !== null
        ? payload.type
        : payload;

    switch (payloadType) {
      case "RESET":
        setStateFromDevtools(store.getInitialState());
        connection?.init(store.getState());
        return;

      case "COMMIT":
        connection?.init(store.getState());
        return;

      case "ROLLBACK":
      case "JUMP_TO_STATE":
      case "JUMP_TO_ACTION": {
        const next = parseState(message.state);
        if (next !== null && typeof next === "object") {
          setStateFromDevtools(next as Partial<T>);
        }
        return;
      }

      case "IMPORT_STATE": {
        if (typeof payload !== "object" || payload === null) return;
        const nextLiftedState = payload.nextLiftedState;
        const states = nextLiftedState?.computedStates;
        const last = states && states.length > 0 ? states[states.length - 1] : undefined;
        if (
          last?.state !== null &&
          typeof last?.state === "object"
        ) {
          setStateFromDevtools(last.state as Partial<T>);
        }
        connection?.send(null, nextLiftedState);
        return;
      }

      case "PAUSE_RECORDING":
        isRecording =
          typeof payload === "object" &&
          payload !== null &&
          typeof payload.status === "boolean"
            ? !payload.status
            : !isRecording;
        return;

      default:
        return;
    }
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
  Object.defineProperty(wrapped, "devtools", {
    value: { cleanup },
    enumerable: false,
    configurable: true,
  });

  if (enabled) {
    const extension = getReduxExtension();
    if (extension) {
      try {
        connection = extension.connect({ name: storeName });
        connection.init(store.getState());
        const unsubscribe = connection.subscribe(handleReduxMessage);
        if (typeof unsubscribe === "function") {
          unsubscribeFromRedux = unsubscribe;
        }
      } catch (error) {
        emitError(error);
      }
    }

    const persistApi = store.persist;
    if (persistApi) {
      hydrationCleanups.push(
        persistApi.onHydrate(() => {
          emitEvent({
            type: "hydration:start",
            storeName,
            timestamp: Date.now(),
          });
        }),
        persistApi.onFinishHydration(() => {
          emitEvent({
            type: "hydration:finish",
            storeName,
            timestamp: Date.now(),
          });
        })
      );
    }
  }

  Object.freeze(wrapped);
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
