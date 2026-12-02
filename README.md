![super-tiny-signal](https://raw.githubusercontent.com/kiranojhanp/super-tiny-signal/main/assets/banner.png)

Tiny, fast, framework-agnostic signals and stores for TypeScript.

- Signals, computed values, async computed values, effects, batching, and actions.
- Signal-backed stores with selectors, shallow equality, and persistence.
- Persistence adapters for `localStorage`/`sessionStorage` and IndexedDB.
- Optional React adapter via `super-tiny-signal/react`.
- Dual ESM + CommonJS builds, conditional TypeScript declarations, and no runtime dependencies.

[![npm version](https://img.shields.io/npm/v/super-tiny-signal.svg)](https://www.npmjs.com/package/super-tiny-signal)
[![CI](https://github.com/kiranojhanp/super-tiny-signal/actions/workflows/ci.yml/badge.svg)](https://github.com/kiranojhanp/super-tiny-signal/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

## Requirements

- Node.js 18+ for tooling and server usage; modern browsers for DOM helpers.
- React 18+ only if you use `super-tiny-signal/react`.

## Installation

```bash
npm install super-tiny-signal
```

React is an optional peer dependency:

```bash
npm install react react-dom
```

The package ships ESM and CommonJS entry points with matching `.d.ts` and
`.d.cts` declarations. No runtime dependencies are installed.

## Quick start

```ts
import { signal, computed, effect, batch } from "super-tiny-signal";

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

Signals also support tuple destructuring for code that prefers getter/setter
pairs:

```ts
const [count, setCount] = signal(0);
setCount((previous) => previous + 1);
```

## Async computed values

`asyncComputed()` tracks synchronous dependencies, keeps the last successful
value while work is pending, and exposes lifecycle signals.

```ts
import { asyncComputed, signal } from "super-tiny-signal";

const userId = signal(1);
const user = asyncComputed(async () => {
  const id = userId.value; // read dependencies before awaiting
  const response = await fetch(`/api/users/${id}`);
  return response.json();
});

user.pending.value; // true while loading
user.settled.value; // true after the first settlement
user.failed.value;  // true when the latest run failed
user.error.value;   // latest error, or undefined
```

Read tracked dependencies before the first `await`. Calls to `dispose()` stop
tracking and ignore in-flight results.

## Store and persistence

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

store.subscribe((state, previous) => {
  console.log(previous.count, "->", state.count);
});

store.increment();
store.setState({ count: 10 });
```

Persist selected state with a version, migration, validation, or custom merge:

```ts
import { createStore, persist, createJSONStorage } from "super-tiny-signal";

const storage = createJSONStorage(() => localStorage);

const store = createStore(
  persist(
    () => ({ count: 0, theme: "light" as "light" | "dark" }),
    {
      name: "settings",
      storage,
      version: 2,
      partialize: (state) => ({ theme: state.theme }),
      migrate: (state, version) => {
        // Convert a version-1 payload into the current shape.
        return state;
      },
    },
  ),
);
```

Hydration is asynchronous. Use `store.persist?.hasHydrated()` or the React
`useStoreHydration()` hook before deciding whether to show persisted state.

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

The React entry point uses `useSyncExternalStore`, provides server snapshots,
and preserves the `"use client"` boundary for Next.js App Router / RSC
consumers.

## API at a glance

| Area | Exports |
| --- | --- |
| Reactivity | `signal`, `Signal`, `computed`, `Computed`, `derived`, `asyncComputed` |
| Scheduling | `effect`, `batch`, `untracked`, `action` |
| Stores | `createStore`, `Store` type |
| Persistence | `persist`, `createJSONStorage`, `createIndexedDBStorage` |
| Vanilla DOM | `bindText`, `bindAttr`, `on` |
| Framework-agnostic hooks | `useState`, `useMemo`, `useEffect` |
| Utilities | `deepEqual`, `shallow` |
| React (`super-tiny-signal/react`) | `Provider`, signal hooks, store hooks, selectors, hydration, SSR helpers |

`createModel()` is intentionally not part of the core surface. Compose state
with stores, nested signals, or computed values instead.

## Benchmarks

Latest native hot-loop comparison on Bun 1.2.19. Lower is better; values below
`1.00x` mean super-tiny-signal is faster.

| Workload | sts/preact | sts/reflex |
| --- | ---: | ---: |
| signal write+read ×1M | **0.19x** | 1.00x |
| 100k effect create+dispose | 1.01x | 2.07x |
| update+notify 1 effect ×10k | **0.87x** | 1.15x |
| 1,000 effects ×100 updates | 1.02x | 1.19x |
| computed chain depth=100 | **0.73x** | 1.08x |
| computed chain depth=1,000 | **0.72x** | 1.04x |
| diamond width=100 | **0.75x** | 0.98x |
| batch 10k writes | **0.58x** | 1.07x |

```bash
bun run bench
```

See [benchmark methodology and full results](benchmarks/README.md). Timings
vary by machine and runtime; benchmark before drawing conclusions about a
specific deployment.

## Documentation

| Document | Contents |
| --- | --- |
| [Getting started](docs/getting-started.md) | Quick start, core API, hooks, stores, modules, development commands |
| [React integration](docs/react.md) | Signal/store hooks, Provider, selectors, Suspense, hydration, SSR |
| [Reactivity internals](docs/reactivity.md) | Dependency tracking, versioning, batching, computed behavior, disposal |
| [Store and persistence](docs/store-and-persistence.md) | `createStore`, subscriptions, `persist`, JSON and IndexedDB adapters |
| [API and 0.2 migration](docs/migration/0.2.md) | Object/tuple API, sync effects, persistence changes, 0.2 packaging |
| [Benchmarks](benchmarks/README.md) | Methodology, native results, and API-adapter comparison |
| [Tests](tests/README.md) | Reliability, security, performance, React, persistence, and package suites |
| [Architecture overview](docs/README.md) | How the public modules and internal engine fit together |

## Development

```bash
bun install
bun test
bun run test:types
bun run build
bun run test:build
bun run test:dist
```

## Credits & license

This project is MIT licensed. Third-party notices are collected here:

- [Reflex](https://github.com/volynetstyle/reflex-quant) — the versioned linked-graph reactive engine in `src/core/reactive` is adapted from reflex-quant.
- [Preact Signals](https://github.com/preactjs/signals) — async-computed and effect lifecycle patterns.
- [Jotai](https://github.com/pmndrs/jotai) — provider/store context, hydration, selectors, SSR, and Suspense patterns.
- [Zustand](https://github.com/pmndrs/zustand) — persistence lifecycle, migration, selector subscriptions, and shallow equality.
- [Legend-State](https://github.com/LegendApp/legend-state) — IndexedDB connection lifecycle and async value patterns.
- [TanStack Store](https://github.com/TanStack/store) — dual-format packaging, declaration conditions, package linting, and release checks.

<details>
<summary>Third-party MIT license notices</summary>

### Reflex

MIT License

Copyright (c) 2025-present Andrii Volynets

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

### Preact Signals

The MIT License (MIT)

Copyright (c) 2022-present Preact Team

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

### Jotai

MIT License

Copyright (c) 2020 Poimandres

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

### Zustand

MIT License

Copyright (c) 2019 Paul Henschel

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

### Legend-State

MIT License

Copyright (c) 2022 Moo.do LLC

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

### TanStack Store

MIT License

Copyright (c) 2021 Tanner Linsley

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
