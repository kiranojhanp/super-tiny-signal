import { afterEach, describe, expect, test } from "bun:test";
import { StrictMode, startTransition } from "react";

import { Signal } from "../../src/core/signal.js";
import { flushEffects } from "../../src/core/effect.js";
import {
  act,
  cleanup,
  render,
  screen,
} from "./harness.js";
import { createSignalAdapter, useExternalStore } from "./bindings.js";

afterEach(() => {
  cleanup();
});

describe("useSyncExternalStore under StrictMode", () => {
  test("renders, updates and unsubscribes cleanly", async () => {
    const sig = new Signal(0);
    const adapter = createSignalAdapter(() => sig.value);

    function Counter() {
      const value = useExternalStore(adapter);
      return <span data-testid="value">{value}</span>;
    }

    const view = render(
      <StrictMode>
        <Counter />
      </StrictMode>
    );

    expect(screen.getByTestId("value").textContent).toBe("0");

    await act(async () => {
      sig.value = 1;
      await flushEffects();
    });
    expect(screen.getByTestId("value").textContent).toBe("1");

    await act(async () => {
      sig.value = 2;
      await flushEffects();
    });
    expect(screen.getByTestId("value").textContent).toBe("2");

    view.unmount();
    await flushEffects();

    expect(adapter.listenerCount).toBe(0);
    expect((sig as unknown as { _node: { firstSub: unknown } })._node.firstSub).toBeNull();
    adapter.dispose();
  });

  test("StrictMode double-subscribe is balanced", async () => {
    const sig = new Signal(0);
    const base = createSignalAdapter(() => sig.value);
    let subscribes = 0;
    let unsubscribes = 0;

    const adapter = {
      ...base,
      subscribe(listener: () => void) {
        subscribes++;
        const unsubscribe = base.subscribe(listener);
        return () => {
          unsubscribes++;
          unsubscribe();
        };
      },
    };

    function View() {
      const value = useExternalStore(adapter);
      return <span data-testid="v">{value}</span>;
    }

    const view = render(
      <StrictMode>
        <View />
      </StrictMode>
    );

    // StrictMode intentionally subscribes twice and unsubscribes once.
    expect(subscribes).toBeGreaterThanOrEqual(2);
    expect(subscribes - unsubscribes).toBe(1);

    await act(async () => {
      sig.value = 7;
      await flushEffects();
    });
    expect(screen.getByTestId("v").textContent).toBe("7");
    expect(subscribes - unsubscribes).toBe(1);

    view.unmount();
    await flushEffects();
    expect(subscribes).toBe(unsubscribes);
    expect(adapter.listenerCount).toBe(0);
    adapter.dispose();
  });

  test("rapid updates never leave a duplicate subscription", async () => {
    const sig = new Signal(0);
    const adapter = createSignalAdapter(() => sig.value);

    function View() {
      const value = useExternalStore(adapter);
      return <span data-testid="v">{value}</span>;
    }

    render(
      <StrictMode>
        <View />
      </StrictMode>
    );

    for (let i = 1; i <= 25; i++) {
      await act(async () => {
        sig.value = i;
        await flushEffects();
      });
    }

    expect(screen.getByTestId("v").textContent).toBe("25");
    expect(adapter.listenerCount).toBe(1);
    adapter.dispose();
  });

  test("mount/unmount cycles do not leak listeners or effect bindings", async () => {
    const sig = new Signal(0);
    const adapter = createSignalAdapter(() => sig.value);

    function View() {
      const value = useExternalStore(adapter);
      return <span data-testid="v">{value}</span>;
    }

    for (let i = 0; i < 100; i++) {
      const view = render(
        <StrictMode>
          <View />
        </StrictMode>
      );
      view.unmount();
    }

    await flushEffects();
    expect(adapter.listenerCount).toBe(0);
    expect((sig as unknown as { _node: { firstSub: unknown } })._node.firstSub).toBeNull();
    adapter.dispose();
  });

  test("transition updates still produce a consistent final render", async () => {
    const sig = new Signal(0);
    const adapter = createSignalAdapter(() => sig.value);

    function View() {
      const value = useExternalStore(adapter);
      return <span data-testid="v">{value}</span>;
    }

    render(
      <StrictMode>
        <View />
      </StrictMode>
    );

    await act(async () => {
      startTransition(() => {
        sig.value = 42;
      });
      await flushEffects();
    });

    expect(screen.getByTestId("v").textContent).toBe("42");
    adapter.dispose();
  });
});
