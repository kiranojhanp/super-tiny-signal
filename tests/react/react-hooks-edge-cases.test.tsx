import { afterEach, describe, expect, test } from "bun:test";
import { StrictMode } from "react";
import { renderToString } from "react-dom/server";

import {
  Provider,
  useComputedValue,
  useHydrateStore,
  useSetState,
  useSignalCallback,
  useSignalValue,
  useStoreCallback,
  useShallow,
  useStoreSelector,
  useStoreValue,
} from "../../src/react/index.js";
import { signal } from "../../src/core/signal.js";
import { flushEffects } from "../../src/core/effect.js";
import { createStore } from "../../src/store/createStore.js";
import { act, cleanup, render, renderHook, screen } from "./harness.js";

afterEach(() => {
  cleanup();
});

describe("react hooks edge cases: provider isolation", () => {
  test("two Providers isolate their stores", async () => {
    const left = createStore(() => ({ count: 1 }));
    const right = createStore(() => ({ count: 10 }));

    function View({ testId }: { testId: string }) {
      const state = useStoreValue();
      return <span data-testid={testId}>{state.count}</span>;
    }

    const view = render(
      <div>
        <Provider store={left}>
          <View testId="left" />
        </Provider>
        <Provider store={right}>
          <View testId="right" />
        </Provider>
      </div>
    );

    await act(async () => {
      left.setState({ count: 2 });
      await flushEffects();
    });

    expect(view.getByTestId("left").textContent).toBe("2");
    expect(view.getByTestId("right").textContent).toBe("10");
  });

  test("nested Providers override the outer store", () => {
    const outer = createStore(() => ({ value: "outer" }));
    const inner = createStore(() => ({ value: "inner" }));

    function View() {
      return <span data-testid="v">{useStoreValue().value}</span>;
    }

    render(
      <Provider store={outer}>
        <Provider store={inner}>
          <View />
        </Provider>
      </Provider>
    );

    expect(screen.getByTestId("v").textContent).toBe("inner");
  });

  test("changing the store prop resubscribes to the new store", async () => {
    const first = createStore(() => ({ value: 1 }));
    const second = createStore(() => ({ value: 2 }));

    function View({ store }: { store: typeof first }) {
      return <span data-testid="v">{useStoreValue(store).value}</span>;
    }

    const view = render(<View store={first} />);
    expect(view.getByTestId("v").textContent).toBe("1");

    view.rerender(<View store={second} />);
    expect(view.getByTestId("v").textContent).toBe("2");

    await act(async () => {
      first.setState({ value: 100 });
      await flushEffects();
    });
    expect(view.getByTestId("v").textContent).toBe("2");
  });

  test("a remount after an unmounted update reads the latest state", async () => {
    const store = createStore(() => ({ count: 0 }));

    function View() {
      return <span data-testid="v">{useStoreValue(store).count}</span>;
    }

    const view = render(<View />);
    view.unmount();

    store.setState({ count: 5 });
    await flushEffects();

    render(<View />);
    expect(screen.getByTestId("v").textContent).toBe("5");
  });
});

describe("react hooks edge cases: selectors and hydration", () => {
  test("selector respects a custom equality function", async () => {
    const store = createStore(() => ({ items: [1, 2] }));
    let renders = 0;

    function View() {
      const length = useStoreSelector(
        (state: { items: number[] }) => state.items,
        store,
        (a, b) => a.length === b.length
      );
      renders++;
      return <span data-testid="v">{length.length}</span>;
    }

    const view = render(<View />);
    const initialRenders = renders;

    await act(async () => {
      store.setState({ items: [3, 4] }); // same length, equal by comparator
      await flushEffects();
    });
    expect(renders).toBe(initialRenders);

    await act(async () => {
      store.setState({ items: [3, 4, 5] });
      await flushEffects();
    });
    expect(view.getByTestId("v").textContent).toBe("3");
    expect(renders).toBeGreaterThan(initialRenders);
  });

  test("changing the selector updates the selected value", async () => {
    const store = createStore(() => ({ a: 1, b: 2 }));

    function View({ keyName }: { keyName: "a" | "b" }) {
      const value = useStoreSelector(
        (state: { a: number; b: number }) => state[keyName],
        store
      );
      return <span data-testid="v">{value}</span>;
    }

    const view = render(<View keyName="a" />);
    expect(view.getByTestId("v").textContent).toBe("1");

    view.rerender(<View keyName="b" />);
    expect(view.getByTestId("v").textContent).toBe("2");
  });

  test("useHydrateStore hydrates once and supports forced hydration", async () => {
    const store = createStore(() => ({ count: 0 }));

    function View({ count }: { count: number }) {
      useHydrateStore({ count }, store);
      const state = useStoreValue(store);
      return <span data-testid="v">{state.count}</span>;
    }

    const view = render(<View count={5} />);
    expect(view.getByTestId("v").textContent).toBe("5");

    view.rerender(<View count={9} />);
    expect(view.getByTestId("v").textContent).toBe("5");

    function Forced({ count }: { count: number }) {
      useHydrateStore({ count }, store, { dangerouslyForceHydrate: true });
      const state = useStoreValue(store);
      return <span data-testid="v">{state.count}</span>;
    }

    await act(async () => {
      view.rerender(<Forced count={11} />);
      await flushEffects();
    });
    expect(view.getByTestId("v").textContent).toBe("11");
  });

  test("Provider output is SSR-safe", () => {
    const store = createStore(() => ({ count: 7 }));

    function View() {
      return <span>{useStoreValue().count}</span>;
    }

    const html = renderToString(
      <Provider store={store}>
        <View />
      </Provider>
    );
    expect(html).toContain("7");
  });
});

describe("react hooks edge cases: callbacks and derived reads", () => {
  test("useStoreCallback keeps a stable identity", () => {
    const store = createStore(() => ({ count: 1 }));

    const callback = (get: () => { count: number }, set: (state: { count: number }) => void, delta: number) => {
      const next = get().count + delta;
      set({ count: next });
      return next;
    };

    const { result, rerender } = renderHook(() =>
      useStoreCallback(callback, store)
    );

    const first = result.current;
    act(() => {
      expect(first(1)).toBe(2);
    });
    expect(store.getState().count).toBe(2);

    rerender();
    expect(result.current).toBe(first);
  });

  test("useSignalCallback keeps a stable identity and sees current values", () => {
    const count = signal(1);

    const callback = (get: () => number, set: (next: number) => void, delta: number) => {
      const next = get() + delta;
      set(next);
      return next;
    };

    const { result, rerender } = renderHook(() =>
      useSignalCallback(count, callback)
    );

    const first = result.current;
    act(() => {
      expect(first(1)).toBe(2);
    });
    expect(count.value).toBe(2);

    rerender();
    expect(result.current).toBe(first);
    act(() => {
      expect(result.current(1)).toBe(3);
    });
    expect(count.value).toBe(3);
  });

  test("useSignalValue accepts a derived getter", async () => {
    const count = signal(2);

    function View() {
      return <span data-testid="v">{useSignalValue(() => count.value * 3)}</span>;
    }

    render(<View />);
    expect(screen.getByTestId("v").textContent).toBe("6");

    await act(async () => {
      count.value = 4;
      await flushEffects();
    });
    expect(screen.getByTestId("v").textContent).toBe("12");
  });

  test("useComputedValue uses the latest closure when a dependency changes", async () => {
    const count = signal(2);

    function View({ multiplier }: { multiplier: number }) {
      const value = useComputedValue(() => count.value * multiplier);
      return <span data-testid="v">{value}</span>;
    }

    const view = render(<View multiplier={2} />);
    expect(view.getByTestId("v").textContent).toBe("4");

    view.rerender(<View multiplier={3} />);
    // The computed is still cached; the next dependency change recomputes
    // with the latest closure.
    await act(async () => {
      count.value = 3;
      await flushEffects();
    });
    expect(view.getByTestId("v").textContent).toBe("9");
  });

  test("StrictMode keeps a single active signal subscription", async () => {
    const count = signal(0);

    function View() {
      return <span data-testid="v">{useSignalValue(count)}</span>;
    }

    const view = render(
      <StrictMode>
        <View />
      </StrictMode>
    );

    await act(async () => {
      count.value = 1;
      await flushEffects();
    });
    expect(view.getByTestId("v").textContent).toBe("1");
    expect(
      (count as unknown as { _node: { firstSub: { nextSub: unknown } | null } })
        ._node.firstSub?.nextSub
    ).toBeNull();
  });
});

describe("react hooks edge cases: shallow selectors", () => {
  test("useShallow skips renders when a selected object is shallow-equal", async () => {
    const store = createStore(() => ({ a: 1, b: 2, c: 0 }));
    let renders = 0;

    function View() {
      const selected = useStoreSelector(
        useShallow((state: { a: number; b: number; c: number }) => ({
          a: state.a,
          b: state.b,
        })),
        store
      );
      renders++;
      return <span data-testid="v">{selected.a}:{selected.b}</span>;
    }

    const view = render(<View />);
    const initial = renders;

    await act(async () => {
      store.setState({ c: 1 });
      await flushEffects();
    });
    expect(renders).toBe(initial);

    await act(async () => {
      store.setState({ a: 3 });
      await flushEffects();
    });
    expect(view.getByTestId("v").textContent).toBe("3:2");
    expect(renders).toBeGreaterThan(initial);
  });
});

describe("react hooks edge cases: selector store switching", () => {
  test("changing the store prop resubscribes the selector", async () => {
    const first = createStore(() => ({ value: 1 }));
    const second = createStore(() => ({ value: 2 }));

    function View({ store }: { store: typeof first }) {
      const value = useStoreSelector(
        (state: { value: number }) => state.value,
        store
      );
      return <span data-testid="v">{value}</span>;
    }

    const view = render(<View store={first} />);
    expect(view.getByTestId("v").textContent).toBe("1");

    view.rerender(<View store={second} />);
    expect(view.getByTestId("v").textContent).toBe("2");

    await act(async () => {
      first.setState({ value: 100 });
      await flushEffects();
    });
    expect(view.getByTestId("v").textContent).toBe("2");
  });
});
