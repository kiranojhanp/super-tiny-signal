![super-tiny-signal](https://raw.githubusercontent.com/kiranojhanp/super-tiny-signal/main/assets/banner.png)

One reactive graph for signals, computed values, and stores — framework-agnostic TypeScript with optional React, persistence, and devtools.

- Signals, computed values, effects, batching, and actions.
- Async computed values with `AbortSignal` cancellation, `abort()`, and
  `refresh()`.
- Signal-backed stores with selectors, persistence, and per-request SSR.
- Optional React adapter with Suspense, `useAsyncComputed`, and concurrent-safe
  hooks.
- Optional `super-tiny-signal/devtools` entry with a typed event bus, signal and
  computed inspectors, and Redux DevTools time travel.
- No runtime dependencies; ESM + CommonJS with TypeScript declarations.

[![npm version](https://img.shields.io/npm/v/super-tiny-signal.svg)](https://www.npmjs.com/package/super-tiny-signal)
[![CI](https://github.com/kiranojhanp/super-tiny-signal/actions/workflows/ci.yml/badge.svg)](https://github.com/kiranojhanp/super-tiny-signal/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

## Install

```bash
npm install super-tiny-signal
```

React 18+ is only needed for `super-tiny-signal/react`:

```bash
npm install react react-dom
```

Node.js 18+ and modern browsers are supported.

## Quick start

```ts
import { batch, computed, effect, signal } from "super-tiny-signal";

const count = signal(0);
const doubled = computed(() => count.value * 2);

const stop = effect(() => {
  console.log(`count=${count.value} doubled=${doubled.value}`);
});

count.value = 1;

batch(() => {
  count.value = 2;
  count.value = 3;
});

stop();
```

Tuple-style code also works:

```ts
const [read, write] = signal(0);
write((previous) => previous + 1);
console.log(read());
```

## Examples

- [`examples/react-vite`](examples/react-vite) — React + Vite, root signals, and
  the React adapter.
- [`examples/vanilla`](examples/vanilla) — Vite, DOM bindings, and no framework.

```bash
bun run examples:build
bun run examples:typecheck
```

## Entry points

The root entry re-exports the framework-agnostic API. Subpaths keep optional
features out of the graph:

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
devtools code. The size test fails if that changes.

## Bundle size

Measured with `bun run size` from the built package. Each row imports the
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
| `super-tiny-signal/devtools` | 11.35 kB | 4.16 kB |
| Zustand vanilla (context) | 0.39 kB | 0.27 kB |
| Preact Signals core (context) | 4.64 kB | 1.69 kB |

The core is larger than Zustand’s minimal vanilla store and Preact Signals
because it includes a versioned computed graph, synchronous effects, batching,
and the listener path used by stores. Sizes are for representative imports, not
the whole namespace. A committed baseline (`size-baseline.json`) fails CI if any
entry grows more than 5%.

The published tarball is about **69 kB packed / 216 kB unpacked**. Source maps
are not shipped; `bun run build:debug` produces a local build with maps when you
need to step through the library.

## Benchmark

Direct API comparison with Tinybench on Bun 1.2.19, macOS arm64. p50 latency
in milliseconds; lower is better.

| Workload | super-tiny | Jotai | Zustand | Legend-State | Preact Signals |
| --- | ---: | ---: | ---: | ---: | ---: |
| Write + read ×1M | **1.10** | 653.59 | 56.77 | 371.76 | 5.96 |
| Create/dispose 50k subscriptions | 4.50 | 9.30 | **3.48** | 45.99 | 6.45 |
| Update + notify ×10k | **0.34** | 6.86 | 0.64 | 12.10 | 0.41 |
| 1,000 subscribers ×100 updates | 2.13 | 2.82 | **1.23** | 53.79 | 3.36 |
| 1,000 signal.subscribe ×100 updates | **0.68** | — | 1.23 | — | — |
| Store setState partial ×100k | **6.48** | — | 7.37 | — | — |
| Store getState ×1M | 5.19 | — | **0.96** | — | — |
| Selector notification ×100k | 34.70 | — | **8.32** | — | — |
| Store 1,000 subscribers ×100 updates | **1.44** | — | **1.44** | — | — |
| Computed chain depth=100 ×2k | **4.65** | 223.36 | — | 443.37 | 6.96 |
| Computed chain depth=1,000 ×200 | **5.79** | 221.74 | — | 520.38 | 8.47 |
| Diamond width=100 ×1k | **3.34** | 149.63 | — | 246.27 | 3.71 |
| Batch 1M writes | **6.78** | — | — | 259.63 | 10.73 |

`store.getState` ×1M is about **5.2 ns/call** versus Zustand’s **1 ns/call**;
the absolute difference is ~4 ns per call.

React, 1,000 components ×100 round-robin updates (interleaved median):
`useStoreSelector` **49.21 ms**, `useSignalValue(store.field)` **35.87 ms**,
Zustand **47.35 ms**, Legend-State **34.61 ms**. The fine-grained field path ties
Legend-State because it subscribes only to that field’s signal.

Jotai and Zustand are store-level APIs, so computed-chain and batch rows are not
applicable. See [benchmark methodology and full results](benchmarks/README.md).

## Documentation

### Guides

| Guide | Contents |
| --- | --- |
| [Getting started](docs/getting-started.md) | Installation, core API, stores, persistence, exports |
| [Advanced examples](docs/advanced-examples.md) | Request state, durable settings, SSR, Suspense, DOM, selectors |
| [React integration](docs/react.md) | Hooks, Provider, selectors, hydration, Suspense, SSR |
| [Devtools](docs/devtools.md) | Event bus, store middleware, inspectors, Redux DevTools |
| [Reactivity internals](docs/reactivity.md) | Dependency tracking, versions, batching, disposal |
| [TC39 signals position](docs/signals-proposal.md) | Proposal status, adapter policy, API stability |
| [Store and persistence](docs/store-and-persistence.md) | Store lifecycle, subscriptions, adapters, hydration |
| [API and 0.1.2 migration](docs/migration/0.1.2.md) | Object/tuple API, sync effects, persistence changes |
| [Architecture overview](docs/README.md) | Module map and package formats |
| [Benchmarks](benchmarks/README.md) | Methodology and complete results |
| [Tests](tests/README.md) | Reliability, security, performance, React, package tests |

### Advanced example index

| Example | Covers |
| --- | --- |
| [Async request state](docs/advanced-examples.md#async-request-state) | `asyncComputed`, pending/error signals, stale results |
| [Persisted settings](docs/advanced-examples.md#persisted-settings-with-migration) | `persist`, migration, validation, partial state |
| [Batched actions](docs/advanced-examples.md#batched-actions) | `action`, `batch`, untracked reads |
| [React object selectors](docs/advanced-examples.md#react-object-selectors) | `useStoreSelector`, `useShallow` |
| [Suspense-backed hydration](docs/advanced-examples.md#suspense-backed-hydration) | `useStoreValue(..., { suspend: true })` |
| [SSR store seeding](docs/advanced-examples.md#ssr-store-seeding) | `useHydrateStore`, server snapshots |
| [Vanilla DOM bindings](docs/advanced-examples.md#vanilla-dom-bindings) | `bindText`, `bindAttr`, `on`, cleanup |
| [Cross-store derived state](docs/advanced-examples.md#cross-store-derived-state) | Computed values across stores |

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
- [Legend-State](https://github.com/LegendApp/legend-state) — IndexedDB lifecycle and async values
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
