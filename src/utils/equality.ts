import type { EqualsFn } from "../types/index.js";

const tagOf = (value: unknown): string => Object.prototype.toString.call(value);

/**
 * Deep equality check for plain objects, arrays, Dates, RegExps, Maps and Sets.
 *
 * - NaN is equal to NaN (consistent with the default `Object.is` comparison).
 * - Map keys and Set members are compared by identity (SameValueZero); only Map
 *   *values* are compared deeply.
 * - Cyclic structures are supported.
 */
export function deepEqual(a: unknown, b: unknown): boolean {
  return equal(a, b, undefined);
}

function equal(
  a: unknown,
  b: unknown,
  seen: WeakMap<object, WeakSet<object>> | undefined
): boolean {
  if (a === b) return true;
  if (typeof a === "number" && typeof b === "number") {
    return a !== a && b !== b; // both NaN
  }
  if (
    typeof a !== "object" ||
    a === null ||
    typeof b !== "object" ||
    b === null
  ) {
    return false;
  }

  const tag = tagOf(a);
  if (tag !== tagOf(b)) return false;

  // Track object pairs already being compared. A cyclic pair that is reached
  // again is structurally consistent with the earlier visit.
  let pairs = seen;
  if (pairs === undefined) pairs = new WeakMap();
  let against = pairs.get(a);
  if (against?.has(b)) return true;
  if (against === undefined) {
    against = new WeakSet();
    pairs.set(a, against);
  }
  against.add(b);

  switch (tag) {
    case "[object Date]":
      return Object.is((a as Date).getTime(), (b as Date).getTime());
    case "[object RegExp]":
      return String(a) === String(b);
    case "[object Map]": {
      const mapA = a as Map<unknown, unknown>;
      const mapB = b as Map<unknown, unknown>;
      if (mapA.size !== mapB.size) return false;
      for (const [key, value] of mapA) {
        if (!mapB.has(key) || !equal(value, mapB.get(key), pairs)) return false;
      }
      return true;
    }
    case "[object Set]": {
      const setA = a as Set<unknown>;
      const setB = b as Set<unknown>;
      if (setA.size !== setB.size) return false;
      for (const value of setA) {
        if (!setB.has(value)) return false;
      }
      return true;
    }
  }

  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!equal(a[i], b[i], pairs)) return false;
    }
    return true;
  }

  const aRecord = a as Record<string, unknown>;
  const bRecord = b as Record<string, unknown>;
  const aKeys = Object.keys(aRecord);
  if (aKeys.length !== Object.keys(bRecord).length) return false;
  for (const key of aKeys) {
    if (
      !Object.prototype.hasOwnProperty.call(bRecord, key) ||
      !equal(aRecord[key], bRecord[key], pairs)
    ) {
      return false;
    }
  }
  return true;
}

export const defaultEquals: EqualsFn<unknown> = Object.is;
