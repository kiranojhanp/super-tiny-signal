import { describe, expect, test } from "bun:test";

import { signal } from "../../src/core/signal.js";
import { computed } from "../../src/core/computed.js";
import { batch, effect, flushEffects } from "../../src/core/effect.js";

type Node = {
  firstSub: Edge | null;
  nextSub: Edge | null;
  firstDep: Edge | null;
  nextDep: Edge | null;
  to?: unknown;
};
type Edge = {
  from: Node;
  to: Node;
  nextSub: Edge | null;
  nextDep: Edge | null;
};
type Reactive = { _node: Node };

const nodeOf = (value: unknown): Node => (value as Reactive)._node;

function subscriberEdges(node: Node): Edge[] {
  const edges: Edge[] = [];
  const seen = new Set<Edge>();
  for (let edge = node.firstSub; edge !== null && !seen.has(edge); edge = edge.nextSub) {
    seen.add(edge);
    edges.push(edge);
  }
  return edges;
}

function sourceCount(node: Node): number {
  return subscriberEdges(node).length;
}

describe("graph integrity: subscriptions", () => {
  test("duplicate reads create one dependency edge", () => {
    const source = signal(1);
    effect(() => {
      source.value;
      source.value;
    });

    expect(sourceCount(nodeOf(source))).toBe(1);
  });

  test("disposing an effect removes every subscriber edge", () => {
    const a = signal(0);
    const b = signal(0);
    const dispose = effect(() => {
      a.value;
      b.value;
    });

    expect(sourceCount(nodeOf(a))).toBe(1);
    expect(sourceCount(nodeOf(b))).toBe(1);

    dispose();
    expect(sourceCount(nodeOf(a))).toBe(0);
    expect(sourceCount(nodeOf(b))).toBe(0);
  });

  test("disposing one sibling leaves the other subscribed", async () => {
    const source = signal(0);
    let otherRuns = 0;
    const disposeFirst = effect(() => {
      source.value;
    });
    effect(() => {
      source.value;
      otherRuns++;
    });

    expect(sourceCount(nodeOf(source))).toBe(2);
    disposeFirst();
    expect(sourceCount(nodeOf(source))).toBe(1);

    source.value = 1;
    await flushEffects();
    expect(otherRuns).toBe(2);
  });

  test("a throwing first run leaves no subscriber edge", () => {
    const source = signal(0);
    expect(() =>
      effect(() => {
        source.value;
        throw new Error("first run");
      })
    ).toThrow("first run");

    expect(sourceCount(nodeOf(source))).toBe(0);
  });

  test("a conditional dependency removes the abandoned source edge", async () => {
    const useA = signal(true);
    const a = signal(1);
    const b = signal(10);
    const chosen = computed(() => (useA.value ? a.value : b.value));
    effect(() => {
      chosen.value;
    });

    expect(sourceCount(nodeOf(a))).toBe(1);
    useA.value = false;
    await flushEffects();

    expect(sourceCount(nodeOf(a))).toBe(0);
    expect(sourceCount(nodeOf(b))).toBe(1);
  });

  test("disposing a queued effect inside a batch leaves no edge", () => {
    const source = signal(0);
    const dispose = effect(() => {
      source.value;
    });

    batch(() => {
      source.value = 1;
      dispose();
    });

    expect(sourceCount(nodeOf(source))).toBe(0);
  });

  test("an effect that disposes itself leaves no source edge", () => {
    const source = signal(0);
    let dispose: (() => void) | undefined;
    dispose = effect(() => {
      source.value;
      if (source.value === 1) dispose?.();
    });

    source.value = 1;
    expect(sourceCount(nodeOf(source))).toBe(0);
    source.value = 2;
    expect(source.value).toBe(2);
  });
});

describe("graph integrity: computed recovery", () => {
  test("a computed that throws keeps its committed source edge and recovers", async () => {
    const source = signal(0);
    const memo = computed(() => {
      if (source.value === 0) throw new Error("nope");
      return source.value;
    });

    let runs = 0;
    let value = -1;
    effect(() => {
      runs++;
      try {
        value = memo.value;
      } catch {
        value = -1;
      }
    });

    expect(sourceCount(nodeOf(source))).toBe(1);
    source.value = 1;
    await flushEffects();

    expect(value).toBe(1);
    expect(runs).toBe(2);
  });

  test("a computed keeps at most one edge per source after repeated reads", () => {
    const a = signal(1);
    const b = signal(2);
    const memo = computed(() => {
      a.value;
      a.value;
      b.value;
      return a.value + b.value;
    });

    memo.value;
    expect(sourceCount(nodeOf(a))).toBe(1);
    expect(sourceCount(nodeOf(b))).toBe(1);
  });

  test("disposing the last subscriber removes the computed's public edge", () => {
    const source = signal(1);
    const memo = computed(() => source.value * 2);
    const dispose = effect(() => {
      memo.value;
    });

    expect(sourceCount(nodeOf(memo))).toBe(1);
    dispose();
    expect(sourceCount(nodeOf(memo))).toBe(0);
  });
});
