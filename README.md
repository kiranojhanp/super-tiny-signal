![super-tiny-signal](assets/banner.png)

Tiny, fast, framework-agnostic reactive state for TypeScript.

- Signals, computed values, async computed values, effects, batching, and stores.
- Optional React adapter via `super-tiny-signal/react`.
- Persistence helpers for localStorage and IndexedDB.
- No framework required; works with plain HTML and any renderer.

[![npm version](https://img.shields.io/npm/v/super-tiny-signal.svg)](https://www.npmjs.com/package/super-tiny-signal) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/license/mit)

## Installation

```bash
npm install super-tiny-signal
```

React hooks are available from the optional subpath and require React 18 or newer:

```bash
npm install react
```

```ts
import { useSignalValue } from "super-tiny-signal/react";
```

## Benchmark

Native hot-loop comparison on Bun 1.2.19. Lower is better; values below `1.00x`
mean super-tiny-signal is faster.

| Workload | sts/preact | sts/reflex |
| --- | ---: | ---: |
| signal write+read ×1M | **0.18x** | 1.00x |
| 100k effect create+dispose | **0.78x** | 1.78x |
| update+notify 1 effect ×10k | **0.82x** | 1.10x |
| 1,000 effects ×100 updates | **0.98x** | 1.15x |
| computed chain depth=100 | **0.67x** | 0.96x |
| computed chain depth=1,000 | **0.70x** | 1.20x |
| diamond width=100 | **0.75x** | 1.11x |
| batch 10k writes | **0.90x** | 1.72x |

```bash
bun run bench
```

See [benchmark methodology and full results](benchmarks/README.md).

## Documentation

| Document | Contents |
| --- | --- |
| [Getting started](docs/getting-started.md) | Quick start, core API, hooks, stores, full exports, development commands |
| [React integration](docs/react.md) | `useSignalValue`, `useSetSignal`, `Provider`, store hooks, selectors, Suspense, hydration, SSR |
| [Reactivity internals](docs/reactivity.md) | Dependency tracking, versioned validation, batching, computed behavior, disposal |
| [Store and persistence](docs/store-and-persistence.md) | `createStore`, subscriptions, `persist`, JSON and IndexedDB adapters |
| [Signal API migration](docs/migration/callable-signals.md) | `.value`, tuple destructuring, computed cutoffs, synchronous effects |
| [Benchmarks](benchmarks/README.md) | Methodology, native results, and API-adapter comparison |
| [Tests](tests/README.md) | Reliability, security, performance, and React suites |
| [Architecture overview](docs/README.md) | How the packages and modules fit together |

---

## Credits & license

Design ideas and API conventions were informed by
[Reflex](https://github.com/volynetstyle/reflex-quant),
[Preact Signals](https://github.com/preactjs/signals),
[Jotai](https://github.com/pmndrs/jotai), and
[Zustand](https://github.com/pmndrs/zustand).

The reactive engine in `src/core/reactive` is adapted from reflex-quant under
the MIT license. The React adapter follows the store/provider and
`useSyncExternalStore` patterns popularized by Jotai.

<details>
<summary>reflex-quant MIT license</summary>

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

</details>
