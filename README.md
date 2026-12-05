<div align="center">

# super-tiny-signal

**One reactive graph for signals, computed values, and stores.**

Framework-agnostic TypeScript. Optional React, persistence, and devtools.

[![npm version](https://img.shields.io/npm/v/super-tiny-signal.svg?style=flat)](https://www.npmjs.com/package/super-tiny-signal)
[![CI](https://github.com/kiranojhanp/super-tiny-signal/actions/workflows/ci.yml/badge.svg)](https://github.com/kiranojhanp/super-tiny-signal/actions/workflows/ci.yml)
[![types included](https://img.shields.io/badge/types-included-3178c6?style=flat)](https://www.npmjs.com/package/super-tiny-signal)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg?style=flat)](LICENSE)

[Start with a signal](#start-with-a-signal) · [React](#use-it-in-react) · [Stores](#add-a-store) · [Documentation](docs/README.md) · [Benchmarks](benchmarks/README.md)

</div>

---

A small, fast reactive state layer for TypeScript. Signals, computed values,
effects, and stores share one graph. Start with one signal; add a store, React
bindings, persistence, or devtools without changing the model. No runtime
dependencies.

## Install

```bash
npm install super-tiny-signal
```

Install React only if you use the adapter:

```bash
npm install react react-dom
```

Node.js 18+ and modern browsers.

## Start with a signal

```ts
import { signal, computed, effect } from "super-tiny-signal";

const count = signal(0);
const doubled = computed(() => count.value * 2);

const stop = effect(() => {
  console.log(`count=${count.value} doubled=${doubled.value}`);
});

count.value = 1;
stop();
```

`.value` is the canonical read/write API. `computed()` is lazy; `effect()`
reruns when a dependency changes.

## Use it in React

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

For one store field, use `useSignalValue(store.count)` so only that component
updates. Use `useStoreSelector` for derived slices and `Provider` for
request-scoped stores. See the [React guide](docs/react.md).

## Add a store

```ts
import { createStore } from "super-tiny-signal";

const store = createStore((set, get) => ({
  count: 0,
  increment: () => set({ count: get().count + 1 }),
}));

store.increment();
store.setState({ count: 10 });
```

Stores add selectors, persistence, hydration, SSR, and per-field subscriptions
to the same signal graph. See [store and persistence](docs/store-and-persistence.md).

## Why this library?

- **One graph, not two systems.** Signals, computed values, effects, and stores
  share one runtime, so a signal from the root entry works in React hooks.
- **Update only what changed.** Read a signal directly, or subscribe a component
  to one store field so unrelated components stay idle.
- **Install only the layers you use.** Core has no React dependency; store,
  persistence, DOM, hooks, React, and devtools are separate entries.
- **No runtime dependencies.** ESM and CommonJS with per-condition types.

## Entry points

Start with the root entry, or import only the layer you need: `core`, `store`,
`persist`, `dom`, `hooks`, `react`, and `devtools`. See
[architecture and packaging](docs/architecture.md).

## Numbers

Core is **3.99 kB gzip**; `bun run size` prints every entry. In the native
benchmark, 1M signal writes + reads take **1.13 ms**, and 1,000 listeners
receiving 100 writes each take **0.67 ms**. See
[methodology and full results](benchmarks/README.md).

## Documentation

- [Documentation](docs/README.md) · [Getting started](docs/getting-started.md)
- [React](docs/react.md) · [Stores and persistence](docs/store-and-persistence.md)
- [Benchmarks](benchmarks/README.md) · [Tests](tests/README.md)
- [Examples](examples) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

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
