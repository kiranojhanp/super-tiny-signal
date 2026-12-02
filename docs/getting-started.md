# Getting started

## Installation

```bash
npm install super-tiny-signal
```

## Quick start

```ts
import { signal, derived, effect } from "super-tiny-signal";

const [count, setCount] = signal(1);
const doubled = derived(() => count() * 2);

const stop = effect(() => {
  console.log(`count=${count()} doubled=${doubled()}`);
});

setCount(2);
stop();
```

## Core API

### Reactivity primitives

```ts
import {
  signal,
  derived,
  effect,
  batch,
  bindText,
  bindAttr,
  on,
} from "super-tiny-signal";

const [a, setA] = signal(1);
const [b, setB] = signal(2);
const sum = derived(() => a() + b());

const dispose = effect(() => {
  console.log("sum", sum());
});

batch(() => {
  setA(10);
  setB(20);
});

const output = document.createElement("p");
bindText(output, () => `sum=${sum()}`);
bindAttr(output, "data-ready", () => (sum() > 0 ? "yes" : null));
on(document.body, "click", () => console.log("clicked body"));

dispose();
```

Signals also expose the object API:

```ts
const count = signal(0);
count.value = 1;
console.log(count.value, count.peek());
```

### Hook-style helpers (framework agnostic)

```ts
import { useState, useMemo, useEffect } from "super-tiny-signal";

const [count, setCount] = useState(0);
const doubled = useMemo(() => count() * 2);

const stop = useEffect(() => {
  console.log("doubled", doubled());
});

setCount((prev) => prev + 1);
stop();
```

### Store and persistence

```ts
import { createStore, persist, createJSONStorage } from "super-tiny-signal";

const storage = createJSONStorage(() => localStorage);

const store = createStore(
  persist(
    () => ({
      count: 0,
      theme: "light",
    }),
    { name: "counter", storage, version: 1 },
  ),
);

store.setState({ theme: "dark" });
console.log(store.getState().theme);
```

See [store and persistence](store-and-persistence.md) for adapters, hydration,
and error handling.

### React

```tsx
import { signal } from "super-tiny-signal";
import { useSignalValue, useSetSignal } from "super-tiny-signal/react";

const count = signal(0);

function Counter() {
  const value = useSignalValue(count);
  const setValue = useSetSignal(count);
  return <button onClick={() => setValue((n) => n + 1)}>{value}</button>;
}
```

See [React integration](react.md) for Provider, store hooks, selectors,
Suspense, hydration, and SSR.

## Before vs after

```ts
// Before
const count = signal(0);
count.value = count.value + 1;
effect(() => console.log(count.value));

// After
const [count, setCount] = signal(0);
setCount((prev) => prev + 1);
effect(() => console.log(count()));
```

- Less boilerplate: no repetitive `.value` in most reactive code.
- Better vanilla DOM DX: direct `bindText`/`bindAttr`/`on` helpers, no VDOM.
- Safer lifecycle: scope-aware cleanup when bound DOM nodes are removed.

## Full exports

```ts
import {
  signal,
  derived,
  computed,
  asyncComputed,
  effect,
  batch,
  untracked,
  action,
  createStore,
  persist,
  createJSONStorage,
  createIndexedDBStorage,
  useState,
  useMemo,
  useEffect,
  bindText,
  bindAttr,
  on,
  deepEqual,
  shallow,
} from "super-tiny-signal";
```

React hooks are exported from `super-tiny-signal/react`.

## Development

```bash
npm run build
bun test
bun run bench
```
