import { afterEach, describe, expect, test } from "bun:test";

import { createStore } from "../../src/store/createStore.js";
import { useSignalValue } from "../../src/react/index.js";
import { flushEffects } from "../../src/core/effect.js";
import { act, cleanup, render, screen } from "./harness.js";

afterEach(() => {
  cleanup();
});

describe("react adapter: fine-grained store fields", () => {
  test("useSignalValue on a field only re-renders that field", async () => {
    const store = createStore(() => ({ a: 0, b: 0 }));
    let aRenders = 0;
    let bRenders = 0;

    function A() {
      aRenders++;
      return <span data-testid="a">{useSignalValue(store.a)}</span>;
    }

    function B() {
      bRenders++;
      return <span data-testid="b">{useSignalValue(store.b)}</span>;
    }

    render(
      <>
        <A />
        <B />
      </>
    );

    expect(screen.getByTestId("a").textContent).toBe("0");
    expect(screen.getByTestId("b").textContent).toBe("0");
    const bBefore = bRenders;

    await act(async () => {
      store.setState({ a: 1 });
      await flushEffects();
    });

    expect(screen.getByTestId("a").textContent).toBe("1");
    expect(screen.getByTestId("b").textContent).toBe("0");
    expect(bRenders).toBe(bBefore);

    await act(async () => {
      store.b.value = 2;
      await flushEffects();
    });

    expect(screen.getByTestId("b").textContent).toBe("2");
    expect(screen.getByTestId("a").textContent).toBe("1");
  });
});
