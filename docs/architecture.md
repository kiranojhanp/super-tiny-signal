# Architecture and packaging

This page explains how the package is put together: one runtime, optional
layers, and how the entry points share code. Read it when you need to understand
bundling, cross-entry behavior, or the size budget.

Super Tiny Signal is one reactive graph with optional layers on top. Signals,
computed values, effects, stores, persistence, DOM bindings, React hooks, and
devtools all resolve to the same runtime.

## One graph

```mermaid
flowchart LR
  U[Application] --> S[signal]
  S --> C[computed / asyncComputed]
  S --> E[effect]
  C --> E
  E --> UI[UI or side effects]

  U --> ST[store]
  ST --> SG[signal-backed fields]
  ST --> SS[snapshots / subscribers]
  ST --> P[persist]
  P --> A[storage adapter]
  A --> LS[localStorage / IndexedDB]
```

The kernel in `src/core/reactive` links signals and effects in place and keeps
a version counter on each node. The store, persistence, DOM bindings, React
adapter, and devtools are thin layers over the same signal runtime.

## Mental model

- A `signal` stores a value, read with `.value`, written with `.value = next`.
- An `effect` runs immediately, tracks reads, and reruns synchronously when
  those dependencies change.
- A `computed` is a lazy read-only value. `derived()` returns the callable form.
- `asyncComputed` adds `pending`, `settled`, `failed`, and `error`, retains the
  last successful value, and cancels superseded runs.
- A store groups state and actions; state fields become signals.
- `persist` wraps store updates so state is loaded, validated, upgraded, and
  saved.
- React hooks use `useSyncExternalStore` so subscriptions work with concurrent
  rendering.
- Devtools is a separate opt-in entry and never enters the root bundle.

## Modules

| Path | Responsibility |
| --- | --- |
| `src/core` | signals, computed/async computed, effects, ownership, scheduling |
| `src/core/reactive` | graph edges, version validation, watcher queue, stack safety |
| `src/core/owner.ts` | effect/root ownership, `onCleanup`, disposal order |
| `src/store` | store creation, actions, snapshots, subscriptions, selectors |
| `src/persist` | persistence lifecycle, JSON storage, IndexedDB storage |
| `src/dom` | `bindText`, `bindAttr`, `on`, node cleanup |
| `src/hooks` | framework-agnostic `useState`, `useMemo`, `useEffect` |
| `src/react` | optional React adapter and SSR/Suspense helpers |
| `src/devtools` | opt-in event bus, store middleware, signal/computed inspectors |
| `src/utils` | `deepEqual` and `shallow` equality |

The core, store, persist, DOM, and hooks entries never import React. React is an
optional peer used only by `super-tiny-signal/react`. The core also does not
import DOM code: DOM bindings use an internal node-scoped effect helper, so
`super-tiny-signal/core` works in Node and SSR without the DOM lib.

## Package formats

The published package contains:

- `dist/index.js` / `dist/index.cjs`
- Subpath entries under `dist/core`, `dist/store`, `dist/persist`, `dist/dom`,
  `dist/hooks`, `dist/react`, and `dist/devtools`
- Hashed shared runtime chunks used by those entries
- `.d.ts` and `.d.cts` declarations for every entry
- `docs/`, `LICENSE`, `SECURITY.md`, and `CONTRIBUTING.md`

The build uses **tsdown** (Rolldown-based). It emits ESM (`.js`) and CJS
(`.cjs`) with code splitting, minification, and per-condition declarations. The
published build omits source maps; run `bun run build:debug` for a local build
with maps. The React entry preserves the `"use client"` directive.

## One runtime across entry points

All entries share the same hashed runtime chunks:

```js
// dist/react/index.js
import { i as signal } from "../signal-DJmDEbxo.js";
```

```js
// dist/index.js
export { signal } from "./signal-DJmDEbxo.js";
```

A signal created through `super-tiny-signal` is the same class with the same
reactive graph as one observed by hooks from `super-tiny-signal/react`, in both
ESM and CJS. This is covered by `tests/package/cross-entry.test.tsx`, which runs
after the build in CI.

Code splitting emits a handful of shared chunks instead of one file per source
module. In the bundler test, this layout was about 31% smaller by gzip than an
unbundled build. Hashed chunk filenames are not a public API: import only the
documented entries, never `dist/*` chunk files.

## Size budget and release checks

`size-baseline.json` commits the measured consumer sizes. `bun run test:size`
bundles a representative consumer for every entry with `Bun.build` and fails if
minified or gzip bytes grow more than 5%. `bun run size` prints the current
table; `bun run size:update` refreshes the baseline after a justified change.

CI also runs:

- the full test suite and typechecks
- a cross-entry runtime check
- a consumer typecheck against built declarations
- example typechecks and builds
- `publint --strict`
- ESM/CJS import verification for every entry
- package-content checks
