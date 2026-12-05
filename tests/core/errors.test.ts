import { describe, expect, test } from "bun:test";
import { ReactiveError, isCycleError } from "../../src/core/errors.js";
import { TimeoutError } from "../../src/core/until.js";

describe("reactive errors", () => {
  test("carry stable codes", () => {
    expect(new ReactiveError("CYCLE", "Cycle detected").code).toBe("CYCLE");
    expect(
      new ReactiveError("EVALUATION_DEPTH", "Computed evaluation depth").code
    ).toBe("EVALUATION_DEPTH");
    expect(new ReactiveError("EFFECT_FLUSH", "Effect flush").code).toBe(
      "EFFECT_FLUSH"
    );
    expect(new ReactiveError("LISTENER_FLUSH", "Listener flush").code).toBe(
      "LISTENER_FLUSH"
    );
    expect(new TimeoutError().code).toBe("TIMEOUT");
  });

  test("are Error instances with a useful name", () => {
    const error = new ReactiveError("CYCLE", "Cycle detected");
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("ReactiveError");
  });

  test("isCycleError uses codes instead of message text", () => {
    expect(isCycleError(new ReactiveError("CYCLE", "Cycle detected"))).toBe(
      true
    );
    expect(
      isCycleError(new ReactiveError("EFFECT_FLUSH", "Effect flush"))
    ).toBe(true);
    expect(
      isCycleError(new ReactiveError("LISTENER_FLUSH", "Listener flush"))
    ).toBe(true);
    expect(isCycleError(new Error("Cycle detected"))).toBe(false);
    expect(isCycleError(new TimeoutError())).toBe(false);
  });
});
