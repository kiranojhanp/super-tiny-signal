import { afterEach, describe, expect, test } from "bun:test";
import { StrictMode, Suspense } from "react";
import { renderToString } from "react-dom/server";

import {
  Provider,
  useComputed,
  useComputedValue,
  useHydrateStore,
  useSetSignal,
  useSetState,
  useSignal,
  useSignalCallback,
  useSignalEffect,
  useSignalState,
  useSignalValue,
  useStore,
  useStoreCallback,
  useStoreHydration,
  useStoreSelector,
  useStoreState,
  useStoreValue,
} from "../../src/react/index.js";
import { signal, type Signal } from "../../src/core/signal.js";
import { flushEffects } from "../../src/core/effect.js";
import { createStore } from "../../src/store/createStore.js";
import { persist } from "../../src/persist/persist.js";
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
} from "./harness.js";

afterEach(() => {
  cleanup();
});

describe("react adapter: signals", () => {
  test("useSignalValue subscribes and updates", async () => {
    const count = signal(0);

    function View() {
      return <span data-testid="v">{useSignalValue(count)}</span>;
    }

    render(<View />);
    expect(screen.getByTestId("v").textContent).toBe("0");

    await act(async () => {
      count.value = 3;
      await flushEffects();
    });
    expect(screen.getByTestId("v").textContent).toBe("3");
  });

  test("useSignalValue works under StrictMode", async () => {
    const count = signal(0);

    function View() {
      return <span data-testid="v">{useSignalValue(count)}</span>;
    }

    render(
      <StrictMode>
        <View />
      </StrictMode>
    );

    await act(async () => {
      count.value = 7;
      await flushEffects();
    });
    expect(screen.getByTestId("v").textContent).toBe("7");
  });

  test("useSignal creates a stable signal and useState-style tuple", async () => {
    const seen: Array<Signal<number>> = [];

    function View() {
      const local = useSignal(1);
      const [value, setValue] = useSignalState(local);
      const set = useSetSignal(local);
      seen.push(local);
      return (
        <button data-testid="v" onClick={() => set((n) => n + 1)}>
          {value}:{typeof set === "function" ? "ok" : "bad"}
        </button>
      );
    }

    const view = render(<View />);
    expect(view.getByTestId("v").textContent).toBe("1:ok");
    expect(seen.length).toBeGreaterThan(0);
    const first = seen[0];
    expect(seen.every((s) => s === first)).toBe(true);
  });

  test("useComputed and useComputedValue track sources", async () => {
    const count = signal(2);
    let computeRuns = 0;

    function View() {
      const doubled = useComputed(() => {
        computeRuns++;
        return count.value * 2;
      });
      const quadrupled = useComputedValue(() => doubled.value * 2);
      return (
        <span data-testid="v">
          {doubled.value}:{quadrupled}
        </span>
      );
    }

    render(<View />);
    expect(screen.getByTestId("v").textContent).toBe("4:8");

    await act(async () => {
      count.value = 3;
      await flushEffects();
    });
    expect(screen.getByTestId("v").textContent).toBe("6:12");
    expect(computeRuns).toBeGreaterThan(1);
  });

  test("useSignalEffect runs after mount and cleans up", async () => {
    const count = signal(0);
    const seen: number[] = [];
    let cleanups = 0;

    function View() {
      useSignalEffect(() => {
        seen.push(count.value);
        return () => {
          cleanups++;
        };
      });
      return null;
    }

    const view = render(<View />);
    expect(seen).toEqual([0]);

    await act(async () => {
      count.value = 1;
      await flushEffects();
    });
    expect(seen).toEqual([0, 1]);

    view.unmount();
    // One cleanup for the rerun at count=1, one for unmount.
    expect(cleanups).toBe(2);
  });

  test("useSignalValue is safe during SSR", () => {
    const count = signal(9);

    function View() {
      return <span>{useSignalValue(count)}</span>;
    }

    expect(renderToString(<View />)).toContain("9");
  });
});

describe("react adapter: stores", () => {
  test("Provider supplies a store and useStoreValue reads it", async () => {
    const store = createStore(() => ({ count: 0, label: "ok" }));

    function View() {
      const state = useStoreValue();
      const setState = useSetState();
      return (
        <button data-testid="v" onClick={() => setState({ count: state.count + 1 })}>
          {state.count}:{state.label}
        </button>
      );
    }

    render(
      <Provider store={store}>
        <View />
      </Provider>
    );
    expect(screen.getByTestId("v").textContent).toBe("0:ok");

    await act(async () => {
      store.setState({ count: 5 });
      await flushEffects();
    });
    expect(screen.getByTestId("v").textContent).toBe("5:ok");
  });

  test("useStoreState returns state and a stable setter", async () => {
    const store = createStore(() => ({ count: 1 }));

    function View() {
      const [state, setState] = useStoreState(store);
      return (
        <button data-testid="v" onClick={() => setState({ count: state.count + 1 })}>
          {state.count}
        </button>
      );
    }

    const view = render(<View />);
    await act(async () => {
      view.getByTestId("v").click();
      await flushEffects();
    });
    expect(view.getByTestId("v").textContent).toBe("2");
  });

  test("useStoreSelector only re-renders when the selected slice changes", async () => {
    const store = createStore(() => ({ a: 1, b: 10 }));
    let renders = 0;

    function View() {
      const a = useStoreSelector((state: { a: number; b: number }) => state.a, store);
      renders++;
      return <span data-testid="v">{a}</span>;
    }

    const view = render(<View />);
    const initialRenders = renders;

    await act(async () => {
      store.setState({ b: 20 });
      await flushEffects();
    });
    expect(view.getByTestId("v").textContent).toBe("1");
    expect(renders).toBe(initialRenders);

    await act(async () => {
      store.setState({ a: 2 });
      await flushEffects();
    });
    expect(view.getByTestId("v").textContent).toBe("2");
    expect(renders).toBeGreaterThan(initialRenders);
  });

  test("useHydrateStore seeds a store once", async () => {
    const store = createStore(() => ({ count: 0 }));

    function View() {
      useHydrateStore({ count: 42 }, store);
      const state = useStoreValue(store);
      return <span data-testid="v">{state.count}</span>;
    }

    render(<View />);
    expect(screen.getByTestId("v").textContent).toBe("42");

    await act(async () => {
      store.setState({ count: 43 });
      await flushEffects();
    });
    expect(screen.getByTestId("v").textContent).toBe("43");
  });

  test("Provider works under StrictMode", async () => {
    const store = createStore(() => ({ count: 0 }));

    function View() {
      const state = useStoreValue();
      return <span data-testid="v">{state.count}</span>;
    }

    render(
      <StrictMode>
        <Provider store={store}>
          <View />
        </Provider>
      </StrictMode>
    );

    await act(async () => {
      store.setState({ count: 4 });
      await flushEffects();
    });
    expect(screen.getByTestId("v").textContent).toBe("4");
  });

  test("useStore uses explicit store over context", () => {
    const contextual = createStore(() => ({ value: "context" }));
    const explicit = createStore(() => ({ value: "explicit" }));

    const { result } = renderHook(() => useStore({ store: explicit }), {
      wrapper: ({ children }) => <Provider store={contextual}>{children}</Provider>,
    });

    expect(result.current).toBe(explicit);
  });

  test("store hooks are SSR-safe", () => {
    const store = createStore(() => ({ count: 7 }));

    function View() {
      const state = useStoreValue(store);
      return <span>{state.count}</span>;
    }

    expect(renderToString(<View />)).toContain("7");
  });
});

describe("react adapter: async hydration", () => {
  function deferredStore() {
    let resolveLoad: (() => void) | undefined;
    const storage = {
      getItem: () =>
        new Promise<unknown>((resolve) => {
          resolveLoad = () => resolve(JSON.stringify({ version: 1, state: { n: 5 } }));
        }),
      setItem: async () => {},
    };
    const store = createStore(
      persist(() => ({ n: 0 }), { name: "hydrate", storage, version: 1 })
    );
    return { store, resolve: () => resolveLoad?.() };
  }

  test("useStoreHydration reports async persist progress", async () => {
    const { store, resolve } = deferredStore();

    function View() {
      const hydrated = useStoreHydration(store);
      const state = useStoreValue(store);
      return (
        <span data-testid="v">
          {hydrated ? "ready" : "loading"}:{state.n}
        </span>
      );
    }

    render(<View />);
    expect(screen.getByTestId("v").textContent).toBe("loading:0");

    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
      resolve();
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(screen.getByTestId("v").textContent).toBe("ready:5");
  });

  test("useStoreValue can suspend until hydration", async () => {
    const { store, resolve } = deferredStore();

    function View() {
      const state = useStoreValue(store, { suspend: true });
      return <span data-testid="v">{state.n}</span>;
    }

    render(
      <Suspense fallback={<span data-testid="fallback">loading</span>}>
        <View />
      </Suspense>
    );
    expect(screen.getByTestId("fallback").textContent).toBe("loading");

    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
      resolve();
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(screen.getByTestId("v").textContent).toBe("5");
  });
});

describe("react adapter: imperative callbacks", () => {
  test("useStoreCallback and useSignalCallback expose get/set", () => {
    const store = createStore(() => ({ count: 1 }));
    const count = signal(1);

    const useCallbacks = () => {
      const storeCb = useStoreCallback(
        (get, set, delta: number) => {
          const next = get().count + delta;
          set({ count: next });
          return next;
        },
        store
      );
      const signalCb = useSignalCallback(
        count,
        (get, set, delta: number) => {
          const next = get() + delta;
          set(next);
          return next;
        }
      );
      return { storeCb, signalCb };
    };

    const { result } = renderHook(useCallbacks);
    expect(result.current.storeCb(2)).toBe(3);
    expect(store.getState().count).toBe(3);
    expect(result.current.signalCb(1)).toBe(2);
    expect(count.value).toBe(2);
  });
});
