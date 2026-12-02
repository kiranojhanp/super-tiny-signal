import { describe, expect, test } from "bun:test";

import * as api from "../../src/index.js";
import { signal } from "../../src/core/signal.js";
import { batch, effect } from "../../src/core/effect.js";

/**
 * Feature-parity tracker.
 * `.failing` means "not implemented yet"; it flips to a normal failure as soon
 * as the feature lands, prompting removal of the marker.
 */
describe("feature parity", () => {
  test("signal() exposes the object API", () => {
    const sig = signal(0);

    expect(sig.value).toBe(0);
    sig.value = 1;
    expect(sig.value).toBe(1);
    expect(sig.peek()).toBe(1);
    expect(typeof sig.subscribe).toBe("function");
    expect(sig.brand).toBe(Symbol.for("super-tiny-signal"));
  });

  test("batch() returns the callback result", () => {
    expect(batch(() => 42)).toBe(42);
  });

  test("untracked() is exported", () => {
    expect(typeof (api as unknown as Record<string, unknown>).untracked).toBe(
      "function"
    );
  });

  test("action() is exported", () => {
    expect(typeof (api as unknown as Record<string, unknown>).action).toBe(
      "function"
    );
  });

  test.failing("asyncComputed() is exported", () => {
    expect(
      typeof (api as unknown as Record<string, unknown>).asyncComputed
    ).toBe("function");
  });

  test.failing("createModel() is exported", () => {
    expect(typeof (api as unknown as Record<string, unknown>).createModel).toBe(
      "function"
    );
  });

  test("effect disposers implement Symbol.dispose", () => {
    const dispose = effect(() => {});
    expect(
      typeof (dispose as unknown as Record<symbol, unknown>)[
        Symbol.dispose as unknown as symbol
      ]
    ).toBe("function");
    dispose();
  });
});
