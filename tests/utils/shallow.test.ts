import { describe, expect, test } from "bun:test";

import { shallow } from "../../src/utils/shallow.js";

describe("shallow equality", () => {
  test("primitives and identity", () => {
    expect(shallow(1, 1)).toBe(true);
    expect(shallow(1, 2)).toBe(false);
    expect(shallow("a", "a")).toBe(true);
    expect(shallow(null, null)).toBe(true);
    expect(shallow(undefined, undefined)).toBe(true);
    expect(shallow(null, undefined)).toBe(false);
    expect(shallow(NaN, NaN)).toBe(true);
  });

  test("plain objects compare one level deep", () => {
    expect(shallow({ a: 1, b: 2 }, { a: 1, b: 2 })).toBe(true);
    expect(shallow({ a: 1 }, { a: 2 })).toBe(false);
    expect(shallow({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(shallow({ nested: { x: 1 } }, { nested: { x: 1 } })).toBe(false);
  });

  test("arrays compare ordered entries", () => {
    expect(shallow([1, 2, 3], [1, 2, 3])).toBe(true);
    expect(shallow([1, 2], [2, 1])).toBe(false);
    expect(shallow([1], [1, 2])).toBe(false);
  });

  test("Maps and Sets compare entries/members", () => {
    expect(shallow(new Map([["a", 1]]), new Map([["a", 1]]))).toBe(true);
    expect(shallow(new Map([["a", 1]]), new Map([["a", 2]]))).toBe(false);
    expect(shallow(new Set([1, 2]), new Set([1, 2]))).toBe(true);
    expect(shallow(new Set([1]), new Set([2]))).toBe(false);
  });

  test("Dates and RegExps compare by value", () => {
    expect(shallow(new Date(1), new Date(1))).toBe(true);
    expect(shallow(new Date(1), new Date(2))).toBe(false);
    expect(shallow(/a/g, /a/g)).toBe(true);
    expect(shallow(/a/g, /a/i)).toBe(false);
  });

  test("functions compare by identity", () => {
    const first = () => 1;
    const second = () => 1;
    expect(shallow(first, first)).toBe(true);
    expect(shallow(first, second)).toBe(false);
  });

  test("URLSearchParams and generators compare entries/values", () => {
    expect(
      shallow(
        new URLSearchParams({ a: "1", b: "2" }),
        new URLSearchParams({ b: "2", a: "1" })
      )
    ).toBe(true);
    expect(
      shallow(new URLSearchParams({ a: "1" }), new URLSearchParams({ a: "2" }))
    ).toBe(false);

    function* values(this: void) {
      yield 1;
      yield 2;
    }
    expect(shallow(values(), values())).toBe(true);
  });

  test("different data structures are not shallow-equal", () => {
    expect(shallow({ 0: "a" }, ["a"])).toBe(false);
    expect(shallow(["a"], new Set(["a"]))).toBe(false);
    expect(shallow(new Set(["a"]), new Map([["a", "a"]]))).toBe(false);
  });

  test("different prototypes are not shallow-equal", () => {
    class A {
      x = 1;
    }
    class B {
      x = 1;
    }
    expect(shallow(new A(), new B())).toBe(false);
  });
});
