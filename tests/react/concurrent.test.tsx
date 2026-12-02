import { afterEach, describe, expect, test } from "bun:test";
import { startTransition } from "react";

import { createStore } from "../../src/store/createStore.js";
import { flushEffects } from "../../src/core/effect.js";
import { act, cleanup, render } from "./harness.js";
import { createStoreAdapter, useExternalStore } from "./bindings.js";

afterEach(() => {
  cleanup();
});

type Snapshot = { a: number; b: number };

describe("concurrent rendering / tearing", () => {
  test("a component reading one snapshot never sees mixed fields", async () => {
    const store = createStore<Snapshot>(() => ({ a: 1, b: 10 }));
    const adapter = createStoreAdapter(store);

    const renders: string[] = [];

    function View() {
      const state = useExternalStore(adapter);
      const rendered = `${state.a}:${state.b}`;
      renders.push(rendered);
      return <span data-testid="v">{rendered}</span>;
    }

    const view = render(<View />);
    expect(view.getByTestId("v").textContent).toBe("1:10");

    renders.length = 0;
    await act(async () => {
      store.setState({ a: 2, b: 20 });
      await flushEffects();
    });

    expect(view.getByTestId("v").textContent).toBe("2:20");
    for (const snapshot of renders) {
      expect(["1:10", "2:20"]).toContain(snapshot);
      const [a, b] = snapshot.split(":").map(Number);
      expect(b).toBe(a * 10);
    }
    adapter.dispose();
  });

  test("sibling components converge on the same snapshot", async () => {
    const store = createStore<Snapshot>(() => ({ a: 0, b: 0 }));
    const adapter = createStoreAdapter(store);

    function Field({ field }: { field: keyof Snapshot }) {
      const state = useExternalStore(adapter);
      return <span data-field={field}>{state[field]}</span>;
    }

    const view = render(
      <div>
        {Array.from({ length: 50 }, (_, i) => (
          <Field key={i} field={i % 2 === 0 ? "a" : "b"} />
        ))}
      </div>
    );

    await act(async () => {
      store.setState({ a: 5, b: 50 });
      await flushEffects();
    });

    const aValues = Array.from(view.container.querySelectorAll('[data-field="a"]'));
    const bValues = Array.from(view.container.querySelectorAll('[data-field="b"]'));
    expect(aValues.every((node) => node.textContent === "5")).toBe(true);
    expect(bValues.every((node) => node.textContent === "50")).toBe(true);
    adapter.dispose();
  });

  test("transition updates commit a consistent snapshot", async () => {
    const store = createStore<Snapshot>(() => ({ a: 0, b: 0 }));
    const adapter = createStoreAdapter(store);

    function View() {
      const state = useExternalStore(adapter);
      return <span data-testid="v">{`${state.a}:${state.b}`}</span>;
    }

    const view = render(<View />);

    await act(async () => {
      startTransition(() => {
        store.setState({ a: 3, b: 30 });
      });
      await flushEffects();
    });

    expect(view.getByTestId("v").textContent).toBe("3:30");
    adapter.dispose();
  });

  test("a burst of updates ends in one consistent state", async () => {
    const store = createStore<Snapshot>(() => ({ a: 0, b: 0 }));
    const adapter = createStoreAdapter(store);

    function View() {
      const state = useExternalStore(adapter);
      return <span data-testid="v">{`${state.a}:${state.b}`}</span>;
    }

    const view = render(<View />);

    await act(async () => {
      for (let i = 1; i <= 200; i++) {
        store.setState({ a: i, b: i * 10 });
      }
      await flushEffects();
    });

    expect(view.getByTestId("v").textContent).toBe("200:2000");
    adapter.dispose();
  });
});
