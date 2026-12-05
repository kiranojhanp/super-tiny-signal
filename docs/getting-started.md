# Getting started

## Contents

- [Installation](#installation)
- [Quick start](#quick-start)
- [Signals](#signals)
- [Computed values](#computed-values)
- [Effects and scheduling](#effects-and-scheduling)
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

React 18+ is only needed for the optional adapter:

```bash
npm install react react-dom
```

```ts
import { useSignalValue } from "super-tiny-signal/react";
```

The package supports Node.js 18+, modern browsers, ESM, and CommonJS. It has no
runtime dependencies. For complete patterns, see
[advanced examples](advanced-examples.md).

## Quick start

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

`signal()` returns a `Signal<T>` with a `.value` accessor.

```ts
import { signal } from "super-tiny-signal";

const count = signal(0);

count.value = 1;
console.log(count.value); // 1
console.log(count.peek()); // 1, without creating a dependency
```

Signals are iterable, so tuple-style code also works:

```ts
const [read, write] = signal(0);

write((previous) => previous + 1);
console.log(read()); // 1
```

Options can provide a custom equality function and a debug name:

```ts
const user = signal(
  { id: 1, name: "Ada" },
  {
    equals: (a, b) => a.id === b.id,
    name: "user",
  },
);
```

Use `subscribe()` when you want to observe a single signal:

```ts
const stop = count.subscribe((value) => {
  console.log("count", value);
});

stop();
```

## Computed values

`computed()` returns a lazy read-only `Computed<T>`. `derived()` returns the
callable getter form.

```ts
import { signal, computed, derived } from "super-tiny-signal";

const count = signal(1);

const doubled = computed(() => count.value * 2);
console.log(doubled.value); // 2

const doubledFn = derived(() => count.value * 2);
console.log(doubledFn()); // 2
```

Computed options:

- `equals(previous, next)` keeps the previous value and version when values are equal.
- `eager: true` keeps a hidden subscription so the computed stays hot.

Computed writes throw. Evaluation depth is capped at 1,024 frames with a clear
error instead of a stack overflow.

## Effects and scheduling

Effects run immediately, track the signals read during execution, and flush
synchronously when a dependency changes.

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

## Async computed values

`asyncComputed()` is for async derivations that need status signals.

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

user.abort();                  // cancel the in-flight run
user.refresh();                // start a new run without a dependency change
```

Only reads before the first `await` can be tracked. A dependency change aborts
the previous run through its `AbortSignal`; stale results are ignored and the
last successful value is retained. Options are `initialValue`, `equals`, and an
external `signal`. Call `user.dispose()` to stop tracking entirely.

## Framework-agnostic hooks

These helpers mirror familiar hook names without requiring a framework. Import
them from `super-tiny-signal/hooks` for new code; the root aliases remain for
compatibility:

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

The canonical signal API is `.value`; tuple destructuring and callable getters
are compatibility forms. See
[API shape and compatibility](reactivity.md#api-shape-value-is-canonical).

## Vanilla DOM helpers

`bindText`, `bindAttr`, and `on` attach reactive behavior directly to DOM nodes.
Bindings and listeners are cleaned up automatically when a node is removed from
the document.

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

`bindAttr` removes unsafe URL attributes and inline event handlers rather than
writing them.

## Stores

A store is an object of state fields and actions. State fields become
signal-backed; actions stay as functions.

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

Store subscribers receive the current and previous state. Selector
subscriptions only call the listener when the selected slice changes.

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

Store notifications are coalesced into a microtask. Read individual fields with
`store.count.value` or destructure with `const [read] = store.count`.

## Persistence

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

Hydration is asynchronous. Check `store.persist?.hasHydrated()` before treating
stored state as available. See
[store and persistence](store-and-persistence.md) for the full lifecycle,
validation, IndexedDB, and error handling.

## React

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

The root entry remains the compatibility import. Prefer a subpath when you only
need one layer:

| Import | Contents |
| --- | --- |
| `super-tiny-signal` | All framework-agnostic exports |
| `super-tiny-signal/core` | Signals, computed/async computed, effects, batch, action, equality |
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
devtools code. The same source builds every entry, so signals created through
one entry work with hooks from `super-tiny-signal/react`.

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
- [React integration](react.md) — Provider, selectors, fine-grained field reads, `useAsyncComputed`, `toPromise`, Suspense, and per-request SSR.
- [Store and persistence](store-and-persistence.md) — selectors, adapters, hydration, cached snapshots, and lifecycle.
- [Advanced examples](advanced-examples.md) — async request state, persisted settings, batched actions, selectors, Suspense, SSR, DOM bindings, and cross-store composition.
- [Reactivity internals](reactivity.md) — dependency tracking, scheduling, snapshot invalidation, listener delivery, and computed cutoffs.
- [Devtools](devtools.md) — event bus, signal/computed inspectors, and Redux DevTools time travel.
- [Architecture and packaging](architecture.md) — entry points, code splitting, declarations, one runtime, and the size budget.
- [TC39 signals position](signals-proposal.md) — proposal status and the adapter policy.
- [Migration to 0.1.2](migration/0.1.2.md) — object/tuple API and persistence changes.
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
