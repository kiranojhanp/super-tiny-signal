# Documentation

This folder explains the public API and the internals of Super Tiny Signal.

If you are new to the project, read in this order:

1. [Getting started](getting-started.md)
2. [Advanced examples](advanced-examples.md)
3. [Reactivity internals](reactivity.md)
4. [Store and persistence](store-and-persistence.md)
5. [React integration](react.md)
6. [Devtools](devtools.md)
7. [TC39 signals proposal position](signals-proposal.md)
8. [API and 0.1.2 migration](migration/0.1.2.md)

## Architecture at a glance

```mermaid
flowchart LR
  U[User code] --> S[signal.value read/write]
  S --> C[computed / asyncComputed]
  S --> E[effect registration and reruns]
  S --> D[DOM bindings]
  C --> E
  D --> R[side effects: UI]
  E --> R

  U --> ST[createStore]
  ST --> SIG[state fields wrapped in Signal objects]
  ST --> SUB[store subscribers and selectors]
  ST --> H[hydration signal]

  ST --> P[persist middleware]
  P --> SA[storage adapter]
  SA --> LS[localStorage / sessionStorage]
  SA --> IDB[IndexedDB]
```

The reactive kernel in `src/core/reactive` is a versioned, intrusive linked
graph. Stores, persistence, DOM bindings, and the React adapter are thin layers
over the same signal runtime.

## Modules

| Path | Responsibility |
| --- | --- |
| `docs/advanced-examples.md` | task-oriented examples for async state, persistence, React, DOM, and composition |
| `src/core` | signals, computed/async computed, effects, scheduling |
| `src/core/reactive` | graph edges, version validation, watcher queue, stack safety |
| `src/store` | store creation, actions, snapshots, subscriptions, selectors |
| `src/persist` | persistence lifecycle, JSON storage, IndexedDB storage |
| `src/dom` | `bindText`, `bindAttr`, `on`, and node cleanup |
| `src/hooks` | framework-agnostic `useState`, `useMemo`, `useEffect` |
| `src/react` | optional React adapter and SSR/Suspense helpers |
| `src/devtools` | opt-in event bus, store middleware, signal/computed inspectors |
| `src/utils` | `deepEqual` and `shallow` equality |

## Quick mental model

- A `signal` stores a value and is read with `.value` (or a destructured getter)
  and written with `.value = next`.
- An `effect` runs immediately, tracks dependencies while running, then reruns
  synchronously when those dependencies change.
- A `computed` is a read-only object with `.value`; `derived()` returns a
  callable getter. It updates lazily, or eagerly when configured.
- `asyncComputed` adds `pending`, `settled`, `failed`, and `error` signals for
  async derivations.
- DOM helpers (`bindText`, `bindAttr`, `on`) connect reactive values directly to
  vanilla elements and clean up when nodes are removed.
- A store is plain state plus actions, where non-function state fields are
  internally signal-backed.
- Persistence wraps store updates so state is loaded on startup, validated and
  migrated when configured, and saved after writes.
- React hooks live behind `super-tiny-signal/react` and use
  `useSyncExternalStore` for concurrent-safe subscriptions.

## Package formats

The published package contains:

- `dist/index.js` / `dist/index.cjs`
- Subpath entries: `dist/core/index.*`, `dist/store/index.*`,
  `dist/persist/index.*`, `dist/dom/index.*`, `dist/hooks/index.*`,
  `dist/react/index.*`, and `dist/devtools/index.*`
- Hashed shared chunks used by those entries
- `.d.ts` and `.d.cts` declarations for every entry
- `docs/`, `LICENSE`, `SECURITY.md`, and `CONTRIBUTING.md`

The build uses **tsdown**, which is Rolldown-based. It emits ESM (`.js`) and CJS
(`.cjs`) with code splitting, minification, and per-condition declarations. The
published build omits source maps to keep the tarball small; run
`bun run build:debug` for a local build with maps. The React entry preserves the
`"use client"` directive in its built output.

CI runs the test suite, typecheck, build, cross-entry runtime check, a consumer
typecheck against the built declarations, the size budget, `publint --strict`,
dist import checks, and package-content checks.

### One runtime across entry points

All entries share the same hashed runtime chunks. For example:

```js
// dist/react/index.js
import { i as signal } from "../signal-DJmDEbxo.js";
```

```js
// dist/index.js
export { signal } from "./signal-DJmDEbxo.js";
```

That means a signal created through `super-tiny-signal` is the same class, with
the same reactive graph, as one observed by hooks from
`super-tiny-signal/react`, in both ESM and CJS. Before this was fixed each entry
bundled a private engine copy, so `useSignalValue(rootSignal)` never updated.
The regression is covered by `tests/package/cross-entry.test.tsx`, which runs
after the build in CI.

**Trade-off.** Code splitting emits a handful of shared chunks instead of one
unbundled file per source module. This is the smallest measured layout: in the
bundler bake-off, tsdown/Rolldown published JS was ~31% smaller by gzip than the
previous unbundled tsup build, and consumer core bundles were ~9% smaller. The
cost is hashed chunk filenames, which are not a public API — import only the
documented entries, never `dist/*` chunk files. The public entry names and
formats are stable.

The size budget is committed in `size-baseline.json`. `bun run test:size` bundles
a representative consumer for every entry with `Bun.build` and fails if minified
or gzip bytes grow more than 5% over the baseline. `bun run size` prints the
current table and `bun run size:update` refreshes the baseline after a justified
change.
