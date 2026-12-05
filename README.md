<div align="center">

# signalry

**Reactive state for TypeScript, without the boilerplate.**

[![npm version](https://img.shields.io/npm/v/@kiranojhanp/signalry.svg?style=flat)](https://www.npmjs.com/package/@kiranojhanp/signalry)
[![CI](https://github.com/kiranojhanp/signalry/actions/workflows/ci.yml/badge.svg)](https://github.com/kiranojhanp/signalry/actions/workflows/ci.yml)
[![types included](https://img.shields.io/badge/types-included-3178c6?style=flat)](https://www.npmjs.com/package/@kiranojhanp/signalry)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg?style=flat)](LICENSE)

[Install](#install) · [Quick start](#quick-start) · [React](#react) · [Stores](#stores) · [Compare](#how-it-compares) · [Documentation](docs/README.md) · [Benchmarks](benchmarks/README.md)

</div>

---

Create a signal. Anything that reads it updates automatically when the value changes. Start with one signal, then add stores, React hooks, persistence, or devtools only when you need them. Zero runtime dependencies. One shared runtime across every entry point.

```ts
const count = signal(0);
effect(() => console.log(count.value)); // logs 0
count.value = 1;                        // logs 1
```

## Why use it?

- **One system, not a stack of adapters.** Signals, computed values, effects, and stores share a single runtime. A signal from the core API works directly with the React hooks, with no conversion step.
- **Update only what changed.** In React, subscribe a component to one store field with `useSignalValue(store.field)`. Components that don't read that field don't re-render.
- **One mental model for stores.** Selectors, persistence, hydration, SSR, and devtools build on the same signal-backed fields, so there's nothing new to learn.
- **Ship only what you import.** The core has no React dependency. Stores, persistence, DOM helpers, hooks, React, and devtools are separate entries, so you bundle only the layers you use.
- **Benchmarks you can reproduce.** Each library uses its own API, the method is published, and a tie is called a tie.
- **No runtime dependencies.** Ships as ESM and CommonJS, with TypeScript types for each.

## Install

```bash
npm install @kiranojhanp/signalry
```

Using the React adapter? Install React too:

```bash
npm install react react-dom
```

Works with Node.js 18+ and modern browsers.

> **Renamed from `super-tiny-signal`.** The npm package is now
> `@kiranojhanp/signalry`; npm requires the scope because the unscoped name is
> too similar to an existing package. Update imports from `super-tiny-signal`
> and its subpaths. The devtools global is now `window.__SIGNALRY__`.

## Quick start

Everything starts with the `.value` API:

- `signal()` holds a value.
- `computed()` creates a read-only value calculated from other signals. It only recalculates when it's read after a dependency has changed.
- `effect()` runs a function now, and runs it again whenever a signal it reads changes. It returns a function you call to stop it.

```ts
import { signal, computed, effect } from "@kiranojhanp/signalry";

const count = signal(0);
const doubled = computed(() => count.value * 2);

const stop = effect(() => {
  console.log(`count=${count.value} doubled=${doubled.value}`);
});

count.value = 1; // logs: count=1 doubled=2
stop();          // the effect no longer runs
```

For how dependencies are tracked, how updates are batched, and how to clean up, see [reactivity internals](docs/reactivity.md).

## React

Read and write a signal in a component with `useSignalValue` and `useSetSignal`. No Babel transform or `useSignals()` call is needed:

```tsx
import { signal } from "@kiranojhanp/signalry";
import { useSignalValue, useSetSignal } from "@kiranojhanp/signalry/react";

const count = signal(0);

function Counter() {
  const value = useSignalValue(count);
  const setValue = useSetSignal(count);

  return (
    <button onClick={() => setValue((previous) => previous + 1)}>
      count: {value}
    </button>
  );
}
```

If you only need one field from a store, subscribe to that field directly. The component re-renders only when that field changes:

```tsx
function Count() {
  const count = useSignalValue(store.count);
  return <span>{count}</span>;
}
```

Use `useStoreSelector` when you need a value built from several fields. Use `Provider` when each request needs its own store, such as in server rendering. See [React integration](docs/react.md).

## Stores

A store groups related state and the functions that change it:

```ts
import { createStore } from "@kiranojhanp/signalry";

type Counter = { count: number; increment: () => void };

const store = createStore<Counter>()((set, get) => ({
  count: 0,
  increment: () => set({ count: get().count + 1 }),
}));

store.increment();
store.setState({ count: 10 });

console.log(store.getState());        // { count: 10, increment }
console.log(store.getInitialState()); // { count: 0, increment }
```

Stores also support selectors, persistence, hydration, server-side rendering, and subscribing to a single field. See [Store and persistence](docs/store-and-persistence.md).

## Async values

`asyncComputed` is a computed value that fetches data. It handles the awkward parts for you:

- It re-runs when the signals it read change.
- It cancels the old request (through `AbortSignal`) when a newer one starts.
- It keeps showing the last successful value while the new one loads.

```ts
import { asyncComputed, signal } from "@kiranojhanp/signalry";

const userId = signal(1);

const user = asyncComputed(async (abortSignal) => {
  const id = userId.value; // read signals BEFORE the first await so they're tracked
  const response = await fetch(`/api/users/${id}`, { signal: abortSignal });
  return response.json();
});

user.value;          // last successful value, or initialValue
user.pending.value;  // true while the latest request is running
user.error.value;    // the latest error, if any

user.abort();        // cancel the current request
user.refresh();      // start a new request
```

> **Heads up:** only signals read before the first `await` are tracked. Signals read after it won't trigger a re-run.

In React, `useAsyncComputed(fn, options?)` returns `{ value, pending, error, refresh }`. See [React async values](docs/react.md#async-values).

## How it compares

See the same counter in three popular libraries. The code is simplified, so check each library's docs for the latest API.

### Zustand

```tsx
import { create } from "zustand";

const useStore = create((set) => ({
  count: 0,
  increment: () => set((state) => ({ count: state.count + 1 })),
}));

function Counter() {
  const count = useStore((state) => state.count);
  const increment = useStore((state) => state.increment);
  return <button onClick={increment}>count: {count}</button>;
}
```

And the same thing in signalry:

```tsx
import { createStore } from "@kiranojhanp/signalry";
import { useSignalValue } from "@kiranojhanp/signalry/react";

type Counter = { count: number; increment: () => void };

const store = createStore<Counter>()((set, get) => ({
  count: 0,
  increment: () => set({ count: get().count + 1 }),
}));

function Counter() {
  const count = useSignalValue(store.count);
  return <button onClick={store.increment}>count: {count}</button>;
}
```

In Zustand, you tell each component what to read by writing a selector like `(state) => state.count`. Here, every store field is already a signal, so you pass it straight to `useSignalValue`. Zustand also has no built-in computed values or effects. You derive values inside selectors and use `subscribe` for side effects. Here you can use `computed()` and `effect()` on the same fields.

### Preact Signals

```tsx
import { signal } from "@preact/signals-react";
import { useSignals } from "@preact/signals-react/runtime";

const count = signal(0);

function Counter() {
  useSignals(); // or set up their Babel transform instead
  return <button onClick={() => count.value++}>count: {count.value}</button>;
}
```

And in signalry:

```tsx
import { signal } from "@kiranojhanp/signalry";
import { useSignalValue } from "@kiranojhanp/signalry/react";

const count = signal(0);

function Counter() {
  const value = useSignalValue(count);
  return <button onClick={() => count.value++}>count: {value}</button>;
}
```

Preact Signals uses the same `.value` idea. In React, though, it needs either a Babel transform or a `useSignals()` call so components know when to re-render. Here you use a normal hook, so there's no build setup. Preact Signals also doesn't include stores or persistence. Their guide shows you building your own app state out of signals, while here `createStore` and `persist` are ready to use.

### Jotai

```tsx
import { atom, useAtom } from "jotai";

const countAtom = atom(0);
const doubledAtom = atom((get) => get(countAtom) * 2);

function Counter() {
  const [count, setCount] = useAtom(countAtom);
  return <button onClick={() => setCount((c) => c + 1)}>count: {count}</button>;
}
```

And in signalry:

```tsx
import { signal, computed } from "@kiranojhanp/signalry";
import { useSignalValue, useSetSignal } from "@kiranojhanp/signalry/react";

const count = signal(0);
const doubled = computed(() => count.value * 2);

function Counter() {
  const value = useSignalValue(count);
  const setValue = useSetSignal(count);
  return <button onClick={() => setValue((c) => c + 1)}>count: {value}</button>;
}
```

A Jotai atom is a recipe. The value itself lives in a store, and you read it through hooks or `get()`. A signal here holds its own value, so `count.value` works anywhere: inside a component, in a plain script, or in a test.

### When another library is the better fit

- **You only need a tiny store.** Zustand's minimal store is 0.27 kB gzipped, versus 3.99 kB for this library's core.
- **You only need signals, and you use Preact.** Preact Signals core is 1.69 kB gzipped and plugs into Preact directly.
- **You like building state out of many small atoms.** Jotai is designed for that style.

If you want signals and a store in one package, with React hooks that need no build setup, this is the library for you.

## Performance

Numbers are milliseconds; lower is better. Bold marks the fastest result in each row, and a dash means the library doesn't provide that primitive or isn't part of the comparison. These are deliberately small loops, not frame budgets. See [what each row means in practice](benchmarks/README.md#what-each-benchmark-means-in-a-real-app) and [how the numbers were produced](benchmarks/README.md#how-we-measured) before drawing conclusions.

| Test | signalry | Preact Signals | Zustand | Jotai | Legend-State |
| --- | ---: | ---: | ---: | ---: | ---: |
| Read and write a signal (1M times) | **1.11** | 5.89 | - | - | - |
| 1 listener, 10,000 notifications | 1.09 | **0.53** | 0.66 | 7.52 | 5.74 |
| 1,000 listeners, 100 writes | **0.67** | 4.22 | 1.07 | 2.66 | 2.84 |
| Store `setState` (100k partial updates) | **5.56** | - | 7.22 | - | - |
| Store `getState` (1M reads) | 3.84 | - | **0.32** | - | - |
| React, broad store selector (1,000 components, 100 updates) | 47.20 | - | **43.27** | - | - |
| React, single-field subscription (1,000 components, 100 updates) | 25.97 | - | - | **23.84** | 26.84 |
| Chain of computed values (100 deep, run 2,000 times) | **4.80** | 7.37 | - | 239.12 | 441.19 |

The two listener rows do different amounts of work: 10,000 one-listener
callbacks versus 100,000 many-listener callbacks. Compare libraries within a
row, not the two rows directly. Each row maps to a concrete app scenario in the
[benchmark report](benchmarks/README.md#what-each-benchmark-means-in-a-real-app).

## Examples

- [`examples/react-vite`](examples/react-vite): React and Vite, using signals and the React adapter.
- [`examples/vanilla`](examples/vanilla): Vite and the DOM helpers, with no framework.

```bash
bun run examples:build
bun run examples:typecheck
```

## Documentation

| Guide | What it covers |
| --- | --- |
| [Documentation home](docs/README.md) | Start here: guides, recipes, project links |
| [Getting started](docs/getting-started.md) | Installation, core API, stores, persistence |
| [React integration](docs/react.md) | Hooks, Provider, selectors, async values, SSR, Suspense |
| [Store and persistence](docs/store-and-persistence.md) | Store lifecycle, subscriptions, storage adapters, hydration |
| [Devtools](docs/devtools.md) | Event bus, middleware, inspectors, Redux DevTools |
| [Reactivity internals](docs/reactivity.md) | How dependencies are tracked, versions, batching, cleanup |
| [Architecture and packaging](docs/architecture.md) | Module map, entry points, shared runtime, size budget |
| [TC39 signals position](docs/signals-proposal.md) | Where this stands relative to the proposed JavaScript standard |
| [Advanced examples](docs/advanced-examples.md) | Async state, saved settings, SSR, DOM, selectors |
| [Benchmarks](benchmarks/README.md) | How they were run, full results, and charts |
| [Tests](tests/README.md) | Reliability, security, performance, React, and package tests |

## Start building

```bash
npm install @kiranojhanp/signalry
```

Build one screen with a signal, a computed value, and a store field. The [quick start](#quick-start) walks through the core API, and the [examples](examples) show the full wiring.

## Contributing

Contributions are welcome. Clone the repository, install dependencies, and run the test suite before you open a pull request. The [tests guide](tests/README.md) explains what each group of tests covers, and the [architecture guide](docs/architecture.md) shows how the code is organized.

## Credits & license

Released under the MIT license. The API design and behavior draw on these projects:

- [Reflex](https://github.com/volynetstyle/reflex-quant): graph-based reactive engine that tracks versions
- [Preact Signals](https://github.com/preactjs/signals): how async computed values and effects are managed
- [Jotai](https://github.com/pmndrs/jotai): provider and store context, hydration, selectors, SSR
- [Zustand](https://github.com/pmndrs/zustand): how persistence works, selectors, shallow equality
- [Legend-State](https://github.com/LegendApp/legend-state): IndexedDB handling, async values, field-level React subscriptions
- [TanStack Store](https://github.com/TanStack/store): packaging and release checks

<details>
<summary>Third-party MIT license notices</summary>

The following copyright notices apply to the MIT-licensed projects listed
above:

- Reflex: Copyright (c) 2025-present Andrii Volynets
- Preact Signals: Copyright (c) 2022-present Preact Team
- Jotai: Copyright (c) 2020 Poimandres
- Zustand: Copyright (c) 2019 Paul Henschel
- Legend-State: Copyright (c) 2022 Moo.do LLC
- TanStack Store: Copyright (c) 2021 Tanner Linsley

MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

</details>

The project's own license is in [LICENSE](LICENSE).
