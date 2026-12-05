# Getting started

This guide takes you from an empty project to a working signal. It then adds
computed values, effects, stores, persistence, and React. Each section is
self-contained, so jump to the part you need.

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
npm install super-tiny-signal
```

You only need React if you use the adapter:

```bash
npm install react react-dom
```

```ts
import { useSignalValue } from "super-tiny-signal/react";
```

The package works with Node.js 18+, modern browsers, ESM, and CommonJS. It has
no runtime dependencies. For complete patterns, see
[advanced examples](advanced-examples.md).

## Quick start

Here is the whole idea in one file: create a value, derive from it, and watch it
change.

```ts
import { signal, computed, effect, batch } from "super-tiny-signal";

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

`signal()` holds one value. Read and write it with `.value`.

```ts
import { signal } from "super-tiny-signal";

const count = signal(0);

count.value = 1;
console.log(count.value); // 1
console.log(count.peek()); // 1, without creating a dependency
```

You can also destructure a signal into a getter and a setter:

```ts
const [read, write] = signal(0);

write((previous) => previous + 1);
console.log(read()); // 1
```

You can pass a custom equality function and a name for debugging:

```ts
const user = signal(
  { id: 1, name: "Ada" },
  {
    equals: (a, b) => a.id === b.id,
    name: "user",
  },
);
```

Use `update()` for an updater and `trigger()` after an in-place mutation:

```ts
const items = signal([1, 2]);

items.update((previous) => [...previous, 3]);
items.value.push(4);
items.trigger(); // dependents re-read the same array
```

Use `subscribe()` when you want to observe a single signal:

```ts
const stop = count.subscribe((value) => {
  console.log("count", value);
});

stop();
```

## Computed values

`computed()` derives a value from other signals. It is lazy and read-only: it
recalculates when you read it after one of its inputs changed. `derived()`
returns the same idea as a callable function.

```ts
import { signal, computed, derived } from "super-tiny-signal";

const count = signal(1);

const doubled = computed(() => count.value * 2);
console.log(doubled.value); // 2

const doubledFn = derived(() => count.value * 2);
console.log(doubledFn()); // 2
```

Computed options:

- The compute function receives its previous committed value, so you can return
  it to keep object identity when a derived object is equivalent.
- `equals(previous, next)` keeps the previous value and version when the two are equal.
- `eager: true` keeps the computed warm instead of waiting for a read.
- `unobserved()` runs when the computed loses its last observer.
- `refresh()` forces a recomputation; observers rerun only when the value changes.

A computed detaches from its sources when its last observer is disposed; the
cached value stays and the next read recomputes. `computed.dispose()` releases
an unobserved eager or direct-read computed immediately.

Writing to a computed throws. If a computed keeps calling itself, the runtime
stops at 1,024 frames with a clear error instead of overflowing the stack.

## Effects and scheduling

An effect runs once right away, remembers which signals it read, and runs again
as soon as one of them changes. Delivery is synchronous.

```ts
import { signal, effect } from "super-tiny-signal";

const count = signal(0);

const stop = effect(() => {
  console.log(count.value);
});

count.value = 1; // effect runs synchronously
stop();
```

Group writes with `batch()`. The callback result is returned.

```ts
import { batch, signal } from "super-tiny-signal";

const a = signal(1);
const b = signal(2);

batch(() => {
  a.value = 10;
  b.value = 20;
});
```

- `untracked(fn)` reads signals without recording dependencies.
- `action(fn)` batches writes and runs reads untracked.
- Effect disposers also implement `Symbol.dispose`.
- `flushEffects()` is internal; there is no public promise to await for normal
  effect delivery.

## Ownership and cleanup

Each effect run owns what it creates. A nested effect and every `onCleanup()`
callback registered during the run are disposed before the next run and when
the effect is stopped.

```ts
import { effect, onCleanup, signal } from "super-tiny-signal";

const delay = signal(1_000);

const stop = effect(() => {
  const id = setInterval(tick, delay.value);
  onCleanup(() => clearInterval(id));
});

delay.value = 500; // the old interval is cleared before the new run
stop();            // the last interval is cleared too
```

Use `createRoot()` when a group of effects and cleanups should live together
without being tied to a component:

```ts
import { createRoot, effect, onCleanup } from "super-tiny-signal";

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

`onCleanup()` must be called inside an effect run or a `createRoot()` callback.
For code that runs later, capture an owner with `getOwner()` and re-enter it
with `runWithOwner(owner, fn)`.

## Async computed values

`asyncComputed()` runs an async function and gives you signals for its value,
status, and error.

```ts
import { signal, asyncComputed } from "super-tiny-signal";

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

Only signals read before the first `await` are tracked. A newer run aborts the
old one through its `AbortSignal`; stale results are ignored, and the last
successful value stays visible. Options are `initialValue`, `equals`, and an
external `signal`. Call `user.dispose()` to stop tracking entirely.

Use `until()` to wait for a reactive condition:

```ts
import { signal, until } from "super-tiny-signal";

const loaded = signal(false);
const ready = until(() => loaded.value, { timeout: 5_000 });

loaded.value = true;
await ready;
```

## Framework-agnostic hooks

These helpers give you `useState`, `useMemo`, and `useEffect` without a
framework. Import them from `super-tiny-signal/hooks`:

```ts
import { useState, useMemo, useEffect } from "super-tiny-signal/hooks";

const [count, setCount] = useState(0);
const doubled = useMemo(() => count() * 2);

const stop = useEffect(() => {
  console.log("doubled", doubled());
});

setCount((previous) => previous + 1);
stop();
```

`.value` is the main API. Tuple destructuring and callable getters are also
supported. See [API shape](reactivity.md#api-shape-value-is-standard).

## Vanilla DOM helpers

`bindText`, `bindAttr`, and `on` keep DOM nodes in sync with signals. Bindings
and listeners are cleaned up automatically when a node is removed from the
document. For a custom binding, `effectOn(node, fn)` runs an effect for as long
as the node is connected.

```ts
import { signal, bindText, bindAttr, on } from "super-tiny-signal";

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
import { createStore } from "super-tiny-signal";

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

Store notifications are batched into a microtask, so several writes in one tick
produce one notification. Read a field directly with `store.count.value` when
you need the latest value immediately, or destructure it with
`const [read] = store.count`.

## Persistence

`persist` saves a store and restores it on the next visit.

```ts
import { createStore, persist, createJSONStorage } from "super-tiny-signal";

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

The React adapter uses normal hooks; no build transform is needed.

```tsx
import { signal } from "super-tiny-signal";
import { useSignalValue, useSetSignal } from "super-tiny-signal/react";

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
| `super-tiny-signal` | All framework-agnostic exports |
| `super-tiny-signal/core` | Signals, computed/async computed, effects, ownership, batch, action, equality |
| `super-tiny-signal/store` | `createStore` and store types |
| `super-tiny-signal/persist` | `persist` and storage adapters |
| `super-tiny-signal/dom` | `bindText`, `bindAttr`, `on` |
| `super-tiny-signal/hooks` | Framework-agnostic `useState`, `useMemo`, `useEffect` |
| `super-tiny-signal/react` | React adapter (optional peer) |
| `super-tiny-signal/devtools` | Dev-only event bus, middleware, inspectors |

```ts
import { signal, computed } from "super-tiny-signal/core";
import { createStore } from "super-tiny-signal/store";
```

`super-tiny-signal/core` does not import store, persistence, DOM, React, or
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
} from "super-tiny-signal";

import type { Store, ComputedSignal } from "super-tiny-signal";
```

React hooks and helpers are exported from `super-tiny-signal/react`.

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
