# Getting started

Go from an empty project to a working signal, then add computed values, effects,
stores, persistence, and React. Each section stands alone, so jump to the part
you need.

## Contents

- [Installation](#installation)
- [Quick start](#quick-start)
- [Signals](#signals)
- [Computed values](#computed-values)
- [Effects and scheduling](#effects-and-scheduling)
- [Ownership and cleanup](#ownership-and-cleanup)
- [Async computed values](#async-computed-values)
- [Framework-agnostic hooks](#framework-agnostic-hooks)
- [Vanilla DOM helpers](#vanilla-dom-helpers)
- [Stores](#stores)
- [Persistence](#persistence)
- [React](#react)
- [Entry points](#entry-points)
- [Full exports](#full-exports)

## Installation

```bash
npm install @kiranojhanp/signalry
```

You only need React if you use the adapter:

```bash
npm install react react-dom
```

```ts
import { useSignalValue } from "@kiranojhanp/signalry/react";
```

The package works with Node.js 18+, modern browsers, ESM, and CommonJS. It has
no runtime dependencies. For complete patterns, see
[advanced examples](advanced-examples.md).

## Quick start

The whole idea fits in one file: create a value, derive from it, and watch it
change.

```ts
import { signal, computed, effect, batch } from "@kiranojhanp/signalry";

const count = signal(1);
const doubled = computed(() => count.value * 2);

const stop = effect(() => {
  console.log(`count=${count.value} doubled=${doubled.value}`);
});

count.value = 2;

batch(() => {
  count.value = 10;
  count.value = 20;
});

stop();
```

## Signals

Use `signal()` to hold one value. Read and write it with `.value`.

```ts
import { signal } from "@kiranojhanp/signalry";

const count = signal(0);

count.value = 1;
console.log(count.value); // 1
console.log(count.peek()); // 1, without creating a dependency
```

Destructure a signal into a getter and a setter:

```ts
const [read, write] = signal(0);

write((previous) => previous + 1);
console.log(read()); // 1
```

Pass a custom equality function and a name for debugging:

```ts
const user = signal(
  { id: 1, name: "Ada" },
  {
    equals: (a, b) => a.id === b.id,
    name: "user",
  },
);
```

Use `update()` to apply an updater and `trigger()` after an in-place mutation:

```ts
const items = signal([1, 2]);

items.update((previous) => [...previous, 3]);
items.value.push(4);
items.trigger(); // dependents re-read the same array
```

Use `subscribe()` to observe a single signal:

```ts
const stop = count.subscribe((value) => {
  console.log("count", value);
});

stop();
```

## Computed values

Use `computed()` to derive a value from other signals. It is lazy and
read-only: it recalculates when you read it after an input changes. `derived()`
returns the same behavior as a callable function.

```ts
import { signal, computed, derived } from "@kiranojhanp/signalry";

const count = signal(1);

const doubled = computed(() => count.value * 2);
console.log(doubled.value); // 2

const doubledFn = derived(() => count.value * 2);
console.log(doubledFn()); // 2
```

Computed options:

- The compute function receives its previous committed value, so return it to
  keep object identity when a derived object is equivalent.
- `equals(previous, next)` keeps the previous value and version when the two are equal.
- `eager: true` keeps the computed warm instead of waiting for a read.
- `unobserved()` runs when the computed loses its last observer.
- `refresh()` forces a recomputation; observers rerun only when the value changes.

A computed detaches from its sources when its last observer is disposed. The
cached value stays, and the next read recomputes. `computed.dispose()` releases
an unobserved eager or direct-read computed immediately.

Writing to a computed throws. If a computed keeps calling itself, the runtime
stops at 1,024 frames with a clear error instead of overflowing the stack.

## Effects and scheduling

An effect runs once immediately and records the signals it reads. When one of
them changes, it runs again. Delivery is synchronous.

```ts
import { signal, effect } from "@kiranojhanp/signalry";

const count = signal(0);

const stop = effect(() => {
  console.log(count.value);
});

count.value = 1; // effect runs synchronously
stop();
```

Group writes with `batch()`, which returns the callback result.

```ts
import { batch, signal } from "@kiranojhanp/signalry";

const a = signal(1);
const b = signal(2);

batch(() => {
  a.value = 10;
  b.value = 20;
});
```

- `untracked(fn)` reads signals without recording dependencies.
- `action(fn)` batches writes and runs reads untracked.
- Effect disposers implement `Symbol.dispose`.
- `flushEffects()` is internal; there is no public promise to await for normal
  effect delivery.

## Ownership and cleanup

Each effect run owns what it creates. Nested effects and every `onCleanup()`
callback registered during the run are disposed before the next run and when
the effect stops.

```ts
import { effect, onCleanup, signal } from "@kiranojhanp/signalry";

const delay = signal(1_000);

const stop = effect(() => {
  const id = setInterval(tick, delay.value);
  onCleanup(() => clearInterval(id));
});

delay.value = 500; // the old interval is cleared before the new run
stop();            // the last interval is cleared too
```

Use `createRoot()` to group effects and cleanups that should live together
without being tied to a component:

```ts
import { createRoot, effect, onCleanup } from "@kiranojhanp/signalry";

const dispose = createRoot((dispose) => {
  effect(() => {
    // ...
  });
  onCleanup(() => {
    // ...
  });
  return dispose;
});

dispose();
```

Call `onCleanup()` inside an effect run or a `createRoot()` callback. For code
that runs later, capture an owner with `getOwner()` and re-enter it with
`runWithOwner(owner, fn)`.

## Async computed values

Use `asyncComputed()` to run an async function and expose its value, status,
and error as signals.

```ts
import { signal, asyncComputed } from "@kiranojhanp/signalry";

const userId = signal(1);

const user = asyncComputed(
  async (signal) => {
    const id = userId.value; // tracked before the first await
    const response = await fetch(`/api/users/${id}`, { signal });
    return response.json();
  },
  { initialValue: undefined }
);

console.log(user.value);       // last successful value or initialValue
console.log(user.pending.value);
console.log(user.settled.value);
console.log(user.failed.value);
console.log(user.error.value);
console.log(user.settlement);  // current run's promise, or undefined

user.abort();                  // cancel the in-flight run
await user.refresh();          // start a new run and wait for it to settle
```

The runtime tracks only signals read before the first `await`. A newer run
aborts the old one through its `AbortSignal`, ignores stale results, and keeps
the last successful value visible. Options are `initialValue`, `equals`, and an
external `signal`. Call `user.dispose()` to stop tracking entirely.

Use `until()` to wait for a reactive condition:

```ts
import { signal, until } from "@kiranojhanp/signalry";

const loaded = signal(false);
const ready = until(() => loaded.value, { timeout: 5_000 });

loaded.value = true;
await ready;
```

## Framework-agnostic hooks

Use `useState`, `useMemo`, and `useEffect` without a framework. Import them
from `@kiranojhanp/signalry/hooks`:

```ts
import { useState, useMemo, useEffect } from "@kiranojhanp/signalry/hooks";

const [count, setCount] = useState(0);
const doubled = useMemo(() => count() * 2);

const stop = useEffect(() => {
  console.log("doubled", doubled());
});

setCount((previous) => previous + 1);
stop();
```

`.value` is the main API. The library also supports tuple destructuring and
callable getters. See [API shape](reactivity.md#api-shape-value-is-standard).

## Vanilla DOM helpers

`bindText`, `bindAttr`, and `on` keep DOM nodes in sync with signals. The
helpers clean up bindings and listeners automatically when a node is removed
from the document. For a custom binding, call `effectOn(node, fn)` to run an
effect for as long as the node is connected.

```ts
import { signal, bindText, bindAttr, on } from "@kiranojhanp/signalry";

const count = signal(1);
const output = document.querySelector("#count")!;
const button = document.querySelector("#increment")!;

bindText(output, () => `Count: ${count.value}`);
bindAttr(output, "data-ready", () => (count.value > 0 ? "yes" : null));

on(button, "click", () => {
  count.value += 1;
});
```

`bindAttr` refuses to write unsafe URL attributes or inline event handlers.

## Stores

A store groups state and the functions that change it. State fields become
signals; actions stay plain functions.

```ts
import { createStore } from "@kiranojhanp/signalry";

type Counter = {
  count: number;
  label: string;
  increment: () => void;
};

const store = createStore<Counter>((set, get) => ({
  count: 0,
  label: "counter",
  increment: () => set({ count: get().count + 1 }),
}));

store.increment();
store.setState({ count: 10 });

console.log(store.getState());
console.log(store.getInitialState());
```

Subscribers receive the current and previous state. A selector subscription
only calls you when the selected value changes.

```ts
store.subscribe((state, previous) => {
  console.log(previous.count, "->", state.count);
});

const unsubscribe = store.subscribe(
  (state) => state.count,
  (count, previousCount) => {
    console.log(count, previousCount);
  },
  { equalityFn: Object.is, fireImmediately: true },
);
```

The store batches notifications into a microtask, so several writes in one tick
produce one notification. Read a field directly with `store.count.value` when
you need the latest value immediately, or destructure it with
`const [read] = store.count`.

## Persistence

Use `persist` to save a store and restore it on the next visit.

```ts
import { createStore, persist, createJSONStorage } from "@kiranojhanp/signalry";

const storage = createJSONStorage(() => localStorage);

const store = createStore(
  persist(
    () => ({
      count: 0,
      theme: "light" as "light" | "dark",
    }),
    {
      name: "counter",
      storage,
      version: 2,
      partialize: (state) => ({ theme: state.theme }),
      migrate: (state, version) => {
        // Convert an older payload to the current shape.
        return state;
      },
    },
  ),
);
```

Loading saved state is asynchronous. Check `store.persist?.hasHydrated()` before
you assume stored data is ready. See
[store and persistence](store-and-persistence.md) for the full lifecycle,
validation, IndexedDB, and error handling.

## React

The React adapter uses normal hooks, so it needs no build transform.

```tsx
import { signal } from "@kiranojhanp/signalry";
import { useSignalValue, useSetSignal } from "@kiranojhanp/signalry/react";

const count = signal(0);

function Counter() {
  const value = useSignalValue(count);
  const setValue = useSetSignal(count);

  return (
    <button onClick={() => setValue((previous) => previous + 1)}>
      {value}
    </button>
  );
}
```

See [React integration](react.md) for Provider, store hooks, selectors,
Suspense, hydration, and SSR.

## Entry points

Start with the root entry, or import only the layer you need:

| Import | Contents |
| --- | --- |
| `@kiranojhanp/signalry` | All framework-agnostic exports |
| `@kiranojhanp/signalry/core` | Signals, computed/async computed, effects, ownership, batch, action, equality |
| `@kiranojhanp/signalry/store` | `createStore` and store types |
| `@kiranojhanp/signalry/persist` | `persist` and storage adapters |
| `@kiranojhanp/signalry/dom` | `bindText`, `bindAttr`, `on` |
| `@kiranojhanp/signalry/hooks` | Framework-agnostic `useState`, `useMemo`, `useEffect` |
| `@kiranojhanp/signalry/react` | React adapter (optional peer) |
| `@kiranojhanp/signalry/devtools` | Dev-only event bus, middleware, inspectors |

```ts
import { signal, computed } from "@kiranojhanp/signalry/core";
import { createStore } from "@kiranojhanp/signalry/store";
```

`@kiranojhanp/signalry/core` does not import store, persistence, DOM, React, or
devtools code. All entries share one runtime, so a signal created through one
entry works with hooks from another.

## Full exports

```ts
import {
  Signal,
  signal,
  Computed,
  computed,
  derived,
  asyncComputed,
  effect,
  batch,
  untracked,
  action,
  createRoot,
  onCleanup,
  getOwner,
  runWithOwner,
  until,
  bindText,
  bindAttr,
  on,
  createStore,
  persist,
  createJSONStorage,
  createIndexedDBStorage,
  useEffect,
  useMemo,
  useState,
  deepEqual,
  shallow,
} from "@kiranojhanp/signalry";

import type { Store, ComputedSignal } from "@kiranojhanp/signalry";
```

React hooks and helpers are exported from `@kiranojhanp/signalry/react`.

## Next steps

- [Documentation home](README.md) — task-oriented index for the whole project.
- [React integration](react.md) — Provider, selectors, single-field reads, `useAsyncComputed`, `toPromise`, Suspense, and per-request SSR.
- [Store and persistence](store-and-persistence.md) — selectors, adapters, hydration, cached snapshots, and lifecycle.
- [Advanced examples](advanced-examples.md) — async request state, persisted settings, batched actions, selectors, Suspense, SSR, DOM bindings, and cross-store composition.
- [Reactivity internals](reactivity.md) — dependency tracking, scheduling, snapshot invalidation, listener delivery, and computed cutoffs.
- [Devtools](devtools.md) — event bus, signal/computed inspectors, and Redux DevTools time travel.
- [Architecture and packaging](architecture.md) — entry points, code splitting, declarations, one runtime, and the size budget.
- [TC39 signals position](signals-proposal.md) — proposal status and the adapter policy.
- [Examples](../examples) — runnable `react-vite` and `vanilla` apps.

## Development

```bash
bun install
bun test
bun run test:types
bun run build
bun run test:cross-entry
bun run test:types:package
bun run test:size
bun run test:build
bun run test:dist
bun run bench
bun run size
```
