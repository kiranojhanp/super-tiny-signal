import { afterEach, describe, expect, test } from "bun:test";
import { StrictMode } from "react";

import { useAsyncComputed } from "../../src/react/index.js";
import { signal } from "../../src/core/signal.js";
import { act, cleanup, render, renderHook, screen } from "./harness.js";

afterEach(() => {
  cleanup();
});

async function flush(ms = 10): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

describe("react adapter: useAsyncComputed", () => {
  test("exposes value, pending, error, refresh, and recovers from failure", async () => {
    const source = signal(0);
    let runs = 0;

    const { result } = renderHook(() =>
      useAsyncComputed(async () => {
        runs++;
        const current = source.value;
        await new Promise((resolve) => setTimeout(resolve, 2));
        if (current === 2) throw new Error("boom");
        return current * 10;
      })
    );

    await flush();
    expect(result.current.value).toBe(0);
    expect(result.current.pending).toBe(false);
    expect(result.current.error).toBeUndefined();

    await act(async () => {
      source.value = 1;
    });
    await flush();
    expect(result.current.value).toBe(10);

    await act(async () => {
      source.value = 2;
    });
    await flush();
    expect(result.current.error).toBeInstanceOf(Error);
    expect(result.current.value).toBe(10);

    await act(async () => {
      source.value = 3;
    });
    await flush();
    expect(result.current.value).toBe(30);
    expect(result.current.error).toBeUndefined();

    const runsBeforeRefresh = runs;
    await act(async () => {
      result.current.refresh();
    });
    await flush();
    expect(runs).toBeGreaterThan(runsBeforeRefresh);
    expect(result.current.value).toBe(30);
  });

  test("works under StrictMode and tracks dependency changes", async () => {
    const source = signal(1);

    function View() {
      const { value, pending } = useAsyncComputed(async () => {
        const current = source.value;
        await new Promise((resolve) => setTimeout(resolve, 1));
        return current * 2;
      });
      return <span data-testid="v">{pending ? "pending" : value}</span>;
    }

    render(
      <StrictMode>
        <View />
      </StrictMode>
    );

    await flush();
    expect(screen.getByTestId("v").textContent).toBe("2");

    await act(async () => {
      source.value = 2;
    });
    await flush();
    expect(screen.getByTestId("v").textContent).toBe("4");
  });

  test("aborts the in-flight run on unmount", async () => {
    let captured: AbortSignal | undefined;

    const { unmount } = renderHook(() =>
      useAsyncComputed((signal) => {
        captured = signal;
        return new Promise<string>(() => {});
      })
    );

    await flush(0);
    expect(captured).toBeDefined();
    expect(captured!.aborted).toBe(false);
    unmount();
    expect(captured!.aborted).toBe(true);
  });
});
