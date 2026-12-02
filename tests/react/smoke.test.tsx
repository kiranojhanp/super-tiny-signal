import { afterEach, describe, expect, test } from "bun:test";
import { StrictMode } from "react";

import { Signal } from "../../src/core/signal.js";
import { flushEffects } from "../../src/core/effect.js";
import { act, cleanup, render, screen } from "./harness.js";
import { createSignalAdapter, useExternalStore } from "./bindings.js";

afterEach(() => {
  cleanup();
});

describe("react harness smoke", () => {
  test("renders and updates a signal under StrictMode", async () => {
    const sig = new Signal(0);
    const adapter = createSignalAdapter(() => sig.value);

    function Counter() {
      const value = useExternalStore(adapter);
      return <span data-testid="value">{value}</span>;
    }

    render(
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
    adapter.dispose();
  });
});
