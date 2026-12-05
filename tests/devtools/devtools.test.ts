import { beforeEach, describe, expect, test } from "bun:test";

import { createStore } from "../../src/store/createStore.js";
import { signal } from "../../src/core/signal.js";
import { computed } from "../../src/core/computed.js";
import { batch } from "../../src/core/effect.js";
import { persist } from "../../src/persist/persist.js";
import type { StorageAdapter } from "../../src/types/index.js";
import {
  devtools,
  getDevtoolsBus,
  inspectComputed,
  inspectSignal,
  type DevtoolsEvent,
} from "../../src/devtools/index.js";

const bus = getDevtoolsBus();

function eventsOfType<T extends DevtoolsEvent["type"]>(
  type: T
): Array<Extract<DevtoolsEvent, { type: T }>> {
  return bus.getEvents().filter((event) => event.type === type) as Array<
    Extract<DevtoolsEvent, { type: T }>
  >;
}

function resetRedux(): void {
  delete (globalThis as Record<string, unknown>).__REDUX_DEVTOOLS_EXTENSION__;
}

beforeEach(() => {
  bus.clear();
  resetRedux();
});

describe("devtools event bus", () => {
  test("emits store action events with name, partial, prev/next state, timestamp", () => {
    const store = createStore(() => ({ count: 0 }));
    const dev = devtools(store, { name: "counter" });

    dev.setState({ count: 1 });

    const actions = eventsOfType("store:action");
    expect(actions).toHaveLength(1);
    const [event] = actions;
    expect(event.name).toBe("counter/setState");
    expect(event.storeName).toBe("counter");
    expect(event.partial).toEqual({ count: 1 });
    expect(event.prevState).toEqual({ count: 0 });
    expect(event.nextState).toEqual({ count: 1 });
    expect(typeof event.timestamp).toBe("number");
  });

  test("inspectSignal emits writes with prev and next values", () => {
    const count = signal(0);
    const stop = inspectSignal(count, "count");

    count.value = 2;
    stop();
    count.value = 3;

    const writes = eventsOfType("signal:write");
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({
      type: "signal:write",
      name: "count",
      prev: 0,
      next: 2,
    });
  });

  test("inspectSignal uses the signal name option when no name is passed", () => {
    const count = signal(0, { name: "auto-name" });
    const stop = inspectSignal(count);

    count.value = 1;
    stop();

    expect(eventsOfType("signal:write")[0]?.name).toBe("auto-name");
  });

  test("inspectComputed emits recomputation and effect timing events", () => {
    const source = signal(1);
    const doubled = computed(() => source.value * 2);
    const stop = inspectComputed(doubled, "doubled");

    source.value = 2;

    const runs = eventsOfType("computed:run");
    expect(runs.length).toBeGreaterThanOrEqual(2);
    expect(runs[runs.length - 1]?.value).toBe(4);
    expect(runs[runs.length - 1]?.duration).toBeGreaterThanOrEqual(0);

    const effects = eventsOfType("effect:run");
    expect(effects.some((event) => event.name === "doubled:observe")).toBe(true);
    stop();
  });

  test("emits outermost batch begin and end events", () => {
    batch(() => {
      batch(() => {
        // Nested batches must not emit duplicate boundaries.
      });
    });

    const types = bus.getEvents().map((event) => event.type);
    expect(types.filter((type) => type === "batch:begin")).toHaveLength(1);
    expect(types.filter((type) => type === "batch:end")).toHaveLength(1);
    expect(types.indexOf("batch:begin")).toBeLessThan(types.indexOf("batch:end"));
  });

  test("emits hydration start and finish events for persisted stores", async () => {
    const storage: StorageAdapter = {
      getItem: async () =>
        JSON.stringify({ version: 1, state: { count: 7 } }),
      setItem: async () => {},
      removeItem: async () => {},
    };
    const store = createStore(
      persist(() => ({ count: 0 }), {
        name: "persisted",
        storage,
        skipHydration: true,
      })
    );
    devtools(store, { name: "persisted" });

    await store.persist!.rehydrate();

    expect(store.getState().count).toBe(7);
    const types = bus.getEvents().map((event) => event.type);
    expect(types.indexOf("hydration:start")).toBeGreaterThanOrEqual(0);
    expect(types.indexOf("hydration:finish")).toBeGreaterThan(
      types.indexOf("hydration:start")
    );
  });
});

describe("devtools action naming", () => {
  test("uses the explicit actionName option for direct setState", () => {
    const store = createStore(() => ({ count: 0 }));
    const dev = devtools(store, { name: "counter", actionName: "update" });

    dev.setState({ count: 1 });

    expect(eventsOfType("store:action")[0]?.name).toBe("update");
  });

  test("store.action names nested actions and restores the outer name", () => {
    const store = createStore(() => ({ count: 0 }));
    const dev = devtools(store, { name: "counter" });

    const outer = dev.action("outer", () => {
      dev.setState({ count: 1 });
      dev.action("inner", () => dev.setState({ count: 2 }))();
      dev.setState({ count: 3 });
    });

    outer();

    expect(eventsOfType("store:action").map((event) => event.name)).toEqual([
      "outer",
      "inner",
      "outer",
    ]);
  });
});

describe("devtools Redux connection", () => {
  test("finds the extension on globalThis when a window object exists", () => {
    const globals = globalThis as Record<string, unknown>;
    const previousWindow = globals.window;

    globals.window = {};
    try {
      const initialized: unknown[] = [];
      globals.__REDUX_DEVTOOLS_EXTENSION__ = {
        connect: () => ({
          init: (state: unknown) => initialized.push(state),
          send: () => {},
          subscribe: () => {},
        }),
      };

      const store = createStore(() => ({ count: 0 }));
      devtools(store, { name: "counter" });

      expect(initialized).toEqual([{ count: 0 }]);
    } finally {
      if (previousWindow === undefined) {
        delete globals.window;
      } else {
        globals.window = previousWindow;
      }
    }
  });

  test("connects when the extension is a callable enhancer (browser shape)", () => {
    const initialized: unknown[] = [];
    const extension = (() => {}) as unknown as Record<string, unknown>;
    extension.connect = () => ({
      init: (state: unknown) => initialized.push(state),
      send: () => {},
      subscribe: () => {},
    });
    (globalThis as Record<string, unknown>).__REDUX_DEVTOOLS_EXTENSION__ =
      extension;

    const store = createStore(() => ({ count: 0 }));
    devtools(store, { name: "counter" });

    expect(initialized).toEqual([{ count: 0 }]);
  });

  test("sends actions and supports time travel by replaying setState", () => {
    const sent: Array<{ type: string }> = [];
    const initialized: unknown[] = [];
    let dispatch: ((message: unknown) => void) | undefined;

    (globalThis as Record<string, unknown>).__REDUX_DEVTOOLS_EXTENSION__ = {
      connect: () => ({
        init: (state: unknown) => initialized.push(state),
        send: (action: { type: string }) => sent.push(action),
        subscribe: (listener: (message: unknown) => void) => {
          dispatch = listener;
        },
      }),
    };

    const store = createStore(() => ({ count: 0 }));
    const dev = devtools(store, { name: "counter" });

    dev.setState({ count: 1 });
    expect(initialized).toEqual([{ count: 0 }]);
    expect(sent).toEqual([{ type: "counter/setState" }]);

    dispatch?.({
      type: "DISPATCH",
      payload: { type: "JUMP_TO_ACTION" },
      state: JSON.stringify({ count: 5 }),
    });
    expect(store.getState().count).toBe(5);

    dispatch?.({
      type: "DISPATCH",
      payload: { type: "JUMP_TO_STATE" },
      state: { count: 9 },
    });
    expect(store.getState().count).toBe(9);
  });

  test("accepts explicit action names and action objects on setState", () => {
    const sent: unknown[] = [];

    (globalThis as Record<string, unknown>).__REDUX_DEVTOOLS_EXTENSION__ = {
      connect: () => ({
        init: () => {},
        send: (action: unknown) => sent.push(action),
        subscribe: () => {},
      }),
    };

    const store = createStore(() => ({ count: 0 }));
    const dev = devtools(store, { name: "counter" });

    dev.setState({ count: 1 }, "increment");
    dev.setState({ count: 2 }, { type: "incrementBy", amount: 2 });

    expect(sent).toEqual([
      { type: "increment" },
      { type: "incrementBy", amount: 2 },
    ]);
    expect(eventsOfType("store:action").map((event) => event.name)).toEqual([
      "increment",
      "incrementBy",
    ]);
  });

  test("handles RESET, COMMIT, ROLLBACK, PAUSE_RECORDING, and IMPORT_STATE", () => {
    const sent: unknown[] = [];
    const initialized: unknown[] = [];
    let dispatch: ((message: unknown) => void) | undefined;

    (globalThis as Record<string, unknown>).__REDUX_DEVTOOLS_EXTENSION__ = {
      connect: () => ({
        init: (state: unknown) => initialized.push(state),
        send: (action: unknown) => sent.push(action),
        subscribe: (listener: (message: unknown) => void) => {
          dispatch = listener;
        },
      }),
    };

    const store = createStore(() => ({ count: 0 }));
    const dev = devtools(store, { name: "counter" });

    dev.setState({ count: 1 });
    expect(sent).toHaveLength(1);

    dispatch?.({
      type: "DISPATCH",
      payload: { type: "PAUSE_RECORDING" },
    });
    dev.setState({ count: 2 });
    expect(sent).toHaveLength(1);

    dispatch?.({
      type: "DISPATCH",
      payload: { type: "PAUSE_RECORDING" },
    });
    dev.setState({ count: 3 });
    expect(sent).toHaveLength(2);

    dispatch?.({ type: "DISPATCH", payload: { type: "RESET" } });
    expect(store.getState().count).toBe(0);
    expect(initialized.at(-1)).toEqual({ count: 0 });

    dev.setState({ count: 4 });
    dispatch?.({
      type: "DISPATCH",
      payload: { type: "ROLLBACK" },
      state: JSON.stringify({ count: 7 }),
    });
    expect(store.getState().count).toBe(7);

    dispatch?.({ type: "DISPATCH", payload: { type: "COMMIT" } });
    expect(initialized.at(-1)).toEqual({ count: 7 });

    dispatch?.({
      type: "DISPATCH",
      payload: {
        type: "IMPORT_STATE",
        nextLiftedState: { computedStates: [{ state: { count: 9 } }] },
      },
    });
    expect(store.getState().count).toBe(9);
    expect(sent.at(-1)).toBeNull();
  });

  test("honors the explicit paused status sent by the extension", () => {
    const sent: unknown[] = [];
    let dispatch: ((message: unknown) => void) | undefined;

    (globalThis as Record<string, unknown>).__REDUX_DEVTOOLS_EXTENSION__ = {
      connect: () => ({
        init: () => {},
        send: (action: unknown) => sent.push(action),
        subscribe: (listener: (message: unknown) => void) => {
          dispatch = listener;
        },
      }),
    };

    const store = createStore(() => ({ count: 0 }));
    const dev = devtools(store, { name: "counter" });

    dev.setState({ count: 1 });
    expect(sent).toHaveLength(1);

    dispatch?.({
      type: "DISPATCH",
      payload: { type: "PAUSE_RECORDING", status: true },
    });
    dev.setState({ count: 2 });
    expect(sent).toHaveLength(1);

    // A repeated "paused" status must not toggle recording back on.
    dispatch?.({
      type: "DISPATCH",
      payload: { type: "PAUSE_RECORDING", status: true },
    });
    dev.setState({ count: 3 });
    expect(sent).toHaveLength(1);

    dispatch?.({
      type: "DISPATCH",
      payload: { type: "PAUSE_RECORDING", status: false },
    });
    dev.setState({ count: 4 });
    expect(sent).toHaveLength(2);
  });

  test("cleanup unsubscribes and stops recording", () => {
    let unsubscribed = false;
    const sent: unknown[] = [];

    (globalThis as Record<string, unknown>).__REDUX_DEVTOOLS_EXTENSION__ = {
      connect: () => ({
        init: () => {},
        send: (action: unknown) => sent.push(action),
        subscribe: () => () => {
          unsubscribed = true;
        },
      }),
    };

    const store = createStore(() => ({ count: 0 }));
    const dev = devtools(store, { name: "counter" });

    dev.setState({ count: 1 });
    expect(sent).toHaveLength(1);

    dev.devtools.cleanup();
    expect(unsubscribed).toBe(true);

    dev.setState({ count: 2 });
    expect(sent).toHaveLength(1);
    expect(store.getState().count).toBe(2);
    expect(eventsOfType("store:action")).toHaveLength(1);
  });
});

describe("devtools disabled mode", () => {
  test("enabled: false wraps the store without events or Redux connection", () => {
    let connected = false;
    (globalThis as Record<string, unknown>).__REDUX_DEVTOOLS_EXTENSION__ = {
      connect: () => {
        connected = true;
        return {
          init: () => {},
          send: () => {},
          subscribe: () => {},
        };
      },
    };

    const store = createStore(() => ({ count: 0 }));
    const dev = devtools(store, { name: "counter", enabled: false });

    dev.setState({ count: 1 });
    dev.action("increment", () => dev.setState({ count: 2 }))();

    expect(connected).toBe(false);
    expect(store.getState().count).toBe(2);
    expect(eventsOfType("store:action")).toHaveLength(0);
  });

  test("a store that never opts in emits no store action events", () => {
    const store = createStore(() => ({ count: 0 }));
    store.setState({ count: 1 });

    expect(eventsOfType("store:action")).toHaveLength(0);
  });
});
