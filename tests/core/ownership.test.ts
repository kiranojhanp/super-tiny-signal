import { describe, expect, test } from "bun:test";
import { signal } from "../../src/core/signal.js";
import { effect } from "../../src/core/effect.js";
import { createRoot, onCleanup, runWithOwner, getOwner } from "../../src/core/owner.js";

describe("ownership", () => {
  test("nested effects are disposed when the parent re-runs", () => {
    const show = signal(true);
    const count = signal(0);
    let innerRuns = 0;

    const stopOuter = effect(() => {
      if (show.value) {
        effect(() => {
          count.value;
          innerRuns++;
        });
      }
    });

    expect(innerRuns).toBe(1);

    // The inner effect is recreated on every outer run, but the old one must
    // stop first, so writing count runs exactly one inner effect.
    show.value = false;
    count.value = 1;
    expect(innerRuns).toBe(1);

    count.value = 2;
    expect(innerRuns).toBe(1);

    stopOuter();
    count.value = 3;
    expect(innerRuns).toBe(1);
  });

  test("nested effects are disposed when the parent is disposed", () => {
    const count = signal(0);
    let innerRuns = 0;

    const stopOuter = effect(() => {
      effect(() => {
        count.value;
        innerRuns++;
      });
    });

    expect(innerRuns).toBe(1);
    stopOuter();

    count.value = 1;
    expect(innerRuns).toBe(1);
  });

  test("onCleanup runs before the next run and on disposal", () => {
    const count = signal(0);
    const events: string[] = [];

    const stop = effect(() => {
      const value = count.value;
      events.push(`run:${value}`);
      onCleanup(() => events.push(`cleanup:${value}`));
    });

    expect(events).toEqual(["run:0"]);

    count.value = 1;
    expect(events).toEqual(["run:0", "cleanup:0", "run:1"]);

    stop();
    expect(events).toEqual(["run:0", "cleanup:0", "run:1", "cleanup:1"]);
  });

  test("cleanups run in reverse registration order", () => {
    const events: string[] = [];
    const stop = effect(() => {
      onCleanup(() => events.push("first"));
      onCleanup(() => events.push("second"));
      onCleanup(() => events.push("third"));
    });

    stop();
    expect(events).toEqual(["third", "second", "first"]);
  });

  test("a failing cleanup does not stop the remaining cleanups", () => {
    const events: string[] = [];
    const originalError = console.error;
    console.error = () => {};

    try {
      const stop = effect(() => {
        onCleanup(() => events.push("first"));
        onCleanup(() => {
          throw new Error("boom");
        });
        onCleanup(() => events.push("third"));
      });

      stop();
      expect(events).toEqual(["third", "first"]);
    } finally {
      console.error = originalError;
    }
  });

  test("createRoot disposes everything it owns", () => {
    const count = signal(0);
    let runs = 0;
    const events: string[] = [];

    const result = createRoot((dispose) => {
      effect(() => {
        count.value;
        runs++;
      });
      onCleanup(() => events.push("root cleanup"));
      return { dispose };
    });

    expect(runs).toBe(1);
    expect(getOwner()).toBeNull();

    result.dispose();
    count.value = 1;

    expect(runs).toBe(1);
    expect(events).toEqual(["root cleanup"]);
  });

  test("createRoot disposes a failed setup", () => {
    const count = signal(0);
    let runs = 0;

    expect(() =>
      createRoot(() => {
        effect(() => {
          count.value;
          runs++;
        });
        throw new Error("setup failed");
      })
    ).toThrow("setup failed");

    count.value = 1;
    expect(runs).toBe(1);
  });

  test("onCleanup outside an owner throws", () => {
    expect(() => onCleanup(() => {})).toThrow(/effect or createRoot/);
  });

  test("runWithOwner reattaches work to an owner", () => {
    let disposeRoot = () => {};
    let cleaned = false;
    const owner = createRoot((dispose) => {
      disposeRoot = dispose;
      return getOwner();
    });

    runWithOwner(owner, () => {
      onCleanup(() => {
        cleaned = true;
      });
    });

    expect(cleaned).toBe(false);
    disposeRoot();
    expect(cleaned).toBe(true);
  });

  test("an effect cleanup can register owner cleanup", () => {
    const count = signal(0);
    const events: string[] = [];

    const stop = effect(() => {
      const value = count.value;
      onCleanup(() => {
        events.push(`onCleanup:${value}`);
      });
      return () => {
        events.push(`return:${value}`);
      };
    });

    count.value = 1;
    stop();

    expect(events).toEqual([
      "return:0",
      "onCleanup:0",
      "return:1",
      "onCleanup:1",
    ]);
  });
});
