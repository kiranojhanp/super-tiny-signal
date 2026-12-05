import { describe, expect, test } from "bun:test";
import { computed } from "../../src/core/computed.js";
import { effect } from "../../src/core/effect.js";
import { signal } from "../../src/core/signal.js";

type NodeView = {
  _node: {
    firstDep: unknown;
    firstSub: unknown;
  };
};

function nodeOf(value: unknown): NodeView["_node"] {
  return (value as NodeView)._node;
}

describe("computed lifecycle", () => {
  test("detaches from its sources when the last observer is disposed", () => {
    const source = signal(1);
    const doubled = computed(() => source.value * 2);
    const stop = effect(() => void doubled.value);

    expect(nodeOf(source).firstSub).not.toBeNull();
    expect(nodeOf(doubled).firstDep).not.toBeNull();

    stop();

    expect(nodeOf(source).firstSub).toBeNull();
    expect(nodeOf(doubled).firstDep).toBeNull();
  });

  test("stays attached while another observer remains", () => {
    const source = signal(1);
    const doubled = computed(() => source.value * 2);
    const stopLeft = effect(() => void doubled.value);
    const stopRight = effect(() => void doubled.value);

    stopLeft();
    expect(nodeOf(source).firstSub).not.toBeNull();

    stopRight();
    expect(nodeOf(source).firstSub).toBeNull();
  });

  test("recomputes correctly after being detached", () => {
    const source = signal(1);
    const doubled = computed(() => source.value * 2);
    const stop = effect(() => void doubled.value);

    stop();
    source.value = 5;

    expect(doubled.value).toBe(10);
    expect(nodeOf(doubled).firstDep).not.toBeNull();
  });

  test("detaching a computed cascades to upstream computeds", () => {
    const source = signal(1);
    const doubled = computed(() => source.value * 2);
    const plusOne = computed(() => doubled.value + 1);
    const stop = effect(() => void plusOne.value);

    expect(nodeOf(source).firstSub).not.toBeNull();

    stop();

    expect(nodeOf(plusOne).firstDep).toBeNull();
    expect(nodeOf(doubled).firstDep).toBeNull();
    expect(nodeOf(source).firstSub).toBeNull();
  });

  test("direct reads stay memoized without an observer", () => {
    const source = signal(1);
    let runs = 0;
    const doubled = computed(() => {
      runs++;
      return source.value * 2;
    });

    expect(doubled.value).toBe(2);
    expect(doubled.value).toBe(2);
    expect(runs).toBe(1);

    source.value = 2;
    expect(doubled.value).toBe(4);
    expect(doubled.value).toBe(4);
    expect(runs).toBe(2);
  });

  test("disposing an eager computed detaches it", () => {
    const source = signal(1);
    const doubled = computed(() => source.value * 2, { eager: true });

    expect(nodeOf(source).firstSub).not.toBeNull();

    doubled.dispose();

    expect(nodeOf(source).firstSub).toBeNull();
    expect(nodeOf(doubled).firstDep).toBeNull();
  });

  test("disposing an unobserved direct-read computed detaches it", () => {
    const source = signal(1);
    const doubled = computed(() => source.value * 2);

    expect(doubled.value).toBe(2);
    expect(nodeOf(source).firstSub).not.toBeNull();

    doubled.dispose();

    expect(nodeOf(source).firstSub).toBeNull();
    expect(nodeOf(doubled).firstDep).toBeNull();

    source.value = 3;
    expect(doubled.value).toBe(6);
  });

  test("disposing a computed with observers leaves them attached", () => {
    const source = signal(1);
    const doubled = computed(() => source.value * 2);
    const stop = effect(() => void doubled.value);

    doubled.dispose();

    expect(nodeOf(source).firstSub).not.toBeNull();
    stop();
    expect(nodeOf(source).firstSub).toBeNull();
  });

  test("equals applies after the first value even when it is undefined", () => {
    const source = signal(0);
    let comparisons = 0;
    const view = computed(
      () => (source.value === 0 ? undefined : "ready"),
      {
        equals: () => {
          comparisons++;
          return true;
        },
      }
    );

    const seen: Array<string | undefined> = [];
    const stop = effect(() => {
      seen.push(view.value);
    });

    source.value = 1;

    expect(comparisons).toBe(1);
    expect(seen).toEqual([undefined]);

    stop();
  });
});
