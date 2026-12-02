const isIterable = (value: object): value is Iterable<unknown> =>
  Symbol.iterator in value;

const hasEntries = (
  value: Iterable<unknown>
): value is Iterable<unknown> & { entries(): Iterable<[unknown, unknown]> } =>
  "entries" in value;

function compareEntries(
  a: { entries(): Iterable<[unknown, unknown]> },
  b: { entries(): Iterable<[unknown, unknown]> }
): boolean {
  const mapA = a instanceof Map ? a : new Map(a.entries());
  const mapB = b instanceof Map ? b : new Map(b.entries());
  if (mapA.size !== mapB.size) return false;
  for (const [key, value] of mapA) {
    if (!mapB.has(key) || !Object.is(value, mapB.get(key))) return false;
  }
  return true;
}

function compareIterables(a: Iterable<unknown>, b: Iterable<unknown>): boolean {
  const left = a[Symbol.iterator]();
  const right = b[Symbol.iterator]();
  for (;;) {
    const l = left.next();
    const r = right.next();
    if (l.done || r.done) return l.done === r.done;
    if (!Object.is(l.value, r.value)) return false;
  }
}

/**
 * Shallow equality for plain objects, arrays, Maps, Sets, and other iterables.
 * Values are compared with `Object.is`.
 */
export function shallow<T>(a: T, b: T): boolean {
  if (Object.is(a, b)) return true;
  if (
    typeof a !== "object" ||
    a === null ||
    typeof b !== "object" ||
    b === null
  ) {
    return false;
  }
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;

  const tag = Object.prototype.toString.call(a);
  if (tag !== Object.prototype.toString.call(b)) return false;
  if (tag === "[object Date]") {
    return Object.is(
      (a as unknown as Date).getTime(),
      (b as unknown as Date).getTime()
    );
  }
  if (tag === "[object RegExp]") {
    return String(a) === String(b);
  }

  if (isIterable(a) && isIterable(b)) {
    if (hasEntries(a) && hasEntries(b)) return compareEntries(a, b);
    return compareIterables(a, b);
  }

  const left = Object.entries(a as Record<string, unknown>);
  const right = Object.entries(b as Record<string, unknown>);
  if (left.length !== right.length) return false;
  const map = new Map(right);
  for (const [key, value] of left) {
    if (!map.has(key) || !Object.is(value, map.get(key))) return false;
  }
  return true;
}
