# Signal API migration guide

This release moves the core to a versioned, linked dependency engine for
performance. The public surface is intentionally small and object-oriented.

## Signals

```ts
import { signal } from "super-tiny-signal";

const count = signal(0);
count.value = 1;
console.log(count.value);

// Tuple destructuring still works because Signal is iterable.
const [read, write] = signal(0);
write((prev) => prev + 1);
console.log(read());
```

Custom equality and names:

```ts
const user = signal(
  { id: 1, name: "Ada" },
  { equals: (a, b) => a.id === b.id, name: "user" }
);
```

## Computeds

`computed()` exposes `.value`. Use `derived()` when you want a callable getter.

```ts
import { signal, computed, derived } from "super-tiny-signal";

const count = signal(1);
const doubled = computed(() => count.value * 2);
console.log(doubled.value);

const doubledFn = derived(() => count.value * 2);
console.log(doubledFn());
```

`equals` is a cutoff: when it returns true the previous value (and version) is
kept. `eager: true` keeps the computed hot with a hidden subscriber.

## Effects and batching

Effects flush synchronously.

```ts
import { effect, batch } from "super-tiny-signal";

const stop = effect(() => {
  console.log(count.value);
});

batch(() => {
  count.value = 2;
  count.value = 3;
}); // one effect run

stop();
```

`flushEffects()` is still exported and returns a Promise for compatibility, but
there is no pending effect work to wait for.

## Quick checklist

1. `signal()` now returns a `Signal` object; `.value` is the hot path.
2. Tuple destructuring (`const [get, set] = signal()`) is supported.
3. `computed().value` is the read path; `derived()` returns a function.
4. Effects are synchronous; wrap grouped writes in `batch()`.
5. `flushEffects()` is a no-op-compatible awaitable shim.

## DOM-focused DX helpers

```ts
import { signal, bindText, on } from "super-tiny-signal";

const count = signal(0);
const output = document.querySelector("#count")!;
const button = document.querySelector("#inc")!;

bindText(output, () => `Count: ${count.value}`);
on(button, "click", () => {
  count.value += 1;
});
```

Bindings and listeners are auto-cleaned when scoped nodes are removed.
