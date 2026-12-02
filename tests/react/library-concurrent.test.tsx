import { afterEach, describe, expect, test } from "bun:test";
import { StrictMode, startTransition } from "react";

import {
  Provider,
  useSignalValue,
  useStoreValue,
} from "../../src/react/index.js";
import { signal } from "../../src/core/signal.js";
import { flushEffects } from "../../src/core/effect.js";
import { createStore } from "../../src/store/createStore.js";
import { act, cleanup, render } from "./harness.js";

afterEach(() => {
  cleanup();
});

describe("react adapter: concurrent rendering", () => {
  test("store snapshot fields are never torn", async () => {
    const store = createStore(() => ({ a: 1, b: 10 }));
    const renders: string[] = [];

    function View() {
      const state = useStoreValue(store);
      const rendered = `${state.a}:${state.b}`;
      renders.push(rendered);
      return <span data-testid="v">{rendered}</span>;
    }

    const view = render(<View />);
    renders.length = 0;

    await act(async () => {
      startTransition(() => {
        store.setState({ a: 2, b: 20 });
      });
      await flushEffects();
    });

    expect(view.getByTestId("v").textContent).toBe("2:20");
    for (const rendered of renders) {
      expect(["1:10", "2:20"]).toContain(rendered);
      const [a, b] = rendered.split(":").map(Number);
      expect(b).toBe(a * 10);
    }
  });

  test("hundreds of hook subscribers update together", async () => {
    const N = 200;
    const count = signal(0);

    function Cell() {
      return <span data-cell>{useSignalValue(count)}</span>;
    }

    const view = render(
      <div>
        {Array.from({ length: N }, (_, i) => (
          <Cell key={i} />
        ))}
      </div>
    );

    await act(async () => {
      count.value = 9;
      await flushEffects();
    });

    const cells = Array.from(view.container.querySelectorAll("[data-cell]"));
    expect(cells).toHaveLength(N);
    expect(cells.every((node) => node.textContent === "9")).toBe(true);
  });

  test("unmounting removes signal subscriptions", async () => {
    const count = signal(0);

    function View() {
      return <span>{useSignalValue(count)}</span>;
    }

    const view = render(
      <StrictMode>
        <Provider>
          <View />
        </Provider>
      </StrictMode>
    );

    expect((count as unknown as { _node: { firstSub: unknown } })._node.firstSub).not.toBeNull();
    view.unmount();
    await flushEffects();
    expect((count as unknown as { _node: { firstSub: unknown } })._node.firstSub).toBeNull();
  });
});
