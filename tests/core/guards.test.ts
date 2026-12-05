import { describe, expect, test } from "bun:test";
import { isComputed, computed } from "../../src/core/computed.js";
import { isSignal, signal } from "../../src/core/signal.js";

describe("signal guards", () => {
  test("isSignal identifies writable signals", () => {
    expect(isSignal(signal(1))).toBe(true);
    expect(isSignal(1)).toBe(false);
    expect(isSignal({})).toBe(false);
  });

  test("isComputed identifies computed values", () => {
    const value = computed(() => 1);

    expect(isComputed(value)).toBe(true);
    expect(isComputed(signal(1))).toBe(false);
    expect(isComputed(null)).toBe(false);
  });

  test("isSignal also accepts a computed as a readable value", () => {
    const value = computed(() => 1);
    expect(isSignal(value)).toBe(true);
  });
});
