<div align="center">

# super-tiny-signal

**One reactive graph for signals, computed values, and stores.**

Framework-agnostic TypeScript. Optional React, persistence, and devtools.

[![npm version](https://img.shields.io/npm/v/super-tiny-signal.svg?style=flat)](https://www.npmjs.com/package/super-tiny-signal)
[![CI](https://github.com/kiranojhanp/super-tiny-signal/actions/workflows/ci.yml/badge.svg)](https://github.com/kiranojhanp/super-tiny-signal/actions/workflows/ci.yml)
[![types included](https://img.shields.io/badge/types-included-3178c6?style=flat)](https://www.npmjs.com/package/super-tiny-signal)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg?style=flat)](LICENSE)

[Quick start](#quick-start) · [React](#react) · [Stores](#stores) · [Documentation](docs/README.md) · [Benchmarks](benchmarks/README.md)

</div>

---

## Why this library?

- **One graph, not two systems.** Signals, computed values, effects, and stores share the same runtime. A signal created from the root entry works with hooks from `super-tiny-signal/react`.
- **Fine-grained when you need it.** Read a signal directly, or subscribe to a store field with `useSignalValue(store.field)` so only that field's components update.
- **A store when you want one.** Signal-backed fields, selectors, persistence, hydration, SSR, and devtools without introducing a second state model.
- **Optional everything.** Core has no React dependency. Store, persistence, DOM, hooks, React, and devtools live behind subpaths.
- **Honest numbers.** Bundle sizes are measured from the built package.
  Benchmarks use each library's own API, publish the workload and methodology,
  and report ties as ties.
- **No runtime dependencies.** ESM + CommonJS with per-condition TypeScript declarations.

## Install

```bash
npm install super-tiny-signal
```

Install from the npm registry. The repository does not commit build output, so
`github:` installs have no `dist/` entry points.

React is only needed for the adapter:

```bash
npm install react react-dom
```

Node.js 18+ and modern browsers are supported.

## Quick start

```ts
import { signal, computed, effect } from "super-tiny-signal";

const count = signal(0);
const doubled = computed(() => count.value * 2);

const stop = effect(() => {
  console.log(`count=${count.value} doubled=${doubled.value}`);
});

count.value = 1;

const [read, write] = signal(0); // tuple compatibility form
write((previous) => previous + 1);
console.log(read());

stop();
```

`.value` is the canonical API. Tuple destructuring and callable `derived()` values are supported for compatibility; see [API shape and compatibility](docs/reactivity.md#api-shape-value-is-canonical).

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
      count: {value}
    </button>
  );
}
```

For a single store field, subscribe to the field signal directly. This is the
fine-grained path and avoids whole-store selector fanout:

```tsx
function Count() {
  const count = useSignalValue(store.count);
  return <span>{count}</span>;
}
```

Use `useStoreSelector` for derived slices that combine fields, and `Provider`
for request-scoped stores. See [React integration](docs/react.md).

## Stores

```ts
import { createStore } from "super-tiny-signal";

const store = createStore((set, get) => ({
  count: 0,
  increment: () => set({ count: get().count + 1 }),
}));

store.increment();
store.setState({ count: 10 });

console.log(store.getState());        // { count: 10, increment }
console.log(store.getInitialState()); // { count: 0, increment }
```

Stores add selectors, persistence, hydration, SSR, and per-field subscriptions.
See [Store and persistence](docs/store-and-persistence.md).

## Async values

`asyncComputed` tracks synchronous reads, cancels superseded runs through
`AbortSignal`, and keeps the last successful value while a new run is pending.

```ts
import { asyncComputed, signal } from "super-tiny-signal";

const userId = signal(1);

const user = asyncComputed(async (signal) => {
  const id = userId.value; // tracked before the first await
  const response = await fetch(`/api/users/${id}`, { signal });
  return response.json();
});

user.value;          // last successful value or initialValue
user.pending.value;  // true while the latest run is in flight
user.error.value;    // latest error, if any

user.abort();        // cancel the current run
user.refresh();      // start a fresh run
```

In React, `useAsyncComputed(fn, options?)` returns
`{ value, pending, error, refresh }`. See [React async values](docs/react.md#async-values).

## Entry points

The root entry re-exports the framework-agnostic API. Prefer a subpath when you
only need one layer:

| Import | Contains |
| --- | --- |
| `super-tiny-signal` | Everything below except React and devtools |
| `super-tiny-signal/core` | `signal`, `computed`, `asyncComputed`, `effect`, `batch`, `action`, `untracked`, equality helpers |
| `super-tiny-signal/store` | `createStore` and store/persistence hook types |
| `super-tiny-signal/persist` | `persist`, JSON and IndexedDB storage adapters |
| `super-tiny-signal/dom` | `bindText`, `bindAttr`, `on` |
| `super-tiny-signal/hooks` | Framework-agnostic `useState`, `useMemo`, `useEffect` |
| `super-tiny-signal/react` | Optional React adapter |
| `super-tiny-signal/devtools` | Optional devtools event bus, middleware, inspectors |

`import "super-tiny-signal/core"` pulls no store, persistence, DOM, React, or
devtools code. CI verifies this with a consumer bundle for every entry.

## Bundle size

Measured from the built package with `bun run size`. Each row imports the
entry’s primary API through a one-line consumer bundled with `Bun.build`,
minified, with React external. Gzip is the compressed consumer bundle.

| Import | Minified | Gzip |
| --- | ---: | ---: |
| `super-tiny-signal` | 11.30 kB | 3.99 kB |
| `super-tiny-signal/core` | 11.30 kB | 3.99 kB |
| `super-tiny-signal/store` | 14.41 kB | 5.25 kB |
| `super-tiny-signal/persist` | 11.35 kB | 4.23 kB |
| `super-tiny-signal/dom` | 5.27 kB | 2.21 kB |
| `super-tiny-signal/hooks` | 8.96 kB | 3.26 kB |
| `super-tiny-signal/react` | 10.57 kB | 3.90 kB |
| `super-tiny-signal/devtools` | 12.21 kB | 4.53 kB |
| Zustand vanilla (context) | 0.39 kB | 0.27 kB |
| Preact Signals core (context) | 4.64 kB | 1.69 kB |

The core is larger than Zustand’s minimal vanilla store and Preact Signals
because it includes a versioned computed graph, synchronous effects, batching,
and the listener/store path. The published tarball is about **72 kB packed /
224 kB unpacked**; source maps are opt-in via `bun run build:debug`. A committed
baseline fails CI if any entry grows more than 5%.

## Performance highlights

- **Signal I/O:** 1M writes + reads in **1.13 ms** vs Preact Signals
  **6.17 ms**.
- **Listener fanout:** 1,000 plain listeners ×100 writes in **0.67 ms** vs
  Zustand **1.07 ms** and Preact Signals **4.29 ms**.
- **Single listener:** 10,000 notifications in **1.03 ms** vs Preact Signals
  **0.54 ms** and Zustand **0.63 ms**.
- **Store writes:** 100k partial `setState` updates in **5.76 ms** vs Zustand
  **7.35 ms**; 1M `getState` reads in **4.10 ms** vs Zustand **0.32 ms**.
- **React selectors:** 1,000 components ×100 updates — coarse
  `useStoreSelector` **47.44 ms** vs Zustand **45.88 ms**; fine-grained
  `useSignalValue(store.field)` **26.77 ms** vs Legend-State **28.28 ms** and
  Jotai **24.39 ms**.
- **Computed graphs:** depth-100 chain ×2,000 in **4.65 ms** vs Preact Signals
  **7.36 ms**, Jotai **236.55 ms**, and Legend-State **423.38 ms**.

See [benchmark methodology and full results](benchmarks/README.md).

## Examples

- [`examples/react-vite`](examples/react-vite) — React + Vite, root signals, and
  the React adapter.
- [`examples/vanilla`](examples/vanilla) — Vite, DOM bindings, and no framework.

```bash
bun run examples:build
bun run examples:typecheck
```

## Documentation

| Guide | Contents |
| --- | --- |
| [Documentation home](docs/README.md) | Start here, guides, recipes, project links |
| [Getting started](docs/getting-started.md) | Installation, core API, stores, persistence |
| [React integration](docs/react.md) | Hooks, Provider, selectors, async, SSR, Suspense |
| [Store and persistence](docs/store-and-persistence.md) | Store lifecycle, subscriptions, adapters, hydration |
| [Devtools](docs/devtools.md) | Event bus, middleware, inspectors, Redux DevTools |
| [Reactivity internals](docs/reactivity.md) | Dependency tracking, versions, batching, disposal |
| [Architecture and packaging](docs/architecture.md) | Module map, entry points, one runtime, size budget |
| [TC39 signals position](docs/signals-proposal.md) | Proposal status and adapter policy |
| [Advanced examples](docs/advanced-examples.md) | Async state, persisted settings, SSR, DOM, selectors |
| [Benchmarks](benchmarks/README.md) | Methodology and complete results |
| [Tests](tests/README.md) | Reliability, security, performance, React, package tests |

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

## Credits & license

This project is MIT licensed. API design and behavior were informed by:

- [Reflex](https://github.com/volynetstyle/reflex-quant) — versioned linked-graph reactive engine
- [Preact Signals](https://github.com/preactjs/signals) — async-computed and effect lifecycle patterns
- [Jotai](https://github.com/pmndrs/jotai) — provider/store context, hydration, selectors, SSR
- [Zustand](https://github.com/pmndrs/zustand) — persistence lifecycle, selectors, shallow equality
- [Legend-State](https://github.com/LegendApp/legend-state) — IndexedDB lifecycle, async values, fine-grained React subscriptions
- [TanStack Store](https://github.com/TanStack/store) — packaging and release checks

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
