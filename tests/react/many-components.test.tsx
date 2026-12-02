import { afterEach, describe, expect, test } from "bun:test";

import { Signal } from "../../src/core/signal.js";
import { flushEffects } from "../../src/core/effect.js";
import { act, cleanup, render } from "./harness.js";
import { createSignalAdapter, useExternalStore } from "./bindings.js";

afterEach(() => {
  cleanup();
});

describe("many React subscribers", () => {
  test("300 components subscribe to one signal and all update", async () => {
    const N = 300;
    const sig = new Signal(0);
    const adapter = createSignalAdapter(() => sig.value);

    function Cell({ index }: { index: number }) {
      const value = useExternalStore(adapter);
      return <span data-cell={index}>{value}</span>;
    }

    const start = performance.now();
    const view = render(
      <div>
        {Array.from({ length: N }, (_, i) => (
          <Cell key={i} index={i} />
        ))}
      </div>
    );
    const renderMs = performance.now() - start;

    const updateStart = performance.now();
    await act(async () => {
      sig.value = 9;
      await flushEffects();
    });
    const updateMs = performance.now() - updateStart;

    const cells = Array.from(view.container.querySelectorAll("[data-cell]"));
    expect(cells).toHaveLength(N);
    expect(cells.every((node) => node.textContent === "9")).toBe(true);
    expect(adapter.listenerCount).toBe(N);
    console.log(
      `[perf][react] ${N} subscribers render=${renderMs.toFixed(1)}ms update=${updateMs.toFixed(1)}ms`
    );

    view.unmount();
    await flushEffects();
    expect(adapter.listenerCount).toBe(0);
    expect((sig as unknown as { _node: { firstSub: unknown } })._node.firstSub).toBeNull();
    adapter.dispose();
  });

  test("unmounting 1,000 subscriptions leaves no bindings behind", async () => {
    const N = 1000;
    const sig = new Signal(0);
    const adapter = createSignalAdapter(() => sig.value);

    function Cell() {
      const value = useExternalStore(adapter);
      return <span>{value}</span>;
    }

    const view = render(
      <div>
        {Array.from({ length: N }, (_, i) => (
          <Cell key={i} />
        ))}
      </div>
    );

    expect(adapter.listenerCount).toBe(N);
    view.unmount();
    await flushEffects();

    expect(adapter.listenerCount).toBe(0);
    expect((sig as unknown as { _node: { firstSub: unknown } })._node.firstSub).toBeNull();
    adapter.dispose();
  });
});
